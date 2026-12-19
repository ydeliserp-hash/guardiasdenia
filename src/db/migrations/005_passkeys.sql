-- ============================================================================
-- 005 — Entrar con Face ID / huella (passkeys, WebAuthn)
-- NO hace falta pegarlo en Supabase: src/services/passkeys.js crea esta misma
-- tabla sola la primera vez que se usa. Solo guarda claves PÚBLICAS.
-- ============================================================================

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
);

CREATE INDEX IF NOT EXISTS idx_passkeys_user ON passkeys (user_id);
ALTER TABLE passkeys ENABLE ROW LEVEL SECURITY;
