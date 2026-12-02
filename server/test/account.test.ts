import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { applyTestEnv } from "./helpers/env.js";

applyTestEnv({ ALLOW_LOCALHOST_CLIENTS: "false" });

const USER = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "ada@tezzeract.com",
  name: "Ada Lovelace",
  emailVerified: true,
};

const ORG_ID = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";

const getUser = vi.fn(async () => USER as typeof USER | undefined);

const ENROLLMENT = {
  userId: "11111111-1111-4111-8111-111111111111",
  factorId: "factor-1",
  accessToken: "sb-access",
  refreshToken: "sb-refresh",
};

const manage = vi.hoisted(() => ({
  verifyPassword: vi.fn(
    async ({ password }: { password: string }) => password === "correct horse battery",
  ),
  updateName: vi.fn(async () => ({ ok: true })),
  setPassword: vi.fn(async () => ({ ok: true })),
  mfaEnabled: vi.fn(async () => false),
  beginMfaEnrollment: vi.fn(),
  completeMfaEnrollment: vi.fn(async ({ code }: { code: string }) => ({ ok: code === "123456" })),
  disableMfa: vi.fn(async () => ({ ok: true })),
}));

vi.mock("../src/services/credentials.js", () => ({
  credentials: {
    ...manage,
    authenticate: vi.fn(async () => ({ kind: "authenticated", user: USER })),
    verifyMfa: vi.fn(),
    beginOAuth: vi.fn(),
    completeOAuth: vi.fn(),
    register: vi.fn(async () => undefined),
    requestPasswordReset: vi.fn(async () => undefined),
    resetPassword: vi.fn(async () => ({ ok: true })),
    resendVerification: vi.fn(async () => undefined),
    getUser: (...args: unknown[]) => getUser(...(args as [])),
  },
}));

const activity = vi.hoisted(() => ({
  trackSession: vi.fn(async (..._args: unknown[]) => true),
  recordEvent: vi.fn(async (..._args: unknown[]) => undefined),
  listEvents: vi.fn(async () => [] as unknown[]),
  listDevices: vi.fn(async () => [] as unknown[]),
  sessionUidForDevice: vi.fn(async (..._args: unknown[]) => undefined as string | undefined),
  forgetDevice: vi.fn(async (..._args: unknown[]) => undefined),
}));

vi.mock("../src/services/activity.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/services/activity.js")>()),
  ...activity,
}));

vi.mock("../src/services/memberships.js", () => ({
  getMemberships: vi.fn(async () => [{ orgId: ORG_ID, role: "admin" }]),
  getStanding: vi.fn(async () => "active"),
  getSnapshot: vi.fn(async () => ({
    memberships: [{ orgId: ORG_ID, role: "admin" }],
    standing: "active",
  })),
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

const { createTestApp, makePkce, authorizeQuery, csrfFromCookies } = await import(
  "./helpers/app.js"
);
const { ActivityResponseSchema, DevicesResponseSchema, MeResponseSchema } = await import(
  "../src/contracts/api.js"
);
const { sessionUidKey } = await import("../src/services/activity.js");
const { safeReturnPath } = await import("../src/http/routes/account.js");

describe("safeReturnPath", () => {
  it.each(["/", "/security", "/devices?x=1"])("keeps %s", (path) => {
    expect(safeReturnPath(path)).toBe(path);
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "security", 42, undefined])(
    "drops %s",
    (value) => {
      expect(safeReturnPath(value)).toBe("/");
    },
  );
});

type Agent = ReturnType<typeof request.agent>;

let app: Awaited<ReturnType<typeof createTestApp>>["app"];

beforeAll(() => {
  app = createTestApp().app;
});

beforeEach(() => {
  manage.updateName.mockClear();
  manage.setPassword.mockClear();
  manage.disableMfa.mockClear();
});

async function signIn(agent: Agent): Promise<void> {
  await agent.get(`/authorize?${authorizeQuery(makePkce().challenge)}`).expect(303);
  const config = await agent.get("/api/client-config?client_id=app").expect(200);
  const csrf = csrfFromCookies(
    (config.headers["set-cookie"] as unknown as string[] | undefined) ?? [],
  );
  const login = await agent
    .post("/api/login")
    .set("x-csrf-token", csrf as string)
    .send({ email: USER.email, password: "correct horse battery" })
    .expect(200);
  // The provider session cookie is only set when the interaction resumes.
  await agent.get(new URL(login.body.redirect_to as string).pathname).expect(303);
}

/** A CSRF token bound to the agent's current session, as the dashboard reads it. */
async function freshCsrf(agent: Agent): Promise<string> {
  const config = await agent.get("/api/client-config?client_id=accounts").expect(200);
  return csrfFromCookies(
    (config.headers["set-cookie"] as unknown as string[] | undefined) ?? [],
  ) as string;
}

async function signedInAgent(): Promise<{ agent: Agent; csrf: string }> {
  const agent = request.agent(app);
  await signIn(agent);
  return { agent, csrf: await freshCsrf(agent) };
}

/** The provider session uid recorded for an agent's most recent sign-in. */
async function lastTrackedUid(): Promise<string> {
  await vi.waitFor(() => {
    expect(activity.trackSession).toHaveBeenCalled();
  });
  return activity.trackSession.mock.calls.at(-1)?.[1] as string;
}

const device = (id: string, uid: string) => ({
  id,
  uidKey: sessionUidKey(uid),
  userAgent: "Mozilla/5.0 (Macintosh) Chrome/131.0",
  ip: "203.0.113.7",
  createdAt: new Date("2026-12-01T10:00:00Z"),
  lastSeenAt: new Date("2026-12-02T10:00:00Z"),
  clientIds: ["app", "accounts"],
});

describe("devices and activity", () => {
  beforeEach(() => {
    activity.trackSession.mockClear();
    activity.recordEvent.mockClear();
    activity.forgetDevice.mockClear();
    activity.listDevices.mockReset().mockResolvedValue([]);
    activity.sessionUidForDevice.mockReset().mockResolvedValue(undefined);
  });

  it("records the browser behind a new session and logs the sign-in", async () => {
    const agent = request.agent(app);
    await agent
      .get(`/authorize?${authorizeQuery(makePkce().challenge)}`)
      .set("User-Agent", "TestBrowser/1.0");
    await signIn(agent);
    await lastTrackedUid();

    const [accountId, , info] = activity.trackSession.mock.calls.at(-1) as [
      string,
      string,
      { userAgent: string },
    ];
    expect(accountId).toBe(USER.userId);
    await vi.waitFor(() => {
      expect(activity.recordEvent).toHaveBeenCalledWith(USER.userId, "sign_in", expect.anything());
    });
    expect(info).toHaveProperty("userAgent");
  });

  it("lists devices, marks this one and names the products", async () => {
    const { agent } = await signedInAgent();
    const uid = await lastTrackedUid();
    activity.listDevices.mockResolvedValue([device("this", uid), device("other", "other-uid")]);

    const response = await agent.get("/api/me/devices").expect(200);
    const body = DevicesResponseSchema.parse(response.body);
    expect(body.devices.map((d) => [d.id, d.current])).toEqual([
      ["this", true],
      ["other", false],
    ]);
    expect(body.devices[0]?.apps).toEqual(["Tezzeract", "Tezzeract Accounts"]);
  });

  it("signs out another device, which then loses its session", async () => {
    const other = request.agent(app);
    await signIn(other);
    const otherUid = await lastTrackedUid();
    await other.get("/api/me").expect(200);

    const { agent, csrf } = await signedInAgent();
    activity.sessionUidForDevice.mockResolvedValue(otherUid);
    await agent.post("/api/me/devices/d-1/revoke").set("x-csrf-token", csrf).expect(204);

    expect(activity.sessionUidForDevice).toHaveBeenCalledWith(USER.userId, "d-1");
    expect(activity.forgetDevice).toHaveBeenCalledWith(otherUid);
    expect(activity.recordEvent).toHaveBeenCalledWith(
      USER.userId,
      "session_revoked",
      expect.anything(),
    );
    await other.get("/api/me").expect(401);
    await agent.get("/api/me").expect(200);
  });

  it("refuses to revoke this device or an unknown one", async () => {
    const { agent, csrf } = await signedInAgent();
    const uid = await lastTrackedUid();

    await agent.post("/api/me/devices/nope/revoke").set("x-csrf-token", csrf).expect(404);
    activity.sessionUidForDevice.mockResolvedValue(uid);
    await agent.post("/api/me/devices/mine/revoke").set("x-csrf-token", csrf).expect(403);
    await agent.get("/api/me").expect(200);
  });

  it("signs out every other device after a password change", async () => {
    const other = request.agent(app);
    await signIn(other);
    const otherUid = await lastTrackedUid();

    const { agent, csrf } = await signedInAgent();
    const uid = await lastTrackedUid();
    activity.listDevices.mockResolvedValue([device("this", uid), device("other", otherUid)]);
    activity.sessionUidForDevice.mockImplementation(async (...args: unknown[]) =>
      args[1] === "other" ? otherUid : uid,
    );

    await agent
      .post("/api/me/password")
      .set("x-csrf-token", csrf)
      .send({ current_password: "correct horse battery", new_password: "a brand new passphrase" })
      .expect(204);

    expect(activity.recordEvent).toHaveBeenCalledWith(
      USER.userId,
      "password_changed",
      expect.anything(),
    );
    expect(activity.forgetDevice).toHaveBeenCalledTimes(1);
    await other.get("/api/me").expect(401);
    await agent.get("/api/me").expect(200);
  });

  it("returns recent activity", async () => {
    activity.listEvents.mockResolvedValueOnce([
      {
        type: "sign_in",
        userAgent: "UA",
        ip: "203.0.113.7",
        createdAt: new Date("2026-12-02T09:00:00Z"),
      },
    ]);
    const { agent } = await signedInAgent();
    const response = await agent.get("/api/me/activity").expect(200);
    expect(ActivityResponseSchema.parse(response.body)).toEqual({
      events: [
        { type: "sign_in", user_agent: "UA", ip: "203.0.113.7", at: "2026-12-02T09:00:00.000Z" },
      ],
    });
  });
});

describe("account changes", () => {
  it("rejects a change without a session", async () => {
    const agent = request.agent(app);
    const csrf = await freshCsrf(agent);
    await agent.post("/api/me/profile").set("x-csrf-token", csrf).send({ name: "X" }).expect(401);
  });

  it("rejects a change without a CSRF token", async () => {
    const { agent } = await signedInAgent();
    const response = await agent.post("/api/me/profile").send({ name: "Ada K." }).expect(403);
    expect(response.body.error.code).toBe("csrf_failed");
    expect(manage.updateName).not.toHaveBeenCalled();
  });

  it("updates the name", async () => {
    const { agent, csrf } = await signedInAgent();
    await agent
      .post("/api/me/profile")
      .set("x-csrf-token", csrf)
      .send({ name: "  Ada King  " })
      .expect(204);
    expect(manage.updateName).toHaveBeenCalledWith({ userId: USER.userId, name: "Ada King" });
  });

  it("refuses a password change with the wrong current password", async () => {
    const { agent, csrf } = await signedInAgent();
    const response = await agent
      .post("/api/me/password")
      .set("x-csrf-token", csrf)
      .send({ current_password: "wrong guess", new_password: "a brand new passphrase" })
      .expect(401);
    expect(response.body.error.code).toBe("invalid_credentials");
    expect(manage.setPassword).not.toHaveBeenCalled();
  });

  it("changes the password after confirming the current one", async () => {
    const { agent, csrf } = await signedInAgent();
    await agent
      .post("/api/me/password")
      .set("x-csrf-token", csrf)
      .send({ current_password: "correct horse battery", new_password: "a brand new passphrase" })
      .expect(204);
    expect(manage.setPassword).toHaveBeenCalledWith({
      userId: USER.userId,
      password: "a brand new passphrase",
    });
  });

  it("enrols an authenticator app across two requests", async () => {
    manage.beginMfaEnrollment.mockResolvedValueOnce({
      ok: true,
      enrollment: ENROLLMENT,
      qrCode: "data:image/svg+xml;utf-8,<svg/>",
      secret: "JBSWY3DPEHPK3PXP",
    });
    const { agent, csrf } = await signedInAgent();

    const enroll = await agent
      .post("/api/me/mfa/enroll")
      .set("x-csrf-token", csrf)
      .send({ password: "correct horse battery" })
      .expect(200);
    expect(enroll.body).toEqual({
      qr_code: "data:image/svg+xml;utf-8,<svg/>",
      secret: "JBSWY3DPEHPK3PXP",
    });
    const cookie = ((enroll.headers["set-cookie"] as unknown as string[]) ?? []).find((c) =>
      c.startsWith("tz_mfa_enroll="),
    );
    expect(cookie).toMatch(/HttpOnly/);
    // The provider session inside must not be readable in the cookie.
    expect(cookie).not.toContain("sb-access");

    await agent
      .post("/api/me/mfa/verify")
      .set("x-csrf-token", csrf)
      .send({ code: "000000" })
      .expect(401);
    await agent
      .post("/api/me/mfa/verify")
      .set("x-csrf-token", csrf)
      .send({ code: "123 456" })
      .expect(204);
    expect(manage.completeMfaEnrollment).toHaveBeenLastCalledWith({
      enrollment: ENROLLMENT,
      code: "123456",
    });
  });

  it("refuses to verify without a setup in progress", async () => {
    const { agent, csrf } = await signedInAgent();
    const response = await agent
      .post("/api/me/mfa/verify")
      .set("x-csrf-token", csrf)
      .send({ code: "123456" })
      .expect(400);
    expect(response.body.error.code).toBe("no_interaction");
  });

  it("refuses to start a second setup when two-step is already on", async () => {
    manage.mfaEnabled.mockResolvedValueOnce(true);
    const { agent, csrf } = await signedInAgent();
    await agent
      .post("/api/me/mfa/enroll")
      .set("x-csrf-token", csrf)
      .send({ password: "correct horse battery" })
      .expect(403);
  });

  it("turns two-step off only with the right password", async () => {
    const { agent, csrf } = await signedInAgent();
    await agent
      .post("/api/me/mfa/disable")
      .set("x-csrf-token", csrf)
      .send({ password: "wrong guess" })
      .expect(401);
    expect(manage.disableMfa).not.toHaveBeenCalled();
    await agent
      .post("/api/me/mfa/disable")
      .set("x-csrf-token", csrf)
      .send({ password: "correct horse battery" })
      .expect(204);
    expect(manage.disableMfa).toHaveBeenCalledWith(USER.userId);
  });
});

describe("GET /api/me", () => {
  it("is 401 without a session", async () => {
    const response = await request(app).get("/api/me").expect(401);
    expect(response.body.error.code).toBe("unauthenticated");
  });

  it("returns the signed-in account", async () => {
    const agent = request.agent(app);
    await signIn(agent);

    const response = await agent.get("/api/me").expect(200);
    expect(MeResponseSchema.parse(response.body)).toEqual({
      user: { id: USER.userId, email: USER.email, name: USER.name, email_verified: true },
      security: { mfa_enabled: false },
      standing: "active",
      memberships: [{ org_id: ORG_ID, role: "admin" }],
    });
    expect(response.headers["cache-control"]).toMatch(/no-store/);
  });

  it("is reachable after the dashboard's own sign-in", async () => {
    const agent = request.agent(app);

    const start = await agent.get("/api/account/signin?return_to=/security").expect(303);
    const authorize = start.headers["location"] as string;
    expect(authorize).toMatch(/^\/authorize\?/);
    expect(new URLSearchParams(authorize.split("?")[1]).get("client_id")).toBe("accounts");

    const toLogin = await agent.get(authorize).expect(303);
    expect(toLogin.headers["location"]).toMatch(/^\/login\?/);

    const config = await agent.get("/api/client-config?client_id=accounts").expect(200);
    expect(config.body.name).toBe("Tezzeract Accounts");
    const csrf = csrfFromCookies(
      (config.headers["set-cookie"] as unknown as string[] | undefined) ?? [],
    );
    const login = await agent
      .post("/api/login")
      .set("x-csrf-token", csrf as string)
      .send({ email: USER.email, password: "correct horse battery" })
      .expect(200);

    const resume = await agent.get(new URL(login.body.redirect_to as string).pathname).expect(303);
    const callback = new URL(resume.headers["location"] as string);
    expect(`${callback.origin}${callback.pathname}`).toBe(
      "https://accounts.tezzeract.com/account/callback",
    );
    const state = JSON.parse(
      Buffer.from(callback.searchParams.get("state") as string, "base64url").toString(),
    ) as { return_to: string };
    expect(state.return_to).toBe("/security");

    await agent.get("/api/me").expect(200);
  });

  it("is 401 when the session's user no longer exists", async () => {
    const agent = request.agent(app);
    await signIn(agent);

    getUser.mockResolvedValueOnce(undefined);
    await agent.get("/api/me").expect(401);
  });
});
