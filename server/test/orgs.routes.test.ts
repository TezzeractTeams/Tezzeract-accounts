import { beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { SignJWT, importJWK } from "jose";
import { TEST_SIGNING_KEY, applyTestEnv } from "./helpers/env.js";

/**
 * The /api/v1/orgs transport: Bearer authentication and error mapping. The
 * service is stubbed; its rules are covered in orgs.rules.test.ts and its SQL
 * in orgs.integration.test.ts.
 */

applyTestEnv({ ALLOW_LOCALHOST_CLIENTS: "false" });

const ISSUER = "https://accounts.tezzeract.com";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ID = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";

const standing = vi.hoisted(() => ({ value: "active" }));

vi.mock("../src/services/memberships.js", () => ({
  getMemberships: vi.fn(async () => []),
  getStanding: vi.fn(async () => standing.value),
  getSnapshot: vi.fn(async () => ({ memberships: [], standing: standing.value })),
}));

vi.mock("../src/services/ratelimit.js", () => ({
  consume: vi.fn(async () => ({ allowed: true, remaining: 99, retryAfterSeconds: 0 })),
  lockoutRemaining: vi.fn(async () => 0),
  recordFailure: vi.fn(async () => 0),
  recordSuccess: vi.fn(async () => undefined),
  sweepExpired: vi.fn(async () => undefined),
  POLICIES: {},
  LOCKOUT_POLICIES: {},
}));

vi.mock("../src/db/pool.js", () => ({
  query: vi.fn(async () => []),
  getPool: vi.fn(),
  transaction: vi.fn(),
  closePool: vi.fn(async () => undefined),
}));

vi.mock("../src/services/orgs.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/orgs.js")>();
  return {
    ...actual,
    listMyOrgs: vi.fn(async () => []),
    getMyRole: vi.fn(async () => "admin"),
    updateMemberRole: vi.fn(async () => undefined),
    inviteMember: vi.fn(async () => ({
      id: "9b2f1c4e-0000-4000-8000-000000000001",
      role: "member",
      expiresAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    })),
  };
});

const orgs = await import("../src/services/orgs.js");
const { createTestApp } = await import("./helpers/app.js");
const { app } = createTestApp();

async function token(
  overrides: { typ?: string; iss?: string; aud?: string; sub?: string; exp?: number } = {},
): Promise<string> {
  const key = await importJWK(TEST_SIGNING_KEY, "ES256");
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ client_id: overrides.aud ?? "drive" })
    .setProtectedHeader({ alg: "ES256", kid: TEST_SIGNING_KEY.kid, typ: overrides.typ ?? "at+jwt" })
    .setIssuer(overrides.iss ?? ISSUER)
    .setAudience(overrides.aud ?? "drive")
    .setSubject(overrides.sub ?? USER_ID)
    .setIssuedAt(now)
    .setExpirationTime(overrides.exp ?? now + 600)
    .sign(key);
}

beforeEach(() => {
  standing.value = "active";
  vi.clearAllMocks();
});

describe("Bearer authentication", () => {
  it("rejects a request with no token", async () => {
    const res = await request(app).get("/api/v1/orgs");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("unauthenticated");
  });

  it("rejects an id_token presented as an access token", async () => {
    const res = await request(app)
      .get("/api/v1/orgs")
      .set("Authorization", `Bearer ${await token({ typ: "JWT" })}`);
    expect(res.status).toBe(401);
  });

  it("rejects a token from another issuer", async () => {
    const res = await request(app)
      .get("/api/v1/orgs")
      .set("Authorization", `Bearer ${await token({ iss: "https://evil.example" })}`);
    expect(res.status).toBe(401);
  });

  it("rejects a token for an unregistered client", async () => {
    const res = await request(app)
      .get("/api/v1/orgs")
      .set("Authorization", `Bearer ${await token({ aud: "boom" })}`);
    expect(res.status).toBe(401);
  });

  it("rejects an expired token", async () => {
    const res = await request(app)
      .get("/api/v1/orgs")
      .set("Authorization", `Bearer ${await token({ exp: Math.floor(Date.now() / 1000) - 60 })}`);
    expect(res.status).toBe(401);
  });

  it("re-checks standing from the database, failing a suspended account", async () => {
    standing.value = "suspended";
    const res = await request(app)
      .get("/api/v1/orgs")
      .set("Authorization", `Bearer ${await token()}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("forbidden");
  });

  it("passes the user and the calling product to the service", async () => {
    const res = await request(app)
      .get("/api/v1/orgs")
      .set("Authorization", `Bearer ${await token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ orgs: [] });
    expect(orgs.listMyOrgs).toHaveBeenCalledWith({ userId: USER_ID, clientId: "drive" });
  });
});

describe("routes", () => {
  it("returns the caller's role from /me", async () => {
    const res = await request(app)
      .get(`/api/v1/orgs/${ORG_ID}/me`)
      .set("Authorization", `Bearer ${await token()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ role: "admin" });
  });

  it("rejects a malformed organisation id before reaching the service", async () => {
    const res = await request(app)
      .get("/api/v1/orgs/not-a-uuid/me")
      .set("Authorization", `Bearer ${await token()}`);
    expect(res.status).toBe(400);
    expect(orgs.getMyRole).not.toHaveBeenCalled();
  });

  it("refuses granting owner directly", async () => {
    const res = await request(app)
      .patch(`/api/v1/orgs/${ORG_ID}/members/${USER_ID}`)
      .set("Authorization", `Bearer ${await token()}`)
      .send({ role: "owner" });
    expect(res.status).toBe(400);
    expect(orgs.updateMemberRole).not.toHaveBeenCalled();
  });

  it("rejects unknown fields", async () => {
    const res = await request(app)
      .post(`/api/v1/orgs/${ORG_ID}/members`)
      .set("Authorization", `Bearer ${await token()}`)
      .send({ email: "grace@tezzeract.com", role: "member", orgId: ORG_ID });
    expect(res.status).toBe(400);
  });

  it("accepts an invitation without revealing whether the account exists", async () => {
    const res = await request(app)
      .post(`/api/v1/orgs/${ORG_ID}/members`)
      .set("Authorization", `Bearer ${await token()}`)
      .send({ email: "Grace@Tezzeract.com", role: "member" });
    expect(res.status).toBe(202);
    expect(Object.keys(res.body.invitation).sort()).toEqual([
      "createdAt",
      "expiresAt",
      "id",
      "role",
    ]);
    expect(orgs.inviteMember).toHaveBeenCalledWith(
      { userId: USER_ID, clientId: "drive" },
      ORG_ID,
      "grace@tezzeract.com",
      "member",
    );
  });

  it.each([
    ["not_found", 404],
    ["forbidden", 403],
    ["last_owner", 409],
  ] as const)("maps a %s refusal to %i", async (code, status) => {
    vi.mocked(orgs.getMyRole).mockRejectedValueOnce(new orgs.OrgError(code));
    const res = await request(app)
      .get(`/api/v1/orgs/${ORG_ID}/me`)
      .set("Authorization", `Bearer ${await token()}`);
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
  });
});
