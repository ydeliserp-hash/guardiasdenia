'use strict';

const express = require('express');
const cors = require('cors');

const env = require('./config/env');
const { query } = require('./config/db');
const { notFound, errorHandler } = require('./middleware/error');

const authRoutes = require('./routes/auth');
const passkeysRoutes = require('./routes/passkeys');
const planesRoutes = require('./routes/planes');
const guardiasRoutes = require('./routes/guardias');
const estadisticasRoutes = require('./routes/estadisticas');
const solicitudesRoutes = require('./routes/solicitudes');
const notificacionesRoutes = require('./routes/notificaciones');
const usuariosRoutes = require('./routes/usuarios');
const auditoriaRoutes = require('./routes/auditoria');
const pushRoutes = require('./routes/push');
const tareasRoutes = require('./routes/tareas');
const icalRoutes = require('./routes/ical');
const guardiasExternasRoutes = require('./routes/guardiasExternas');
const publicoRoutes = require('./routes/publico');

function createApp() {
  const app = express();

  app.use(cors({
    origin: env.corsOrigin === '*' ? true : env.corsOrigin.split(',').map((s) => s.trim()),
  }));
  app.use(express.json());

  // Portada informativa (la raíz no es parte de la API).
  app.get('/', (_req, res) => res.json({
    servicio: 'API de Guardias de Residentes — Hospital U. de Dénia',
    estado: 'en funcionamiento',
    nota: 'Esto es la API (el motor de datos). La aplicación visual es el frontend, que se conecta a estas rutas.',
    rutas_principales: ['/salud', '/auth/login', '/guardias?anio=&mes=', '/solicitudes', '/notificaciones', '/estadisticas?anio='],
  }));

  // Salud del servicio (sin tocar la base de datos).
  app.get('/salud', (_req, res) => res.json({ ok: true, servicio: 'guardias-residentes-api', entorno: env.nodeEnv }));

  // Latido con acceso a la BD: un servicio de cron externo (p. ej. cron-job.org)
  // llama aquí periódicamente para que Supabase NO pause el proyecto por
  // inactividad. Hace una consulta mínima real, que es lo que cuenta como
  // actividad de base de datos.
  app.get('/salud/db', async (_req, res) => {
    try {
      await query('SELECT 1');
      res.json({ ok: true, db: 'activa' });
    } catch (e) {
      res.status(503).json({ ok: false, db: 'sin_conexion' });
    }
  });

  // Rutas de la API.
  app.use('/auth/passkey', passkeysRoutes);
  app.use('/auth', authRoutes);
  app.use('/planes', planesRoutes);
  app.use('/guardias', guardiasRoutes);
  app.use('/estadisticas', estadisticasRoutes);
  app.use('/solicitudes', solicitudesRoutes);
  app.use('/notificaciones', notificacionesRoutes);
  app.use('/usuarios', usuariosRoutes);
  app.use('/auditoria', auditoriaRoutes);
  app.use('/push', pushRoutes);
  app.use('/tareas', tareasRoutes);
  app.use('/ical', icalRoutes);
  app.use('/guardias-externas', guardiasExternasRoutes);
  app.use('/publico', publicoRoutes);

  // 404 + manejador de errores (siempre al final).
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
