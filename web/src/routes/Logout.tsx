import { useEffect, useRef } from "react";

/** Matches ACCOUNTS_CLIENT_ID in the server client registry. */
const ACCOUNTS_CLIENT_ID = "accounts";

/**
 * Sign out of the accounts site and every product on this session.
 *
 * Navigates to /end_session, the same RP-initiated logout Drive uses. The
 * confirm page destroys the provider session, revokes its grants, and
 * backchannel-notifies the other clients, then returns to /login — the
 * two-column accounts screen, with no product client_id. Nothing is rendered
 * here: the browser should land on that login, not a sign-out card.
 * POST /api/logout remains for callers that already hold the session cookie
 * and cannot redirect.
 */
export function Logout(): null {
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const params = new URLSearchParams({
      client_id: ACCOUNTS_CLIENT_ID,
      post_logout_redirect_uri: `${window.location.origin}/login`,
      state: ACCOUNTS_CLIENT_ID,
    });
    window.location.assign(`/end_session?${params.toString()}`);
  }, []);

  return null;
}
