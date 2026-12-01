import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTestEnv } from "./helpers/env.js";
import type * as Orgs from "../src/services/orgs.js";
import type * as Pool from "../src/db/pool.js";

/**
 * services/orgs.ts against a real Postgres: the row locks, the one-owner
 * index and the invitation claim statement.
 *
 * Skipped unless DATABASE_URL_TEST points at a disposable database:
 *
 *   DATABASE_URL_TEST=postgres://localhost:5432/tezzeract_auth_test \
 *     pnpm --filter server test
 */
const DATABASE_URL = process.env["DATABASE_URL_TEST"];
const describeWithDb = DATABASE_URL ? describe : describe.skip;

vi.mock("../src/services/credentials.js", () => ({
  credentials: {
    getUser: vi.fn(async (userId: string) => ({
      userId,
      email: `${userId}@tezzeract.com`,
      name: userId,
      emailVerified: true,
    })),
  },
}));

describeWithDb("organisations against Postgres", () => {
  let orgs: typeof Orgs;
  let pool: typeof Pool;

  const actor = (userId: string) => ({ userId, clientId: "drive" });
  const OWNER = actor("owner-user");
  const ADMIN = actor("admin-user");
  const MEMBER = actor("member-user");
  const STRANGER = actor("stranger-user");

  async function join(orgId: string, userId: string, role: string): Promise<void> {
    await pool.query(`INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3)`, [
      userId,
      orgId,
      role,
    ]);
  }

  async function newOrg(): Promise<string> {
    const org = await orgs.createOrg(OWNER, "Acme");
    await join(org.id, ADMIN.userId, "admin");
    await join(org.id, MEMBER.userId, "member");
    return org.id;
  }

  beforeAll(async () => {
    applyTestEnv({ DATABASE_URL: DATABASE_URL as string });
    pool = await import("../src/db/pool.js");
    orgs = await import("../src/services/orgs.js");
    const { migrate } = await import("../src/db/migrate.js");
    await migrate();
  });

  beforeEach(async () => {
    await pool.query(
      "TRUNCATE membership_events, org_invitations, memberships, organizations CASCADE",
    );
  });

  afterAll(async () => {
    await pool.closePool();
  });

  it("makes the creator the owner and records the event", async () => {
    const org = await orgs.createOrg(OWNER, "Acme");
    expect(org.role).toBe("owner");
    expect(await orgs.getMyRole(OWNER, org.id)).toBe("owner");
    const { events } = await orgs.listEvents(OWNER, org.id, { limit: 10 });
    expect(events.map((e) => e.action)).toEqual(["org.create"]);
  });

  it("answers not_found to a non-member, exactly as for a missing org", async () => {
    const orgId = await newOrg();
    await expect(orgs.getMyRole(STRANGER, orgId)).rejects.toMatchObject({ code: "not_found" });
    await expect(
      orgs.getMyRole(OWNER, "00000000-0000-4000-8000-000000000000"),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("hides emails from viewers", async () => {
    const orgId = await newOrg();
    await join(orgId, "viewer-user", "viewer");
    const asViewer = await orgs.listMembers(actor("viewer-user"), orgId);
    expect(asViewer.every((m) => m.email === undefined)).toBe(true);
    const asMember = await orgs.listMembers(MEMBER, orgId);
    expect(asMember.every((m) => typeof m.email === "string")).toBe(true);
  });

  it("stops an admin promoting to admin, and lets the owner", async () => {
    const orgId = await newOrg();
    await expect(orgs.updateMemberRole(ADMIN, orgId, MEMBER.userId, "admin")).rejects.toMatchObject(
      { code: "forbidden" },
    );
    await orgs.updateMemberRole(OWNER, orgId, MEMBER.userId, "admin");
    expect(await orgs.getMyRole(MEMBER, orgId)).toBe("admin");
  });

  it("never lets the owner leave or be removed", async () => {
    const orgId = await newOrg();
    await expect(orgs.removeMember(OWNER, orgId, OWNER.userId)).rejects.toMatchObject({
      code: "last_owner",
    });
    await expect(orgs.removeMember(ADMIN, orgId, OWNER.userId)).rejects.toMatchObject({
      code: "last_owner",
    });
  });

  it("transfers ownership atomically, even when raced", async () => {
    const orgId = await newOrg();
    const results = await Promise.allSettled([
      orgs.transferOwnership(OWNER, orgId, ADMIN.userId),
      orgs.transferOwnership(OWNER, orgId, MEMBER.userId),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);

    const owners = await pool.query<{ user_id: string }>(
      `SELECT user_id FROM memberships WHERE org_id = $1 AND role = 'owner'`,
      [orgId],
    );
    expect(owners).toHaveLength(1);
    expect(await orgs.getMyRole(OWNER, orgId)).toBe("admin");
  });

  it("claims an invitation for the matching email, once", async () => {
    const orgId = await newOrg();
    await orgs.inviteMember(ADMIN, orgId, "Grace@Tezzeract.com", "viewer");
    expect(await orgs.listInvitations(ADMIN, orgId)).toHaveLength(1);

    await orgs.claimInvitations("grace-user", "grace@tezzeract.com");
    expect(await orgs.getMyRole(actor("grace-user"), orgId)).toBe("viewer");
    expect(await orgs.listInvitations(ADMIN, orgId)).toHaveLength(0);

    await orgs.claimInvitations("grace-user", "grace@tezzeract.com");
    const { events } = await orgs.listEvents(OWNER, orgId, { limit: 10 });
    expect(events.filter((e) => e.action === "member.join")).toHaveLength(1);
  });

  it("does not claim an expired invitation or change an existing role", async () => {
    const orgId = await newOrg();
    await orgs.inviteMember(OWNER, orgId, "late@tezzeract.com", "member");
    await pool.query(`UPDATE org_invitations SET expires_at = now() - interval '1 minute'`);
    await orgs.claimInvitations("late-user", "late@tezzeract.com");
    await expect(orgs.getMyRole(actor("late-user"), orgId)).rejects.toMatchObject({
      code: "not_found",
    });

    await orgs.inviteMember(OWNER, orgId, "member@tezzeract.com", "viewer");
    await orgs.claimInvitations(MEMBER.userId, "member@tezzeract.com");
    expect(await orgs.getMyRole(MEMBER, orgId)).toBe("member");
  });

  it("removes every membership when an organisation is deleted", async () => {
    const orgId = await newOrg();
    await expect(orgs.deleteOrg(ADMIN, orgId)).rejects.toMatchObject({ code: "forbidden" });
    await orgs.deleteOrg(OWNER, orgId);
    expect(await orgs.listMyOrgs(MEMBER)).toEqual([]);
  });
});
