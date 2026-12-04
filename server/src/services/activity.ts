import { query } from "../db/pool.js";
import { randomToken, sha256Hex } from "../util/crypto.js";

/**
 * Devices and security activity for the account dashboard.
 *
 * Devices are the provider's own sessions, joined to the browser details
 * captured when each one signed in; a session that has expired or been
 * destroyed drops out of the list on its own. Nothing here decides whether
 * someone is signed in — the provider's Session remains the only authority.
 */

export const EVENT_TYPES = [
  "sign_in",
  "password_changed",
  "mfa_enabled",
  "mfa_disabled",
  "name_changed",
  "session_revoked",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface ClientInfo {
  userAgent: string | undefined;
  ip: string | undefined;
}

export interface AccountEvent {
  type: EventType;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
}

export interface Device {
  id: string;
  /** Matches oidc_payloads.uid for the session behind this device. */
  uidKey: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
  lastSeenAt: Date;
  /** Client ids the session has signed in to. */
  clientIds: string[];
}

/** The key oidc_payloads.uid holds for a session uid; see oidc/adapter.pg.ts. */
export const sessionUidKey = (uid: string): string => sha256Hex(uid);

const clip = (value: string | undefined, max: number): string | null =>
  value ? value.slice(0, max) : null;

export async function recordEvent(
  accountId: string,
  type: EventType,
  info: ClientInfo,
): Promise<void> {
  await query(
    `INSERT INTO account_events (account_id, type, user_agent, ip) VALUES ($1, $2, $3, $4)`,
    [accountId, type, clip(info.userAgent, 512), clip(info.ip, 64)],
  );
}

export async function listEvents(accountId: string, limit = 20): Promise<AccountEvent[]> {
  const rows = await query<{
    type: EventType;
    user_agent: string | null;
    ip: string | null;
    created_at: Date;
  }>(
    `SELECT type, user_agent, ip, created_at
       FROM account_events
      WHERE account_id = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [accountId, limit],
  );
  return rows.map((row) => ({
    type: row.type,
    userAgent: row.user_agent,
    ip: row.ip,
    createdAt: row.created_at,
  }));
}

/**
 * Note that a session was used. Returns true the first time a session is seen,
 * which is when it signed in.
 */
export async function trackSession(
  accountId: string,
  uid: string,
  info: ClientInfo,
): Promise<boolean> {
  const rows = await query<{ inserted: boolean }>(
    `INSERT INTO session_devices (id, account_id, uid_key, user_agent, ip)
          VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (uid_key) DO UPDATE SET
          last_seen_at = now(),
          ip = EXCLUDED.ip
     RETURNING (xmax = 0) AS inserted`,
    [randomToken(16), accountId, sessionUidKey(uid), clip(info.userAgent, 512), clip(info.ip, 64)],
  );
  return rows[0]?.inserted === true;
}

export async function listDevices(accountId: string): Promise<Device[]> {
  const rows = await query<{
    id: string;
    uid_key: string;
    user_agent: string | null;
    ip: string | null;
    created_at: Date;
    last_seen_at: Date;
    authorizations: Record<string, unknown> | null;
  }>(
    `SELECT d.id, d.uid_key, d.user_agent, d.ip, d.created_at, d.last_seen_at,
            p.payload -> 'authorizations' AS authorizations
       FROM session_devices d
       JOIN oidc_payloads p ON p.type = 'Session' AND p.uid = d.uid_key
      WHERE d.account_id = $1
        AND p.payload ->> 'accountId' = $1
        AND (p.expires_at IS NULL OR p.expires_at > now())
      ORDER BY d.last_seen_at DESC`,
    [accountId],
  );
  return rows.map((row) => ({
    id: row.id,
    uidKey: row.uid_key,
    userAgent: row.user_agent,
    ip: row.ip,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    clientIds: Object.keys(row.authorizations ?? {}),
  }));
}

/** The raw session uid behind one of this account's devices, for revocation. */
export async function sessionUidForDevice(
  accountId: string,
  deviceId: string,
): Promise<string | undefined> {
  const rows = await query<{ uid: string | null }>(
    `SELECT p.payload ->> 'uid' AS uid
       FROM session_devices d
       JOIN oidc_payloads p ON p.type = 'Session' AND p.uid = d.uid_key
      WHERE d.id = $1 AND d.account_id = $2 AND p.payload ->> 'accountId' = $2`,
    [deviceId, accountId],
  );
  return rows[0]?.uid ?? undefined;
}

export async function forgetDevice(uid: string): Promise<void> {
  await query(`DELETE FROM session_devices WHERE uid_key = $1`, [sessionUidKey(uid)]);
}
