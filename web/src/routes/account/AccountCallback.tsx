import { Navigate, useSearchParams } from "react-router-dom";
import { HOME_PATH } from "../../components/AccountLayout";

/**
 * Landing for the dashboard's own sign-in. The session cookie is already set
 * by the time the browser gets here, so all that is left is to go back to the
 * page that asked. The path is re-checked: state round-trips through the URL.
 */
export function returnPathFromState(state: string | null): string {
  if (!state) return HOME_PATH;
  try {
    const base64 = state.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(atob(base64)) as { return_to?: unknown };
    const path = parsed.return_to;
    if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
      return HOME_PATH;
    }
    if (path.startsWith("/\\") || path.startsWith("/account/callback")) return HOME_PATH;
    return path;
  } catch {
    return HOME_PATH;
  }
}

export function AccountCallback(): JSX.Element {
  const [params] = useSearchParams();
  if (params.get("error")) return <Navigate to="/error" replace />;
  return <Navigate to={returnPathFromState(params.get("state"))} replace />;
}
