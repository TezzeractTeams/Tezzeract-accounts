-- Organisations, invitations and the membership audit trail.
--
-- This service is now the single writer of `memberships`. Products manage
-- organisations through /api/v1/orgs (http/routes/orgs.ts) with the user's own
-- access token; every rule lives in services/orgs.ts.

CREATE TABLE IF NOT EXISTS organizations (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT        NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    created_by  TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at  TIMESTAMPTZ
);

-- Membership rows written before this migration may reference organisations
-- that were never recorded; give each one a placeholder so the foreign key
-- can be added. Rename them through PATCH /api/v1/orgs/:orgId.
INSERT INTO organizations (id, name, created_by)
SELECT DISTINCT m.org_id, 'Organisation', 'migration'
  FROM memberships m
 WHERE NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = m.org_id);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'memberships_org_fk'
    ) THEN
        ALTER TABLE memberships
            ADD CONSTRAINT memberships_org_fk FOREIGN KEY (org_id)
            REFERENCES organizations (id) ON DELETE CASCADE;
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS memberships_one_owner_per_org
    ON memberships (org_id) WHERE role = 'owner';

-- Emails are stored only as sha256(lower(email)), like limiter keys: the
-- table can match an invitation at sign-in without being a list of addresses.
CREATE TABLE IF NOT EXISTS org_invitations (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id      UUID        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    email_hash  TEXT        NOT NULL,
    role        TEXT        NOT NULL CHECK (role IN ('admin', 'member', 'viewer')),
    invited_by  TEXT        NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL DEFAULT now() + interval '7 days',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (org_id, email_hash)
);

CREATE INDEX IF NOT EXISTS org_invitations_email_idx ON org_invitations (email_hash);

CREATE TABLE IF NOT EXISTS membership_events (
    id          BIGINT      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    org_id      UUID        NOT NULL,
    actor_id    TEXT        NOT NULL,
    action      TEXT        NOT NULL,
    target_id   TEXT,
    from_role   TEXT,
    to_role     TEXT,
    client_id   TEXT        NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS membership_events_org_idx
    ON membership_events (org_id, created_at DESC, id DESC);
