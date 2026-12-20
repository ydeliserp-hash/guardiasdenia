'use strict';

/**
 * Las guardias en el calendario del móvil (iCal), por suscripción: se añaden una
 * vez y el calendario vuelve a leerlas cada cierto tiempo.
 *
 * Las apps de calendario (Apple/Google) no pueden mandar el token JWT, así que
 * cada usuario tiene sus propias direcciones, firmadas con un HMAC derivado del
 * JWT_SECRET (no se almacena nada). Son dos calendarios:
 *   mias   → sus guardias, también las externas (solo para quien hace guardias)
 *   todas  → las de todos los residentes
 * Solo salen los meses publicados, y los enlaces dejan de valer si se da de baja.
 */

const express = require('express');
const crypto = require('crypto');

const env = require('../config/env');
const { query } = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const { errores } = require('../utils/errors');
const { toISODate, addDays } = require('../utils/dates');
const { calendario } = require('../services/ics');

const router = express.Router();

/**
 * Firma estable por usuario y calendario (no caduca; rota si cambia JWT_SECRET).
 * La de «mias» es la de siempre: los calendarios ya suscritos siguen valiendo.
 */
function firmaDe(userId, cual) {
  return crypto.createHmac('sha256', env.jwtSecret)
    .update((cual === 'todas' ? 'ical:todas:' : 'ical:') + userId)
    .digest('hex')
    .slice(0, 32);
}

// GET /ical/enlace — (auth) direcciones de suscripción del usuario actual.
router.get(
  '/enlace',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { id, hace_guardias: haceGuardias } = req.user;
    const enlace = (cual) => {
      const ruta = `${cual === 'todas' ? 'todas/' : ''}${encodeURIComponent(id)}/${firmaDe(id, cual)}.ics`;
      const url = `https://${req.get('host')}/ical/${ruta}`;
      return { url, webcal: url.replace(/^https/, 'webcal') };
    };
    const mias = haceGuardias ? enlace('mias') : null;
    const todas = enlace('todas');
    // url y webcal sueltos: para quien tenga abierta la versión anterior de la app.
    res.json({ ...(mias || todas), mias, todas });
  }),
);

/** Guardias publicadas desde `desde`: todas, o solo los días en que la tiene `uid`. */
async function guardiasDesde(desde, uid, cual) {
  const { rows } = await query(
    `SELECT s.fecha, s.user_id, u.nombre
       FROM shifts s
       JOIN month_plans p ON p.id = s.plan_id AND p.estado = 'publicado'
       JOIN users u ON u.id = s.user_id
      WHERE s.fecha >= $1
        AND ($2::boolean OR s.fecha IN (SELECT fecha FROM shifts WHERE user_id = $3))
      ORDER BY s.fecha, s.slot`,
    [desde, cual === 'todas', uid],
  );
  return rows.map((r) => ({ ...r, fecha: toISODate(r.fecha) }));
}

const HOSPITAL = 'Hospital Universitario de Dénia\nhttps://guardiasdenia.vercel.app';

async function eventosMias(uid, desde) {
  const internas = await guardiasDesde(desde, uid, 'mias');
  const { rows: externas } = await query(
    'SELECT fecha, lugar FROM guardias_externas WHERE user_id = $1 AND fecha >= $2 ORDER BY fecha',
    [uid, desde],
  );
  return [
    ...internas.filter((g) => g.user_id === uid).map(({ fecha }) => {
      const companero = internas.find((g) => g.fecha === fecha && g.user_id !== uid);
      return {
        uid: `${fecha}-${uid}`,
        fecha,
        titulo: companero ? `Guardia con ${companero.nombre}` : 'Guardia',
        detalle: HOSPITAL,
        roja: true,
        ocupado: true,
      };
    }),
    ...externas.map(({ fecha, lugar }) => ({
      uid: `externa-${toISODate(fecha)}-${uid}`,
      fecha: toISODate(fecha),
      titulo: `Guardia externa${lugar ? ` · ${lugar}` : ''}`,
      detalle: 'Rotación fuera del Hospital Universitario de Dénia',
      lugar,
      roja: true,
      ocupado: true,
    })),
  ];
}

/** Una por residente: en la vista de mes de un móvil, dos nombres juntos no se leen. */
async function eventosTodas(user, desde) {
  const guardias = await guardiasDesde(desde, user.id, 'todas');
  return guardias.map((g) => {
    const suya = g.user_id === user.id;
    const juntos = guardias.filter((x) => x.fecha === g.fecha).map((x) => x.nombre);
    return {
      uid: `todas-${g.fecha}-${g.user_id}`,
      fecha: g.fecha,
      titulo: g.nombre,
      detalle: `De guardia: ${juntos.join(' + ')}\n${HOSPITAL}`,
      // a quien hace guardias se le señalan las suyas; a un tutor, todas
      roja: suya || !user.hace_guardias,
      ocupado: suya,
    };
  });
}

/** Feed público firmado (sin JWT). Con ?descargar=1, como archivo suelto. */
const servir = (cual) => asyncHandler(async (req, res) => {
  const { uid, firma } = req.params;
  const dada = Buffer.from(firma);
  const esperada = Buffer.from(firmaDe(uid, cual));
  if (dada.length !== esperada.length || !crypto.timingSafeEqual(dada, esperada)) {
    throw errores.noAutorizado('Enlace de calendario inválido.');
  }

  const { rows } = await query('SELECT id, hace_guardias FROM users WHERE id = $1 AND activo', [uid]);
  const user = rows[0];
  if (!user) throw errores.noEncontrado('Usuario no encontrado.');

  // Todo el año en curso y, como mínimo, los tres últimos meses.
  const hoy = toISODate(new Date());
  const desde = [`${hoy.slice(0, 4)}-01-01`, addDays(hoy, -92)].sort()[0];

  const ics = calendario({
    nombre: cual === 'todas' ? 'Guardias Dénia (todas)' : 'Guardias Dénia',
    descripcion: 'Guardias de residentes del Hospital Universitario de Dénia. Se actualiza solo.',
    eventos: await (cual === 'todas' ? eventosTodas(user, desde) : eventosMias(uid, desde)),
  });

  res.set('Content-Type', 'text/calendar; charset=utf-8');
  // Sin copias por el camino; si no ha cambiado nada, el ETag de Express responde 304.
  res.set('Cache-Control', 'private, no-cache');
  if (req.query.descargar) res.attachment('guardias-denia.ics');
  res.send(ics);
});

router.get('/todas/:uid/:firma.ics', servir('todas'));
router.get('/:uid/:firma.ics', servir('mias'));

module.exports = router;
