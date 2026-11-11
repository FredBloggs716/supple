-- Two-step sign-in (TOTP authenticator apps) + single-use recovery codes.
-- Kept in their own tables so the positional INSERTs into users stay valid.
CREATE TABLE IF NOT EXISTS totp(
  user TEXT PRIMARY KEY,
  secret TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  last_step INTEGER NOT NULL DEFAULT 0
);
-- code is the SHA-256 of the recovery code; the plain code is shown once.
CREATE TABLE IF NOT EXISTS recovery_codes(
  user TEXT NOT NULL,
  code TEXT NOT NULL,
  PRIMARY KEY(user, code)
);
