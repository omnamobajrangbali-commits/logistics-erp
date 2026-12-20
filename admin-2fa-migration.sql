-- Non-breaking RFC 6238 TOTP 2FA columns for public.user_master
-- Safe to run repeatedly; preserves all existing columns and leaves totp_enabled = FALSE.

ALTER TABLE public.user_master
    ADD COLUMN IF NOT EXISTS totp_secret TEXT,
    ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS totp_backup_codes TEXT,
    ADD COLUMN IF NOT EXISTS totp_last_step BIGINT;
