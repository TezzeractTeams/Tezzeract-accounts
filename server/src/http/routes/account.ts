import { createHash, randomBytes } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import type Provider from "oidc-provider";
import { ACCOUNTS_CLIENT_ID } from "../../config/clients.seed.js";
import { cookieSecure, env } from "../../config/env.js";
import {
  ChangePasswordRequestSchema,
  ConfirmPasswordRequestSchema,
  MfaVerifyRequestSchema,
  UpdateProfileRequestSchema,
} from "../../contracts/api.js";
import { getAccount } from "../../services/account.js";
import {
  forgetDevice,
  listDevices,
  listEvents,
  recordEvent,
  sessionUidForDevice,
  sessionUidKey,
  type EventType,
} from "../../services/activity.js";
import { accountsCallbackUri, findClient } from "../../services/clients.js";
import { clientInfoFrom } from "../../oidc/deviceTracking.js";
import { logger } from "../../util/logger.js";
import {
  credentials,
  type CredentialUser,
  type MfaEnrollment,
} from "../../services/credentials.js";
import { lockoutRemaining, recordFailure, recordSuccess } from "../../services/ratelimit.js";
import {
  readCurrentSession,
  readSessionAccountId,
  revokeSession,
} from "../../services/sessions.js";
import { seal, unseal } from "../../util/crypto.js";
import { AppError, asyncRoute, fail } from "../errors.js";
import { csrfProtection } from "../middleware/csrf.js";
import { limit } from "../middleware/ratelimit.js";

const MFA_ENROLL_COOKIE = "tz_mfa_enroll";
const MFA_ENROLL_PATH = "/api/me/mfa";
const MFA_ENROLL_TTL_SECONDS = 600;

/** Write to the activity log without letting a logging failure undo the change. */
async function note(accountId: string, type: EventType, req: Request): Promise<void> {
  await recordEvent(accountId, type, clientInfoFrom(req)).catch((error: unknown) => {
    logger.warn({ err: error, type }, "failed to record account event");
  });
}

/** Sign out every session of this account except the one making the request. */
async function revokeOtherSessions(
  provider: Provider,
  accountId: string,
  currentUid: string,
): Promise<number> {
  const currentKey = sessionUidKey(currentUid);
  let revoked = 0;
  for (const device of await listDevices(accountId)) {
    if (device.uidKey === currentKey) continue;
    const uid = await sessionUidForDevice(accountId, device.id);
    if (!uid) continue;
    await revokeSession(provider, uid);
    await forgetDevice(uid);
    revoked += 1;
  }
  return revoked;
}

/** The signed-in user, or 401. */
async function requireUser(
  provider: Provider,
  req: Request,
  res: Response,
): Promise<CredentialUser> {
  const accountId = await readSessionAccountId(provider, req, res);
  if (!accountId) fail("unauthenticated");
  const user = await credentials.getUser(accountId);
  if (!user) fail("unauthenticated");
  return user;
}

/**
 * Re-check the password before a sensitive change. Failures share the login
 * lockout, so the dashboard is not a second place to guess a password.
 */
async function confirmPassword(user: CredentialUser, password: string): Promise<void> {
  const locked = await lockoutRemaining("login", user.email);
  if (locked > 0) throw new AppError("account_locked", { retryAfterSeconds: locked });

  const ok = await credentials.verifyPassword({
    userId: user.userId,
    email: user.email,
    password,
  });
  if (!ok) {
    await recordFailure("login", user.email);
    fail("invalid_credentials");
  }
  await recordSuccess("login", user.email);
}

/**
 * Transport for the account dashboard. Cookie-authenticated through the
 * provider session, so any state-changing route added here needs
 * csrfProtection.
 */

/** A same-origin path, or "/". Anything that could leave the origin is dropped. */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 512) return "/";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}

export function accountRoutes(provider: Provider): Router {
  const router = Router();

  const accountKey = (req: Request): string | undefined =>
    (req as Request & { accountId?: string }).accountId;

  /** Resolve the session before the per-account limiter reads it. */
  const withAccount = (req: Request, res: Response, next: NextFunction): void => {
    readSessionAccountId(provider, req, res)
      .then((accountId) => {
        if (!accountId) fail("unauthenticated");
        (req as Request & { accountId?: string }).accountId = accountId;
        next();
      })
      .catch(next);
  };

  const guarded = [csrfProtection, withAccount, limit("account:user", accountKey)];

  router.get(
    "/me",
    asyncRoute(async (req, res) => {
      const accountId = await readSessionAccountId(provider, req, res);
      if (!accountId) fail("unauthenticated");

      const account = await getAccount(accountId);
      if (!account) fail("unauthenticated");

      res.status(200).json(account);
    }),
  );

  router.post(
    "/me/profile",
    ...guarded,
    asyncRoute(async (req, res) => {
      const { name } = UpdateProfileRequestSchema.parse(req.body);
      const user = await requireUser(provider, req, res);
      const result = await credentials.updateName({ userId: user.userId, name });
      if (!result.ok) fail("internal_error");
      await note(user.userId, "name_changed", req);
      res.status(204).end();
    }),
  );

  router.post(
    "/me/password",
    ...guarded,
    asyncRoute(async (req, res) => {
      const body = ChangePasswordRequestSchema.parse(req.body);
      const user = await requireUser(provider, req, res);
      await confirmPassword(user, body.current_password);
      const result = await credentials.setPassword({
        userId: user.userId,
        password: body.new_password,
      });
      if (!result.ok) fail("internal_error");
      await note(user.userId, "password_changed", req);

      // A changed password must not leave a session opened with the old one.
      const current = await readCurrentSession(provider, req, res);
      if (current) await revokeOtherSessions(provider, user.userId, current.uid);
      res.status(204).end();
    }),
  );

  router.post(
    "/me/mfa/enroll",
    ...guarded,
    asyncRoute(async (req, res) => {
      const { password } = ConfirmPasswordRequestSchema.parse(req.body);
      const user = await requireUser(provider, req, res);
      if (await credentials.mfaEnabled(user.userId)) fail("forbidden");
      await confirmPassword(user, password);

      const result = await credentials.beginMfaEnrollment({
        userId: user.userId,
        email: user.email,
        password,
      });
      if (!result.ok) fail("internal_error");

      res.cookie(
        MFA_ENROLL_COOKIE,
        seal(result.enrollment, env().COOKIE_SECRET, MFA_ENROLL_COOKIE, MFA_ENROLL_TTL_SECONDS),
        {
          httpOnly: true,
          secure: cookieSecure(),
          sameSite: "strict",
          path: MFA_ENROLL_PATH,
          maxAge: MFA_ENROLL_TTL_SECONDS * 1000,
        },
      );
      res.status(200).json({ qr_code: result.qrCode, secret: result.secret });
    }),
  );

  router.post(
    "/me/mfa/verify",
    ...guarded,
    asyncRoute(async (req, res) => {
      const { code } = MfaVerifyRequestSchema.parse(req.body);
      const user = await requireUser(provider, req, res);

      const raw: unknown = (req as { cookies?: Record<string, unknown> }).cookies?.[
        MFA_ENROLL_COOKIE
      ];
      const enrollment =
        typeof raw === "string"
          ? unseal<MfaEnrollment>(raw, env().COOKIE_SECRET, MFA_ENROLL_COOKIE)
          : undefined;
      // Bound to the account that started it, so a cookie cannot cross sessions.
      if (!enrollment || enrollment.userId !== user.userId) fail("no_interaction");

      const locked = await lockoutRemaining("mfa", user.userId);
      if (locked > 0) throw new AppError("account_locked", { retryAfterSeconds: locked });

      const result = await credentials.completeMfaEnrollment({ enrollment, code });
      if (!result.ok) {
        await recordFailure("mfa", user.userId);
        fail("invalid_credentials");
      }
      await recordSuccess("mfa", user.userId);
      await note(user.userId, "mfa_enabled", req);

      res.clearCookie(MFA_ENROLL_COOKIE, { path: MFA_ENROLL_PATH });
      res.status(204).end();
    }),
  );

  router.post(
    "/me/mfa/disable",
    ...guarded,
    asyncRoute(async (req, res) => {
      const { password } = ConfirmPasswordRequestSchema.parse(req.body);
      const user = await requireUser(provider, req, res);
      await confirmPassword(user, password);
      const result = await credentials.disableMfa(user.userId);
      if (!result.ok) fail("internal_error");
      await note(user.userId, "mfa_disabled", req);
      res.status(204).end();
    }),
  );

  /* ----------------------------- devices + activity ----------------------------- */

  router.get(
    "/me/devices",
    asyncRoute(async (req, res) => {
      const current = await readCurrentSession(provider, req, res);
      if (!current) fail("unauthenticated");
      const currentKey = sessionUidKey(current.uid);

      const devices = await listDevices(current.accountId);
      res.status(200).json({
        devices: devices.map((device) => ({
          id: device.id,
          user_agent: device.userAgent,
          ip: device.ip,
          signed_in_at: device.createdAt.toISOString(),
          last_active_at: device.lastSeenAt.toISOString(),
          current: device.uidKey === currentKey,
          apps: device.clientIds.map((clientId) => findClient(clientId)?.name ?? clientId),
        })),
      });
    }),
  );

  router.post(
    "/me/devices/revoke-others",
    ...guarded,
    asyncRoute(async (req, res) => {
      const current = await readCurrentSession(provider, req, res);
      if (!current) fail("unauthenticated");
      const revoked = await revokeOtherSessions(provider, current.accountId, current.uid);
      if (revoked > 0) await note(current.accountId, "session_revoked", req);
      res.status(204).end();
    }),
  );

  router.post(
    "/me/devices/:id/revoke",
    ...guarded,
    asyncRoute(async (req, res) => {
      const current = await readCurrentSession(provider, req, res);
      if (!current) fail("unauthenticated");

      const deviceId = req.params["id"];
      const uid =
        typeof deviceId === "string"
          ? await sessionUidForDevice(current.accountId, deviceId)
          : undefined;
      // Another account's device and a device that does not exist look the same.
      if (!uid) fail("not_found");
      // This device signs out through /logout, which also clears its cookies.
      if (uid === current.uid) fail("forbidden");

      await revokeSession(provider, uid);
      await forgetDevice(uid);
      await note(current.accountId, "session_revoked", req);
      res.status(204).end();
    }),
  );

  router.get(
    "/me/activity",
    asyncRoute(async (req, res) => {
      const accountId = await readSessionAccountId(provider, req, res);
      if (!accountId) fail("unauthenticated");
      const events = await listEvents(accountId);
      res.status(200).json({
        events: events.map((event) => ({
          type: event.type,
          user_agent: event.userAgent,
          ip: event.ip,
          at: event.createdAt.toISOString(),
        })),
      });
    }),
  );

  /**
   * Start a sign-in for the dashboard itself.
   *
   * The login screens only complete an authorization request, so the dashboard
   * opens one like any other client. Only the provider session it creates is
   * used: the code is never exchanged, and the PKCE verifier is discarded so
   * nobody else can exchange it either.
   */
  router.get("/account/signin", (req, res) => {
    const state = Buffer.from(
      JSON.stringify({
        return_to: safeReturnPath(req.query["return_to"]),
        nonce: randomBytes(16).toString("base64url"),
      }),
    ).toString("base64url");

    const params = new URLSearchParams({
      client_id: ACCOUNTS_CLIENT_ID,
      response_type: "code",
      redirect_uri: accountsCallbackUri(),
      scope: "openid",
      state,
      code_challenge: createHash("sha256").update(randomBytes(32)).digest("base64url"),
      code_challenge_method: "S256",
    });

    res.redirect(303, `/authorize?${params.toString()}`);
  });

  return router;
}
