'use strict';

/**
 * Entrar con Face ID, Touch ID, huella o Windows Hello (passkeys / WebAuthn).
 *
 * La cara o la huella NUNCA salen del dispositivo: el móvil las comprueba y
 * firma un reto con una clave privada que guarda él. Aquí solo se almacena la
 * clave PÚBLICA de cada dispositivo. La contraseña sigue funcionando igual.
 *
 * La tabla se crea sola la primera vez, así no hay que pegar nada en Supabase.
 */

const jwt = require('jsonwebtoken');
const {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} = require('@simplewebauthn/server');

const env = require('../config/env');
const { query } = require('../config/db');
const { errores } = require('../utils/errors');

const MAX_DISPOSITIVOS = 10;

// El navegador ata cada passkey al dominio. Tienen que coincidir exactamente;
// por eso son fijos y no se deducen de la cabecera Host de la petición.
const sitio = env.webauthn; // { rpId, origin }

let tablaLista = null;
/** Crea la tabla si no existe (idempotente; una vez por instancia). */
function asegurarTabla() {
  if (!tablaLista) {
    tablaLista = (async () => {
      const { rows } = await query("SELECT to_regclass('public.passkeys')::text AS t");
      if (rows[0].t) return;
      await query(`
        CREATE TABLE IF NOT EXISTS passkeys (
          id            TEXT PRIMARY KEY,               -- id de la credencial (base64url)
          user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          clave_publica TEXT NOT NULL,                  -- base64url
          contador      BIGINT NOT NULL DEFAULT 0,
          transportes   TEXT,
          dispositivo   TEXT NOT NULL,
          ultimo_reto   TEXT,                           -- impide usar dos veces la misma firma
          creada_en     TIMESTAMPTZ NOT NULL DEFAULT now(),
          usada_en      TIMESTAMPTZ
        )`);
      await query('CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys (user_id)');
      // Sin políticas: solo entra este servidor (dueño de la tabla), nunca la API pública de Supabase.
      await query('ALTER TABLE passkeys ENABLE ROW LEVEL SECURITY');
    })().catch((e) => { tablaLista = null; throw e; });
  }
  return tablaLista;
}

// El reto viaja firmado y caduca: no hace falta guardarlo en la base de datos.
const firmarReto = (challenge, uso, sub) => jwt.sign({ challenge, scope: uso, ...(sub ? { sub } : {}) }, env.jwtSecret, { expiresIn: '5m' });
function leerReto(token, uso) {
  let p;
  try { p = jwt.verify(token, env.jwtSecret); } catch (_e) { p = null; }
  if (!p || p.scope !== uso) throw errores.noAutorizado('La petición ha caducado. Vuelve a intentarlo.');
  return p;
}

const lista = (t) => (t ? t.split(',') : undefined);

async function dispositivos(userId) {
  await asegurarTabla();
  const { rows } = await query('SELECT id, dispositivo, creada_en, usada_en FROM passkeys WHERE user_id = $1 ORDER BY creada_en', [userId]);
  return rows;
}

// ---------- Activar en un dispositivo (con la sesión iniciada) ----------
async function opcionesRegistro(user) {
  await asegurarTabla();
  const { rows } = await query('SELECT id, transportes FROM passkeys WHERE user_id = $1', [user.id]);
  if (rows.length >= MAX_DISPOSITIVOS) throw errores.conflicto('Has llegado al máximo de dispositivos. Quita alguno que ya no uses.');
  const opciones = await generateRegistrationOptions({
    rpName: 'Guardias · H. U. de Dénia',
    rpID: sitio.rpId,
    userID: new TextEncoder().encode(user.id),
    userName: user.nombre,
    userDisplayName: user.nombre,
    attestationType: 'none',
    excludeCredentials: rows.map((r) => ({ id: r.id, transports: lista(r.transportes) })),
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
  });
  return { opciones, reto: firmarReto(opciones.challenge, 'passkey_alta', user.id) };
}

async function registrar(user, { reto, respuesta, dispositivo }) {
  const r = leerReto(reto, 'passkey_alta');
  if (r.sub !== user.id) throw errores.noAutorizado('La petición no es de este usuario.');
  let v;
  try {
    v = await verifyRegistrationResponse({ response: respuesta, expectedChallenge: r.challenge, expectedOrigin: sitio.origin, expectedRPID: sitio.rpId, requireUserVerification: true });
  } catch (_e) { v = null; }
  if (!v || !v.verified) throw errores.validacion('No se ha podido activar. Vuelve a intentarlo.');
  const c = v.registrationInfo.credential;
  await asegurarTabla();
  const { rowCount } = await query(
    `INSERT INTO passkeys (id, user_id, clave_publica, contador, transportes, dispositivo)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (id) DO NOTHING`,
    [c.id, user.id, Buffer.from(c.publicKey).toString('base64url'), c.counter, (c.transports || []).join(',') || null, dispositivo],
  );
  if (!rowCount) throw errores.conflicto('Este dispositivo ya estaba activado.');
  return { id: c.id };
}

// ---------- Entrar ----------
async function opcionesEntrar() {
  // Sin lista de credenciales: el propio dispositivo enseña las suyas, y así no
  // se puede averiguar qué usuarios existen.
  const opciones = await generateAuthenticationOptions({ rpID: sitio.rpId, userVerification: 'required' });
  return { opciones, reto: firmarReto(opciones.challenge, 'passkey_entrar') };
}

async function entrar({ reto, respuesta }) {
  const fallo = () => errores.noAutorizado('No se ha podido entrar así. Usa tu DNI y tu contraseña.');
  const r = leerReto(reto, 'passkey_entrar');
  await asegurarTabla();
  const { rows } = await query(
    `SELECT p.id AS cred_id, p.clave_publica, p.contador, p.transportes, u.*
       FROM passkeys p JOIN users u ON u.id = p.user_id
      WHERE p.id = $1 AND u.activo`,
    [String(respuesta.id)],
  );
  const f = rows[0];
  if (!f) throw fallo();
  let v;
  try {
    v = await verifyAuthenticationResponse({
      response: respuesta, expectedChallenge: r.challenge, expectedOrigin: sitio.origin, expectedRPID: sitio.rpId, requireUserVerification: true,
      credential: { id: f.cred_id, publicKey: new Uint8Array(Buffer.from(f.clave_publica, 'base64url')), counter: Number(f.contador), transports: lista(f.transportes) },
    });
  } catch (_e) { v = null; }
  if (!v || !v.verified) throw fallo();
  // Un solo uso: si la misma firma llega otra vez, esta actualización no encuentra fila.
  const { rowCount } = await query(
    'UPDATE passkeys SET contador = $2, usada_en = now(), ultimo_reto = $3 WHERE id = $1 AND ultimo_reto IS DISTINCT FROM $3',
    [f.cred_id, v.authenticationInfo.newCounter, r.challenge],
  );
  if (!rowCount) throw fallo();
  return f;
}

async function quitar(userId, id) {
  await asegurarTabla();
  const { rowCount } = await query('DELETE FROM passkeys WHERE id = $1 AND user_id = $2', [id, userId]);
  if (!rowCount) throw errores.noEncontrado('Ese dispositivo ya no estaba activado.');
}

module.exports = { dispositivos, opcionesRegistro, registrar, opcionesEntrar, entrar, quitar };
