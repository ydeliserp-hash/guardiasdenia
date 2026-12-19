'use strict';

/* Entrar con Face ID / huella (ver services/passkeys.js). Cuelga de /auth/passkey. */
const express = require('express');
const { z } = require('zod');

const { requireAuth } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const asyncHandler = require('../middleware/asyncHandler');
const { signAccessToken } = require('../utils/jwt');
const { serializeUser } = require('../utils/serialize');
const passkeys = require('../services/passkeys');

const router = express.Router();

const respuesta = z.object({ id: z.string().min(1).max(1024), rawId: z.string().max(1024), type: z.literal('public-key') }).passthrough();
const reto = z.string().min(1).max(2000);

// ---- con la sesión iniciada: ver, activar y quitar dispositivos ----
router.get('/', requireAuth, asyncHandler(async (req, res) => {
  res.json(await passkeys.dispositivos(req.user.id));
}));
router.post('/registro/opciones', requireAuth, asyncHandler(async (req, res) => {
  res.json(await passkeys.opcionesRegistro(req.user));
}));
router.post(
  '/registro',
  requireAuth,
  validate(z.object({ reto, respuesta, dispositivo: z.string().trim().min(1).max(40) })),
  asyncHandler(async (req, res) => {
    res.status(201).json(await passkeys.registrar(req.user, req.body));
  }),
);
router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  await passkeys.quitar(req.user.id, req.params.id);
  res.json({ ok: true });
}));

// ---- para entrar (sin sesión) → { token, user }, igual que /auth/login ----
router.post('/entrar/opciones', asyncHandler(async (_req, res) => {
  res.json(await passkeys.opcionesEntrar());
}));
router.post('/entrar', validate(z.object({ reto, respuesta })), asyncHandler(async (req, res) => {
  const user = await passkeys.entrar(req.body);
  res.json({ token: signAccessToken(user), user: serializeUser(user) });
}));

module.exports = router;
