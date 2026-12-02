-- Devices and security activity shown on accounts.tezzeract.com.
--
-- session_devices adds what the provider's Session record lacks: which browser
-- and address a session came from. One row per provider session, keyed by the
-- same SHA-256 of the session uid that oidc_payloads.uid holds, so the two join
-- without either table storing the uid itself. `id` is a separate random value
-- and is the only identifier the browser ever sees.

CREATE TABLE IF NOT EXISTS session_devices (
    id           TEXT        PRIMARY KEY,
    account_id   TEXT        NOT NULL,
    uid_key      TEXT        NOT NULL UNIQUE,
    user_agent   TEXT,
    ip           TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS session_devices_account_idx
    ON session_devices (account_id, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS account_events (
    id          BIGSERIAL   PRIMARY KEY,
    account_id  TEXT        NOT NULL,
    type        TEXT        NOT NULL,
    user_agent  TEXT,
    ip          TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS account_events_account_idx
    ON account_events (account_id, created_at DESC);
