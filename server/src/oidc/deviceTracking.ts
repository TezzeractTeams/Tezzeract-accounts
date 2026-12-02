import type Provider from "oidc-provider";
import { recordEvent, trackSession, type ClientInfo } from "../services/activity.js";
import { logger } from "../util/logger.js";

/**
 * Record the browser behind each session for the account dashboard.
 *
 * `authorization.success` fires whenever a session completes an authorization
 * for any client, which is every sign-in and every SSO hop between products.
 * The first time a session is seen is its sign-in. Failures are logged and
 * swallowed: device history is a convenience and must never block a login.
 */

type CtxLike = {
  req?: {
    ip?: string | undefined;
    headers?: Record<string, string | string[] | undefined> | undefined;
  };
  oidc?: { session?: { accountId?: string; uid?: string } };
};

export function clientInfoFrom(req: CtxLike["req"]): ClientInfo {
  const agent = req?.headers?.["user-agent"];
  return {
    userAgent: typeof agent === "string" ? agent : undefined,
    ip: req?.ip,
  };
}

export function installDeviceTracking(provider: Provider): void {
  const onEvent = provider.on.bind(provider) as unknown as (
    event: string,
    listener: (ctx: CtxLike) => void,
  ) => void;

  onEvent("authorization.success", (ctx) => {
    const accountId = ctx.oidc?.session?.accountId;
    const uid = ctx.oidc?.session?.uid;
    if (!accountId || !uid) return;

    const info = clientInfoFrom(ctx.req);
    trackSession(accountId, uid, info)
      .then(async (isNew) => {
        if (isNew) await recordEvent(accountId, "sign_in", info);
      })
      .catch((error: unknown) => {
        logger.warn({ err: error }, "failed to record session device");
      });
  });
}
