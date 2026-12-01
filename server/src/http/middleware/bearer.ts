import type { NextFunction, Request, Response } from "express";
import { createLocalJWKSet, jwtVerify, type JWK } from "jose";
import { env } from "../../config/env.js";
import { signingAlg, signingKeys } from "../../oidc/keys.js";
import { listClients } from "../../services/clients.js";
import { getStanding } from "../../services/memberships.js";
import type { Actor } from "../../services/orgs.js";
import { AppError } from "../errors.js";

/**
 * Bearer authentication for the server-to-server /api/v1 surface.
 *
 * Products forward the signed-in user's access token. It is verified against
 * this service's own public keys — no network call — and must be an access
 * token (`typ: at+jwt`), not an id_token, whose `aud` is also the client_id.
 *
 * No cookies are read, which is why these routes carry no CSRF check: a
 * cross-site request cannot attach an Authorization header on its own.
 *
 * Standing is re-read from the database rather than taken from the token, so
 * a suspension applies immediately instead of after the token expires.
 */

export interface AuthedRequest extends Request {
  actor: Actor;
}

const PRIVATE_JWK_MEMBERS = ["d", "p", "q", "dp", "dq", "qi", "k"] as const;

function publicJwks(): { keys: JWK[] } {
  return {
    keys: signingKeys().map((key) => {
      const pub: Record<string, unknown> = { ...key };
      for (const member of PRIVATE_JWK_MEMBERS) delete pub[member];
      return pub as unknown as JWK;
    }),
  };
}

function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header) return undefined;
  const match = /^Bearer\s+([A-Za-z0-9._~+/-]+=*)$/.exec(header);
  return match?.[1];
}

async function authenticate(req: Request): Promise<Actor> {
  const token = bearerToken(req);
  if (!token) throw new AppError("unauthenticated");

  let sub: unknown;
  let aud: unknown;
  try {
    const { payload } = await jwtVerify(token, createLocalJWKSet(publicJwks()), {
      issuer: env().AUTH_ISSUER,
      algorithms: [signingAlg()],
      typ: "at+jwt",
      clockTolerance: 15,
    });
    sub = payload.sub;
    aud = payload.aud;
  } catch {
    throw new AppError("unauthenticated");
  }

  if (typeof sub !== "string" || sub === "") throw new AppError("unauthenticated");
  if (typeof aud !== "string" || !listClients().some((client) => client.client_id === aud)) {
    throw new AppError("unauthenticated");
  }

  if ((await getStanding(sub)) !== "active") throw new AppError("forbidden");

  return { userId: sub, clientId: aud };
}

export function requireBearer(req: Request, _res: Response, next: NextFunction): void {
  authenticate(req)
    .then((actor) => {
      (req as AuthedRequest).actor = actor;
      next();
    })
    .catch(next);
}

/** The authenticated user id, for per-user rate limiting. */
export function actorKey(req: Request): string | undefined {
  return (req as Partial<AuthedRequest>).actor?.userId;
}
