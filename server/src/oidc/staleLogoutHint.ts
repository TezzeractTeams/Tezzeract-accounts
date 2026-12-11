import type { Request } from "express";

/**
 * Issuer claim from a JWT, without checking the signature.
 *
 * Used only to decide whether an id_token_hint belongs to this issuer.
 * A token we cannot read is left for oidc-provider to reject.
 */
export function unverifiedJwtIssuer(token: string): string | undefined {
  const payload = token.split(".")[1];
  if (!payload) return undefined;
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      iss?: unknown;
    };
    return typeof json.iss === "string" && json.iss.length > 0 ? json.iss : undefined;
  } catch {
    return undefined;
  }
}

function bareOrigin(issuer: string): string {
  return issuer.replace(/\/$/, "");
}

/**
 * Drop id_token_hint when it was minted by a different issuer.
 *
 * After auth.tezzeract.com moved to accounts.tezzeract.com, a live session
 * cookie can arrive with a hint whose `iss` is the old origin. oidc-provider
 * rejects that hint and never destroys the session. Removing only a foreign
 * hint lets the session cookie finish logout. A hint for this issuer, and a
 * token we cannot decode, are left untouched.
 */
export function stripForeignLogoutHint(req: Request, issuer: string): void {
  if (req.path !== "/end_session") return;

  const current = new URL(req.originalUrl, "http://localhost");
  const hint = current.searchParams.get("id_token_hint");
  if (!hint) return;

  const iss = unverifiedJwtIssuer(hint);
  if (!iss || bareOrigin(iss) === bareOrigin(issuer)) return;

  current.searchParams.delete("id_token_hint");
  const next = `${current.pathname}${current.search}`;
  req.url = next;
  req.originalUrl = next;
}
