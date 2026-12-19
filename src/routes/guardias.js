'use strict';

const express = require('express');
const { z } = require('zod');

const { query, withTransaction } = require('../config/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const asyncHandler = require('../middleware/asyncHandler');
const { errores } = require('../utils/errors');
const { esAdmin, getPlan, getOrCreatePlan, mapaGuardiasMes } = require('../services/calendar');
const { registrarAuditoria } = require('../services/audit');
const { isValidISODate, yearOf, monthOf, toISODate, addDays, shortLabel } = require('../utils/dates');

const router = express.Router();

const anioMesQuery = z.object({
  anio: z.coerce.number().int().min(2000).max(2100),
  mes: z.coerce.number().int().min(1).max(12),
});

const asignacionBody = z.object({
  // Hasta 2 residentes por día (la regla "máx. 2" la garantiza también la BD).
  user_ids: z.array(z.string().min(1)).max(2, 'Como máximo 2 residentes por día.'),
});

// GET /guardias?anio=&mes=  → { [día]: [userId, ...] }  (forma del prototipo)
router.get(
  '/',
  requireAuth,
  validate(anioMesQuery, 'query'),
  asyncHandler(async (req, res) => {
    const { anio, mes } = req.query;
    const plan = await getPlan({ query }, anio, mes);
    const visible = (plan && plan.estado === 'publicado') || esAdmin(req.user.role);
    const guardias = visible ? await mapaGuardiasMes({ query }, anio, mes) : {};
    res.json(guardias);
  }),
);

/** REGLA DURA: lanza 422 si el usuario tiene guardia (interna o externa) el día antes o el día después. */
async function exigirSinConsecutivos(client, uid, nombre, fecha) {
  const { rows: vecinos } = await client.query(
    `SELECT fecha FROM shifts WHERE user_id = $1 AND fecha = ANY($2::date[])
     UNION ALL
     SELECT fecha FROM guardias_externas WHERE user_id = $1 AND fecha = ANY($2::date[])`,
    [uid, [addDays(fecha, -1), addDays(fecha, 1)]],
  );
  if (vecinos.length) {
    const dias = vecinos.map((v) => shortLabel(toISODate(v.fecha))).join(' y ');
    throw errores.reglaNegocio(
      `No permitido: ${nombre} quedaría con guardias en días consecutivos `
      + `(${shortLabel(fecha)} junto a ${dias}). La prohibición de días seguidos es absoluta.`,
    );
  }
}

/** Guardias actuales de esas fechas, bloqueadas hasta el final de la transacción → fecha ⇒ [userId] */
async function leerDias(client, fechas) {
  const { rows } = await client.query(
    'SELECT fecha, user_id FROM shifts WHERE fecha = ANY($1::date[]) ORDER BY fecha, slot FOR UPDATE',
    [fechas],
  );
  return (f) => rows.filter((r) => toISODate(r.fecha) === f).map((r) => r.user_id);
}

/**
 * Deja cada día de `cambios` ({ fecha, antes, despues }) como diga `despues`, todo
 * de una vez. Las reglas se miran sobre el resultado FINAL: hacerlo día a día
 * fallaría con días contiguos, por los estados intermedios.
 */
async function aplicarDias(client, cambios, { actorId, detalle, permitirBajas = false }) {
  const { rows: us } = await client.query(
    'SELECT id, nombre, activo, hace_guardias FROM users WHERE id = ANY($1)',
    [[...new Set(cambios.flatMap((c) => c.despues))]],
  );
  const porId = Object.fromEntries(us.map((u) => [u.id, u]));

  await client.query('DELETE FROM shifts WHERE fecha = ANY($1::date[])', [cambios.map((c) => c.fecha)]);
  const planes = {};
  for (const c of cambios) {
    const mes = c.fecha.slice(0, 7);
    planes[mes] = planes[mes] || await getOrCreatePlan(client, yearOf(c.fecha), monthOf(c.fecha));
    for (const [i, uid] of c.despues.entries()) {
      if (!porId[uid]) throw errores.validacion('Uno de los residentes ya no existe.');
      await client.query(
        'INSERT INTO shifts (fecha, user_id, plan_id, slot) VALUES ($1, $2, $3, $4)',
        [c.fecha, uid, planes[mes].id, i + 1],
      );
    }
  }
  for (const c of cambios) {
    for (const uid of c.despues.filter((id) => !c.antes.includes(id))) {
      const u = porId[uid];
      if (!permitirBajas) {
        if (!u.activo) throw errores.validacion(`${u.nombre} está dado de baja y no puede recibir guardias nuevas.`);
        if (!u.hace_guardias) throw errores.validacion(`${u.nombre} no hace guardias.`);
      }
      await exigirSinConsecutivos(client, uid, u.nombre, c.fecha);
    }
    await registrarAuditoria(client, {
      entidad: 'guardia',
      entidadId: c.fecha,
      accion: 'asignacion_guardia',
      actorId,
      detalle: { fecha: c.fecha, antes: c.antes, despues: c.despues, plan_id: planes[c.fecha.slice(0, 7)].id, ...detalle },
    });
  }
}

const fechaISO = z.string().refine(isValidISODate, 'Las fechas deben tener formato YYYY-MM-DD y ser válidas.');
const CAMBIADO = 'El calendario ha cambiado mientras tanto. Míralo de nuevo y repite el cambio.';

// POST /guardias/restaurar  (r4/tutor)  { dias: [{ fecha, antes, despues }] }
// Deshacer y rehacer (Ctrl+Z). `antes` es lo que hay ahora según quien deshace: si
// alguien lo ha tocado entretanto, no se pisa y se avisa. Permite devolver su
// guardia a quien está de baja, porque es volver a como estaba.
router.post(
  '/restaurar',
  requireAuth,
  requireRole('r4', 'tutor'),
  validate(z.object({
    dias: z.array(z.object({
      fecha: fechaISO,
      antes: z.array(z.string().min(1)).max(2),
      despues: z.array(z.string().min(1)).max(2).refine((l) => new Set(l).size === l.length, 'Residente repetido.'),
    })).min(1).max(31),
  })),
  asyncHandler(async (req, res) => {
    const { dias } = req.body;
    if (new Set(dias.map((d) => d.fecha)).size !== dias.length) throw errores.validacion('Hay un día repetido.');
    await withTransaction(async (client) => {
      const en = await leerDias(client, dias.map((d) => d.fecha));
      if (dias.some((d) => JSON.stringify(en(d.fecha)) !== JSON.stringify(d.antes))) {
        throw errores.conflicto('No se puede deshacer: alguien ha cambiado esos días después.');
      }
      await aplicarDias(client, dias, { actorId: req.user.id, detalle: { deshacer: true }, permitirBajas: true });
    });
    res.json({ ok: true });
  }),
);

// POST /guardias/intercambiar  (r4/tutor)  { dia_a, dia_b, user_a?, user_b? }
// Arrastrar en la edición del calendario:
//   · con user_a y user_b: esos dos residentes se cambian el día;
//   · solo con user_a: pasa del día a al día b, que tiene que estar vacío;
//   · sin residentes: se intercambian los dos días enteros.
router.post(
  '/intercambiar',
  requireAuth,
  requireRole('r4', 'tutor'),
  validate(z.object({
    dia_a: fechaISO, dia_b: fechaISO, user_a: z.string().min(1).optional(), user_b: z.string().min(1).optional(),
  })),
  asyncHandler(async (req, res) => {
    const { dia_a: a, dia_b: b, user_a: ua, user_b: ub } = req.body;
    if (a === b) throw errores.validacion('Elige dos días distintos.');
    if (ub && !ua) throw errores.validacion('Falta el residente del primer día.');

    const dias = await withTransaction(async (client) => {
      const en = await leerDias(client, [a, b]);
      if (!en(a).length && !en(b).length) throw errores.validacion('Ninguno de los dos días tiene guardia.');
      let nuevoA = en(b), nuevoB = en(a);
      if (ua) {
        // el calendario pudo cambiar desde otro dispositivo mientras se arrastraba
        if (!en(a).includes(ua) || (ub ? !en(b).includes(ub) : en(b).length > 0)) {
          throw errores.conflicto(CAMBIADO);
        }
        if (en(b).includes(ua) || en(a).includes(ub)) {
          throw errores.reglaNegocio('Ese residente ya tiene guardia ese día.');
        }
        nuevoA = ub ? en(a).map((id) => (id === ua ? ub : id)) : en(a).filter((id) => id !== ua);
        nuevoB = ub ? en(b).map((id) => (id === ub ? ua : id)) : [ua];
      }
      const cambios = [
        { fecha: a, antes: en(a), despues: nuevoA },
        { fecha: b, antes: en(b), despues: nuevoB },
      ];
      await aplicarDias(client, cambios, { actorId: req.user.id, detalle: { intercambio_dias: [a, b] } });
      return Object.fromEntries(cambios.map((c) => [c.fecha, c.despues]));
    });

    res.json({ ok: true, dias });
  }),
);

// PUT /guardias/:fecha  (r4/tutor)  → asigna hasta 2 residentes a un día.
// La prohibición de DÍAS CONSECUTIVOS es absoluta y se aplica también aquí:
// ni R4 ni tutor pueden dejar a un residente con guardias en días seguidos
// (cruza meses). Los límites Vi/Sa/Do no bloquean la planilla (solo los
// cambios/cesiones), pero el máximo de 2 por día sí se respeta.
router.put(
  '/:fecha',
  requireAuth,
  requireRole('r4', 'tutor'),
  validate(asignacionBody),
  asyncHandler(async (req, res) => {
    const { fecha } = req.params;
    if (!isValidISODate(fecha)) {
      throw errores.validacion('La fecha debe tener formato YYYY-MM-DD y ser válida.');
    }
    const { user_ids: userIds } = req.body;

    // Sin duplicados.
    if (new Set(userIds).size !== userIds.length) {
      throw errores.validacion('No puedes asignar al mismo residente dos veces el mismo día.');
    }

    const resultado = await withTransaction(async (client) => {
      // Estado anterior (para auditoría y para distinguir altas de retenciones).
      const { rows: antesRows } = await client.query(
        'SELECT user_id FROM shifts WHERE fecha = $1 ORDER BY slot',
        [fecha],
      );
      const antes = antesRows.map((r) => r.user_id);

      // Valida que los usuarios existan. Estar activo y hacer guardias solo
      // se exige a los AÑADIDOS nuevos: mantener (o quitar) a alguien que ya
      // estaba ese día —aunque esté de baja— siempre debe ser posible.
      const nombres = {};
      if (userIds.length) {
        const { rows: validos } = await client.query(
          'SELECT id, nombre, hace_guardias, activo FROM users WHERE id = ANY($1)',
          [userIds],
        );
        const byId = Object.fromEntries(validos.map((u) => [u.id, u]));
        for (const id of userIds) {
          const u = byId[id];
          if (!u) throw errores.validacion(`El usuario ${id} no existe.`);
          nombres[id] = u.nombre;
          if (antes.includes(id)) continue; // ya estaba: se puede conservar
          if (!u.activo) throw errores.validacion(`${u.nombre} está dado de baja y no puede recibir guardias nuevas.`);
          if (!u.hace_guardias) throw errores.validacion(`${u.nombre} no hace guardias.`);
        }
      }

      // REGLA DURA: ningún residente puede quedar con guardia en días
      // consecutivos, tampoco al editar la planilla (cruza meses).
      // Solo se comprueba a los añadidos nuevos (los retenidos ya estaban).
      for (const uid of userIds.filter((id) => !antes.includes(id))) {
        await exigirSinConsecutivos(client, uid, nombres[uid], fecha);
      }

      const anio = yearOf(fecha);
      const mes = monthOf(fecha);
      const plan = await getOrCreatePlan(client, anio, mes);

      // Reemplaza la asignación del día.
      await client.query('DELETE FROM shifts WHERE fecha = $1', [fecha]);
      let slot = 1;
      for (const uid of userIds) {
        await client.query(
          'INSERT INTO shifts (fecha, user_id, plan_id, slot) VALUES ($1, $2, $3, $4)',
          [fecha, uid, plan.id, slot],
        );
        slot += 1;
      }

      await registrarAuditoria(client, {
        entidad: 'guardia',
        entidadId: fecha,
        accion: 'asignacion_guardia',
        actorId: req.user.id,
        detalle: { fecha, antes, despues: userIds, plan_id: plan.id },
      });

      return { fecha: toISODate(fecha), user_ids: userIds, plan_estado: plan.estado };
    });

    res.json({ ok: true, ...resultado });
  }),
);

module.exports = router;
