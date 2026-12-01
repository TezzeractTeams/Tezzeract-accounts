import type { PoolClient } from "pg";
import type { MembershipRole } from "../contracts/claims.js";
import {
  roleAtLeast,
  type AssignableRole,
  type Invitation,
  type Member,
  type MembershipEvent,
  type MembershipEventAction,
  type Org,
} from "../contracts/orgs.js";
import { query, transaction } from "../db/pool.js";
import { sha256Hex } from "../util/crypto.js";
import { credentials } from "./credentials.js";

/**
 * Organisation and membership management.
 *
 * Framework-agnostic: no Express types cross this boundary. Every write runs
 * in a transaction that first locks the caller's own membership row, so the
 * role a decision is based on is the role at commit time — never the
 * `memberships` claim in the caller's access token, which may be stale.
 *
 * An organisation the caller does not belong to answers `not_found`, exactly
 * like one that does not exist.
 */

export interface Actor {
  userId: string;
  /** The product the call came through (the access token's aud). */
  clientId: string;
}

export type OrgErrorCode = "not_found" | "forbidden" | "last_owner" | "validation_error";

/** A rule refusal. The HTTP layer maps `code` onto the API error envelope. */
export class OrgError extends Error {
  readonly code: OrgErrorCode;

  constructor(code: OrgErrorCode) {
    super(code);
    this.name = "OrgError";
    this.code = code;
  }
}

/** Declared as a function so TypeScript narrows after `if (!x) deny(...)`. */
function deny(code: OrgErrorCode): never {
  throw new OrgError(code);
}

/* ---------------------------------- rules --------------------------------- */

export type Decision = "ok" | "forbidden" | "last_owner";

/** Owners may invite to any assignable role; admins only below themselves. */
export function decideInvite(actor: MembershipRole, role: AssignableRole): Decision {
  if (actor === "owner") return "ok";
  if (actor === "admin" && role !== "admin") return "ok";
  return "forbidden";
}

export function decideRoleChange(
  actor: MembershipRole,
  target: MembershipRole,
  next: AssignableRole,
  isSelf: boolean,
): Decision {
  if (target === "owner") return "last_owner";
  if (isSelf) return "forbidden";
  if (actor === "owner") return "ok";
  if (actor === "admin" && target !== "admin" && next !== "admin") return "ok";
  return "forbidden";
}

export function decideRemoval(
  actor: MembershipRole,
  target: MembershipRole,
  isSelf: boolean,
): Decision {
  if (target === "owner") return "last_owner";
  if (isSelf) return "ok";
  if (actor === "owner") return "ok";
  if (actor === "admin" && target !== "admin") return "ok";
  return "forbidden";
}

function enforce(decision: Decision): void {
  if (decision !== "ok") deny(decision);
}

export function invitationEmailHash(email: string): string {
  return sha256Hex(email.trim().toLowerCase());
}

/* --------------------------------- helpers -------------------------------- */

async function lockRole(
  client: PoolClient,
  orgId: string,
  userId: string,
): Promise<MembershipRole | undefined> {
  const { rows } = await client.query<{ role: MembershipRole }>(
    `SELECT m.role
       FROM memberships m
       JOIN organizations o ON o.id = m.org_id AND o.deleted_at IS NULL
      WHERE m.org_id = $1 AND m.user_id = $2
        FOR UPDATE OF m`,
    [orgId, userId],
  );
  return rows[0]?.role;
}

/** The caller's locked role, or not_found when they are not a member. */
async function requireRole(
  client: PoolClient,
  orgId: string,
  actor: Actor,
  min: MembershipRole,
): Promise<MembershipRole> {
  const role = await lockRole(client, orgId, actor.userId);
  if (!role) deny("not_found");
  if (!roleAtLeast(role, min)) deny("forbidden");
  return role;
}

async function recordEvent(
  client: PoolClient,
  actor: Actor,
  event: {
    orgId: string;
    action: MembershipEventAction;
    targetId?: string | null;
    fromRole?: string | null;
    toRole?: string | null;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO membership_events
            (org_id, actor_id, action, target_id, from_role, to_role, client_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      event.orgId,
      actor.userId,
      event.action,
      event.targetId ?? null,
      event.fromRole ?? null,
      event.toRole ?? null,
      actor.clientId,
    ],
  );
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/* ------------------------------ organisations ----------------------------- */

interface OrgRow {
  id: string;
  name: string;
  role: MembershipRole;
  created_at: Date;
}

function toOrg(row: OrgRow): Org {
  return { id: row.id, name: row.name, role: row.role, createdAt: iso(row.created_at) };
}

export async function listMyOrgs(actor: Actor): Promise<Org[]> {
  const rows = await query<OrgRow>(
    `SELECT o.id, o.name, m.role, o.created_at
       FROM memberships m
       JOIN organizations o ON o.id = m.org_id AND o.deleted_at IS NULL
      WHERE m.user_id = $1
      ORDER BY o.created_at`,
    [actor.userId],
  );
  return rows.map(toOrg);
}

export async function getOrg(actor: Actor, orgId: string): Promise<Org> {
  const rows = await query<OrgRow>(
    `SELECT o.id, o.name, m.role, o.created_at
       FROM memberships m
       JOIN organizations o ON o.id = m.org_id AND o.deleted_at IS NULL
      WHERE m.org_id = $1 AND m.user_id = $2`,
    [orgId, actor.userId],
  );
  const row = rows[0];
  if (!row) deny("not_found");
  return toOrg(row);
}

export async function createOrg(actor: Actor, name: string): Promise<Org> {
  return transaction(async (client) => {
    const { rows } = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO organizations (name, created_by) VALUES ($1, $2)
       RETURNING id, created_at`,
      [name, actor.userId],
    );
    const org = rows[0];
    if (!org) throw new Error("organisation insert returned no row");

    await client.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, 'owner')`, [
      actor.userId,
      org.id,
    ]);
    await recordEvent(client, actor, {
      orgId: org.id,
      action: "org.create",
      targetId: actor.userId,
      toRole: "owner",
    });
    return { id: org.id, name, role: "owner" as const, createdAt: iso(org.created_at) };
  });
}

export async function renameOrg(actor: Actor, orgId: string, name: string): Promise<Org> {
  return transaction(async (client) => {
    const role = await requireRole(client, orgId, actor, "admin");
    const { rows } = await client.query<{ created_at: Date }>(
      `UPDATE organizations SET name = $2 WHERE id = $1 RETURNING created_at`,
      [orgId, name],
    );
    await recordEvent(client, actor, { orgId, action: "org.rename" });
    return { id: orgId, name, role, createdAt: iso(rows[0]?.created_at ?? new Date()) };
  });
}

export async function deleteOrg(actor: Actor, orgId: string): Promise<void> {
  await transaction(async (client) => {
    await requireRole(client, orgId, actor, "owner");
    await client.query(`UPDATE organizations SET deleted_at = now() WHERE id = $1`, [orgId]);
    await client.query(`DELETE FROM memberships WHERE org_id = $1`, [orgId]);
    await client.query(`DELETE FROM org_invitations WHERE org_id = $1`, [orgId]);
    await recordEvent(client, actor, { orgId, action: "org.delete" });
  });
}

/** The caller's current role, read from the database rather than the token. */
export async function getMyRole(actor: Actor, orgId: string): Promise<MembershipRole> {
  return (await getOrg(actor, orgId)).role;
}

/* ---------------------------------- members ------------------------------- */

export async function listMembers(actor: Actor, orgId: string): Promise<Member[]> {
  const callerRole = await getMyRole(actor, orgId);

  const rows = await query<{ user_id: string; role: MembershipRole; created_at: Date }>(
    `SELECT user_id, role, created_at
       FROM memberships
      WHERE org_id = $1
      ORDER BY created_at`,
    [orgId],
  );

  const showEmail = callerRole !== "viewer";
  return Promise.all(
    rows.map(async (row) => {
      const user = await credentials.getUser(row.user_id);
      const member: Member = {
        userId: row.user_id,
        name: user?.name ?? "Unknown user",
        role: row.role,
        joinedAt: iso(row.created_at),
      };
      if (showEmail && user?.email) member.email = user.email;
      return member;
    }),
  );
}

export async function updateMemberRole(
  actor: Actor,
  orgId: string,
  targetId: string,
  role: AssignableRole,
): Promise<void> {
  await transaction(async (client) => {
    const actorRole = await requireRole(client, orgId, actor, "admin");
    const targetRole = await lockRole(client, orgId, targetId);
    if (!targetRole) deny("not_found");
    enforce(decideRoleChange(actorRole, targetRole, role, targetId === actor.userId));
    if (targetRole === role) return;

    await client.query(`UPDATE memberships SET role = $3 WHERE org_id = $1 AND user_id = $2`, [
      orgId,
      targetId,
      role,
    ]);
    await recordEvent(client, actor, {
      orgId,
      action: "member.role_change",
      targetId,
      fromRole: targetRole,
      toRole: role,
    });
  });
}

export async function removeMember(actor: Actor, orgId: string, targetId: string): Promise<void> {
  await transaction(async (client) => {
    const isSelf = targetId === actor.userId;
    const actorRole = await requireRole(client, orgId, actor, isSelf ? "viewer" : "admin");
    const targetRole = isSelf ? actorRole : await lockRole(client, orgId, targetId);
    if (!targetRole) deny("not_found");
    enforce(decideRemoval(actorRole, targetRole, isSelf));

    await client.query(`DELETE FROM memberships WHERE org_id = $1 AND user_id = $2`, [
      orgId,
      targetId,
    ]);
    await recordEvent(client, actor, {
      orgId,
      action: isSelf ? "member.leave" : "member.remove",
      targetId,
      fromRole: targetRole,
    });
  });
}

export async function transferOwnership(
  actor: Actor,
  orgId: string,
  targetId: string,
): Promise<void> {
  await transaction(async (client) => {
    await requireRole(client, orgId, actor, "owner");
    if (targetId === actor.userId) deny("validation_error");
    const targetRole = await lockRole(client, orgId, targetId);
    if (!targetRole) deny("not_found");

    // Demote first: the one-owner unique index is checked per statement.
    await client.query(`UPDATE memberships SET role = 'admin' WHERE org_id = $1 AND user_id = $2`, [
      orgId,
      actor.userId,
    ]);
    await client.query(`UPDATE memberships SET role = 'owner' WHERE org_id = $1 AND user_id = $2`, [
      orgId,
      targetId,
    ]);
    await recordEvent(client, actor, {
      orgId,
      action: "owner.transfer",
      targetId,
      fromRole: targetRole,
      toRole: "owner",
    });
  });
}

/* -------------------------------- invitations ----------------------------- */

interface InvitationRow {
  id: string;
  role: AssignableRole;
  expires_at: Date;
  created_at: Date;
}

function toInvitation(row: InvitationRow): Invitation {
  return {
    id: row.id,
    role: row.role,
    expiresAt: iso(row.expires_at),
    createdAt: iso(row.created_at),
  };
}

/**
 * Invite by email. Never reveals whether the address has an account: the
 * invitation is always stored, and is turned into a membership the next time a
 * token is issued for a verified account with that email (claimInvitations).
 */
export async function inviteMember(
  actor: Actor,
  orgId: string,
  email: string,
  role: AssignableRole,
): Promise<Invitation> {
  return transaction(async (client) => {
    const actorRole = await requireRole(client, orgId, actor, "admin");
    enforce(decideInvite(actorRole, role));

    const { rows } = await client.query<InvitationRow>(
      `INSERT INTO org_invitations (org_id, email_hash, role, invited_by)
            VALUES ($1, $2, $3, $4)
       ON CONFLICT (org_id, email_hash) DO UPDATE SET
            role = EXCLUDED.role,
            invited_by = EXCLUDED.invited_by,
            expires_at = now() + interval '7 days',
            created_at = now()
       RETURNING id, role, expires_at, created_at`,
      [orgId, invitationEmailHash(email), role, actor.userId],
    );
    const row = rows[0];
    if (!row) throw new Error("invitation upsert returned no row");

    await recordEvent(client, actor, {
      orgId,
      action: "member.invite",
      targetId: row.id,
      toRole: role,
    });
    return toInvitation(row);
  });
}

export async function listInvitations(actor: Actor, orgId: string): Promise<Invitation[]> {
  return transaction(async (client) => {
    await requireRole(client, orgId, actor, "admin");
    const { rows } = await client.query<InvitationRow>(
      `SELECT id, role, expires_at, created_at
         FROM org_invitations
        WHERE org_id = $1 AND expires_at > now()
        ORDER BY created_at DESC`,
      [orgId],
    );
    return rows.map(toInvitation);
  });
}

export async function revokeInvitation(
  actor: Actor,
  orgId: string,
  invitationId: string,
): Promise<void> {
  await transaction(async (client) => {
    const actorRole = await requireRole(client, orgId, actor, "admin");
    const { rows } = await client.query<{ role: AssignableRole }>(
      `SELECT role FROM org_invitations WHERE id = $1 AND org_id = $2 FOR UPDATE`,
      [invitationId, orgId],
    );
    const invitation = rows[0];
    if (!invitation) deny("not_found");
    enforce(decideInvite(actorRole, invitation.role));

    await client.query(`DELETE FROM org_invitations WHERE id = $1`, [invitationId]);
    await recordEvent(client, actor, {
      orgId,
      action: "invite.revoke",
      targetId: invitationId,
      fromRole: invitation.role,
    });
  });
}

/**
 * Turn pending invitations for a verified email into memberships.
 *
 * Called at token issue time, so a new organisation appears in the very next
 * access token. One statement: the delete, insert and audit row commit or fail
 * together. An existing membership is left as it is.
 */
export async function claimInvitations(userId: string, email: string): Promise<void> {
  await query(
    `WITH claimed AS (
         DELETE FROM org_invitations i
          USING organizations o
          WHERE i.email_hash = $2
            AND i.org_id = o.id
            AND o.deleted_at IS NULL
            AND i.expires_at > now()
      RETURNING i.org_id, i.role
     ), joined AS (
         INSERT INTO memberships (user_id, org_id, role)
         SELECT $1, org_id, role FROM claimed
         ON CONFLICT (user_id, org_id) DO NOTHING
      RETURNING org_id, role
     )
     INSERT INTO membership_events (org_id, actor_id, action, target_id, to_role, client_id)
     SELECT org_id, $1, 'member.join', $1, role, 'auth' FROM joined`,
    [userId, invitationEmailHash(email)],
  );
}

export async function sweepExpiredInvitations(): Promise<void> {
  await query(`DELETE FROM org_invitations WHERE expires_at < now()`);
}

/* ---------------------------------- events -------------------------------- */

export async function listEvents(
  actor: Actor,
  orgId: string,
  page: { cursor?: number | undefined; limit: number },
): Promise<{ events: MembershipEvent[]; nextCursor: number | null }> {
  return transaction(async (client) => {
    await requireRole(client, orgId, actor, "admin");
    const { rows } = await client.query<{
      id: string;
      action: MembershipEventAction;
      actor_id: string;
      target_id: string | null;
      from_role: string | null;
      to_role: string | null;
      client_id: string;
      created_at: Date;
    }>(
      `SELECT id, action, actor_id, target_id, from_role, to_role, client_id, created_at
         FROM membership_events
        WHERE org_id = $1 AND ($2::bigint IS NULL OR id < $2)
        ORDER BY id DESC
        LIMIT $3`,
      [orgId, page.cursor ?? null, page.limit + 1],
    );

    const hasMore = rows.length > page.limit;
    const events = rows.slice(0, page.limit).map((row) => ({
      id: Number(row.id),
      action: row.action,
      actorId: row.actor_id,
      targetId: row.target_id,
      fromRole: row.from_role,
      toRole: row.to_role,
      clientId: row.client_id,
      createdAt: iso(row.created_at),
    }));
    const last = events[events.length - 1];
    return { events, nextCursor: hasMore && last ? last.id : null };
  });
}
