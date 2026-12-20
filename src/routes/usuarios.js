'use strict';

const express = require('express');
const crypto = require('crypto');
const { z } = require('zod');

const { query, withTransaction } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const asyncHandler = require('../middleware/asyncHandler');
const { errores } = require('../utils/errors');
const { serializeUser } = require('../utils/serialize');
const { registrarAuditoria } = require('../services/audit');

const router = express.Router();

// Claves de la paleta (las mismas que en public/mock.js, donde está el color que
// corresponde a cada una). La base de datos admite dos más, «lavanda» y «lila»,
// que ya no se usan.
const COLORES = ['amarillo', 'cielo', 'bebe', 'salvia', 'menta', 'melocoton', 'coral', 'turquesa', 'rosa', 'arena'];
const COLOR_OCUPADO = 'Ese color ya lo tiene otra persona. Elige otro.';
const ROLES = ['tutor', 'r4', 'residente', 'externo'];

const altaSchema = z.object({
  nombre: z.string().trim().min(1, 'El nombre es obligatorio.'),
  trato: z.string().trim().min(1).optional(),
  dni: z.string().trim().min(1, 'El DNI es obligatorio.'),
  role: z.enum(ROLES),
  anio: z.string().trim().min(1, 'El año/etiqueta de residencia es obligatorio.'),
  // El tutor no necesita color (no sale en el calendario); el resto sí.
  color: z.enum(COLORES, { errorMap: () => ({ message: 'Elige un color de la lista.' }) }).optional(),
  aplica_limites: z.boolean().optional(),
  hace_guardias: z.boolean().optional(),
}).refine((d) => d.role === 'tutor' || !!d.color, {
  message: 'El color es obligatorio (excepto para el tutor).',
  path: ['color'],
});

const editarSchema = z.object({
  nombre: z.string().trim().min(1).optional(),
  trato: z.string().trim().min(1).optional(),
  // Para nombres compuestos, donde no se pueden deducir: "Katterin Alicia
  // Castillo Mariño" → KC (nombre y primer apellido), no KA.
  iniciales: z.string().trim().min(1).max(2).toUpperCase().optional(),
  dni: z.string().trim().min(1).optional(),
  anio: z.string().trim().min(1).optional(),
  role: z.enum(ROLES).optional(),
  // null = quitar el color (p. ej. al pasar a tutor)
  color: z.enum(COLORES, { errorMap: () => ({ message: 'Elige un color de la lista.' }) }).nullable().optional(),
  aplica_limites: z.boolean().optional(),
  hace_guardias: z.boolean().optional(),
  activo: z.boolean().optional(),
}).refine((obj) => Object.keys(obj).length > 0, { message: 'No hay nada que actualizar.' });

/** Iniciales (2 letras) a partir del nombre: "Carmen Bisbal" → "CB". */
function derivarIniciales(nombre) {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  const primera = partes[0] || '';
  const segunda = partes[1] || '';
  const ini = segunda ? primera[0] + segunda[0] : primera.slice(0, 2);
  return ini.toUpperCase().slice(0, 2);
}

/** Código de activación legible, de un solo uso y sin caducidad. */
function generarCodigo() {
  return crypto.randomBytes(5).toString('hex').toUpperCase().slice(0, 8); // p.ej. "A1B2C3D4"
}

async function colorOcupado(db, color, excluirId = null) {
  const { rows } = await db.query(
    'SELECT id FROM users WHERE color = $1 AND activo = TRUE AND ($2::text IS NULL OR id <> $2)',
    [color, excluirId],
  );
  return rows.length > 0;
}

// GET /usuarios — staff (r4/tutor) ve la lista completa (incl. código de
// activación pendiente); el resto ve los campos públicos de los usuarios
// activos (sin DNI), necesarios para pintar calendario y solicitudes.
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const esStaff = ['r4', 'tutor'].includes(req.user.role);
    if (esStaff) {
      const { rows } = await query('SELECT * FROM users ORDER BY activo DESC, nombre ASC');
      return res.json(rows.map((u) => serializeUser(u, { incluirCodigo: true })));
    }
    // También los inactivos (sin DNI): guardias y solicitudes antiguas pueden
    // referenciarlos y el calendario debe poder pintarlos siempre.
    const { rows } = await query('SELECT * FROM users ORDER BY activo DESC, nombre ASC');
    res.json(rows.map((u) => {
      const pub = serializeUser(u);
      delete pub.dni;
      return pub;
    }));
  }),
);

// POST /usuarios — alta (solo tutor). Genera código de activación sin caducidad.
router.post(
  '/',
  requireAuth,
  requireRole('tutor'),
  validate(altaSchema),
  asyncHandler(async (req, res) => {
    const { nombre, dni, role, anio } = req.body;
    // El tutor se crea sin color (no aparece en el calendario).
    const color = role === 'tutor' ? null : req.body.color;
    const trato = req.body.trato || nombre;
    const iniciales = derivarIniciales(nombre);
    // El tutor no hace guardias; el resto sí por defecto.
    const haceGuardias = req.body.hace_guardias ?? (role !== 'tutor');
    // Por defecto aplica límites, salvo que se indique lo contrario (externos).
    const aplicaLimites = req.body.aplica_limites ?? true;
    const codigo = generarCodigo();

    const creado = await withTransaction(async (client) => {
      if (color && await colorOcupado(client, color)) {
        throw errores.conflicto(COLOR_OCUPADO);
      }
      const { rows: dniRows } = await client.query('SELECT nombre, activo FROM users WHERE dni = $1', [dni]);
      if (dniRows.length) {
        const { nombre: otro, activo } = dniRows[0];
        throw errores.conflicto(`Ese DNI ya es de ${otro}${activo ? '' : ', que está de baja'}. No puede haber dos usuarios con el mismo DNI.`);
      }

      const { rows } = await client.query(
        `INSERT INTO users
           (nombre, trato, iniciales, dni, role, anio, color, hace_guardias, aplica_limites, activation_code)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [nombre, trato, iniciales, dni, role, anio, color, haceGuardias, aplicaLimites, codigo],
      );
      const user = rows[0];

      await registrarAuditoria(client, {
        entidad: 'usuario',
        entidadId: user.id,
        accion: 'alta_usuario',
        actorId: req.user.id,
        estadoNuevo: 'activo',
        detalle: { nombre, dni, role, anio, color, hace_guardias: haceGuardias, aplica_limites: aplicaLimites },
      });

      return user;
    });

    // Devuelve el código de activación para entregárselo al nuevo usuario.
    res.status(201).json(serializeUser(creado, { incluirCodigo: true }));
  }),
);

/**
 * Las altas y los colores son solo del tutor. Para que un R4 no pueda saltárselo,
 * tampoco puede dar ni quitar el rol de tutor ni reactivar a quien está de baja.
 */
function exigirPermitidoAR4(cambios, prev) {
  if ('color' in cambios && cambios.color !== prev.color) {
    throw errores.prohibido('Solo un tutor puede cambiar los colores.');
  }
  if (cambios.role && cambios.role !== prev.role && [cambios.role, prev.role].includes('tutor')) {
    throw errores.prohibido('Solo un tutor puede dar o quitar el rol de tutor.');
  }
  if (cambios.activo && !prev.activo) {
    throw errores.prohibido('Solo un tutor puede dar de alta a un usuario.');
  }
}

// PATCH /usuarios/:id — editar (r4/tutor; el R4, con límites). Incluye toggle aplica_limites.
router.patch(
  '/:id',
  requireAuth,
  requireRole('r4', 'tutor'),
  validate(editarSchema),
  asyncHandler(async (req, res) => {
    const cambios = req.body;

    const actualizado = await withTransaction(async (client) => {
      const { rows: prevRows } = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [req.params.id]);
      const prev = prevRows[0];
      if (!prev) throw errores.noEncontrado('Usuario no encontrado.');
      if (req.user.role !== 'tutor') exigirPermitidoAR4(cambios, prev);

      if (cambios.color && cambios.color !== prev.color) {
        if (await colorOcupado(client, cambios.color, prev.id)) {
          throw errores.conflicto(COLOR_OCUPADO);
        }
      }

      // Construye el SET dinámico solo con los campos enviados.
      const campos = { ...cambios };
      if (campos.dni) {
        campos.dni = campos.dni.toUpperCase();
        const { rows: dup } = await client.query(
          'SELECT 1 FROM users WHERE dni = $1 AND id <> $2',
          [campos.dni, prev.id],
        );
        if (dup.length) throw errores.conflicto('Ya existe otro usuario con ese DNI.');
      }
      // Solo si el nombre cambia de verdad: el formulario lo envía siempre y
      // editar otro campo (p. ej. R1 → R2) no debe tocar las iniciales.
      if (cambios.nombre && cambios.nombre !== prev.nombre && !cambios.iniciales) {
        campos.iniciales = derivarIniciales(cambios.nombre);
      }
      const cols = Object.keys(campos);
      const sets = cols.map((c, i) => `${c} = $${i + 2}`);
      const valores = cols.map((c) => campos[c]);

      const { rows } = await client.query(
        `UPDATE users SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
        [prev.id, ...valores],
      );
      const user = rows[0];

      // Si cambió 'activo', registra alta/baja; si no, edición genérica.
      let accion = 'editado_usuario';
      let estadoAnterior = null;
      let estadoNuevo = null;
      if ('activo' in cambios && cambios.activo !== prev.activo) {
        accion = cambios.activo ? 'alta_usuario' : 'baja_usuario';
        estadoAnterior = prev.activo ? 'activo' : 'inactivo';
        estadoNuevo = cambios.activo ? 'activo' : 'inactivo';
      }

      await registrarAuditoria(client, {
        entidad: 'usuario',
        entidadId: user.id,
        accion,
        actorId: req.user.id,
        estadoAnterior,
        estadoNuevo,
        detalle: { cambios },
      });

      return user;
    });

    res.json(serializeUser(actualizado));
  }),
);

// DELETE /usuarios/:id — baja lógica (libera el color).
router.delete(
  '/:id',
  requireAuth,
  requireRole('r4', 'tutor'),
  asyncHandler(async (req, res) => {
    const out = await withTransaction(async (client) => {
      const { rows: prevRows } = await client.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [req.params.id]);
      const prev = prevRows[0];
      if (!prev) throw errores.noEncontrado('Usuario no encontrado.');
      if (!prev.activo) throw errores.conflicto('El usuario ya está dado de baja.');

      const { rows } = await client.query(
        'UPDATE users SET activo = FALSE WHERE id = $1 RETURNING *',
        [prev.id],
      );

      await registrarAuditoria(client, {
        entidad: 'usuario',
        entidadId: prev.id,
        accion: 'baja_usuario',
        actorId: req.user.id,
        estadoAnterior: 'activo',
        estadoNuevo: 'inactivo',
        detalle: { color_liberado: prev.color },
      });

      return rows[0];
    });

    res.json({ ok: true, usuario: serializeUser(out) });
  }),
);

module.exports = router;
