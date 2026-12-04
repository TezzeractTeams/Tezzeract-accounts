import type { MeResponse } from "../contracts/api.js";
import { credentials } from "./credentials.js";
import { getSnapshot } from "./memberships.js";

/**
 * The signed-in user's own account, as shown on accounts.tezzeract.com.
 *
 * Callers resolve the account from the session first; this module never sees
 * a request, so it stays framework-agnostic like the rest of services/.
 */

/** Undefined when the session points at a user the credential store no longer has. */
export async function getAccount(accountId: string): Promise<MeResponse | undefined> {
  const [user, snapshot, mfaEnabled] = await Promise.all([
    credentials.getUser(accountId),
    getSnapshot(accountId),
    credentials.mfaEnabled(accountId),
  ]);
  if (!user) return undefined;

  return {
    user: {
      id: user.userId,
      email: user.email,
      name: user.name,
      email_verified: user.emailVerified,
    },
    security: { mfa_enabled: mfaEnabled },
    standing: snapshot.standing,
    memberships: snapshot.memberships.map((m) => ({ org_id: m.orgId, role: m.role })),
  };
}
