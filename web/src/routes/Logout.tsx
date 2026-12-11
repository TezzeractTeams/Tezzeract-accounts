import { useEffect, useRef } from "react";
import { AuthLayout } from "../components/AuthLayout";
import { Spinner } from "../components/Spinner";

/** Matches ACCOUNTS_CLIENT_ID in the server client registry. */
const ACCOUNTS_CLIENT_ID = "accounts";

/**
 * Sign out of the accounts site and every product on this session.
 *
 * Navigates to /end_session, the same RP-initiated logout Drive uses. The
 * confirm page destroys the provider session, revokes its grants, and
 * backchannel-notifies the other clients, then returns to /login — the
 * two-column accounts screen, with no product client_id. POST /api/logout
 * remains for callers that already hold the session cookie and cannot redirect.
 */
export function Logout(): JSX.Element {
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

  return (
    <AuthLayout title="Signing you out…">
      <div className="flex items-center gap-3 text-sm text-gray-600" aria-live="polite">
        <Spinner className="text-[color:var(--tz-accent)]" />
        Ending your session.
      </div>
    </AuthLayout>
  );
}
