import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { AuthApi } from "./api/auth";
import { ApiProvider } from "./api/context";
import { ClientConfigProvider } from "./theme/ClientConfigProvider";
import { clientIdFrom } from "./oidc/params";
import { clientIdFromLogoutState } from "./oidc/signedOut";
import { ErrorPage } from "./routes/ErrorPage";
import { ForgotPassword } from "./routes/ForgotPassword";
import { Login } from "./routes/Login";
import { Logout } from "./routes/Logout";
import { Mfa } from "./routes/Mfa";
import { ResetPassword } from "./routes/ResetPassword";
import { Signup } from "./routes/Signup";
import { VerifyEmail } from "./routes/VerifyEmail";
import { Welcome } from "./routes/Welcome";
import { SignedOut } from "./routes/SignedOut";
import { DevCallback } from "./routes/DevCallback";
import { ACCOUNT_NAV, AccountLayout } from "./components/AccountLayout";
import { AccountCallback } from "./routes/account/AccountCallback";
import { DataPrivacy } from "./routes/account/ComingSoon";
import { Devices } from "./routes/account/Devices";
import { Security } from "./routes/account/Security";
import { Overview } from "./routes/account/Overview";
import { PersonalInfo } from "./routes/account/PersonalInfo";
import { Organisations } from "./routes/account/Organisations";
import { OrganisationDetail } from "./routes/account/OrganisationDetail";

/**
 * Routes and providers.
 *
 * The theme provider sits inside the router because the client_id it themes
 * from comes from the query string, which only exists once routing is active.
 */
const ACCOUNT_PATHS = new Set<string>([...ACCOUNT_NAV.map((item) => item.to), "/account/callback"]);

const isAccountPath = (pathname: string): boolean =>
  ACCOUNT_PATHS.has(pathname) || pathname.startsWith("/organisations/");

function resolveClientId(pathname: string, search: string): string | undefined {
  return (
    clientIdFrom(search) ??
    (pathname === "/signed-out" ? clientIdFromLogoutState(search) : undefined) ??
    (isAccountPath(pathname) ? "accounts" : undefined)
  );
}

function ThemedRoutes(): JSX.Element {
  const location = useLocation();

  return (
    <ClientConfigProvider
      clientId={resolveClientId(location.pathname, location.search)}
      title={isAccountPath(location.pathname) ? "Tezzeract Accounts" : undefined}
    >
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/mfa" element={<Mfa />} />
        <Route path="/logout" element={<Logout />} />
        <Route path="/signed-out" element={<SignedOut />} />
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/dev/callback" element={<DevCallback />} />
        <Route path="/error" element={<ErrorPage />} />

        <Route path="/account/callback" element={<AccountCallback />} />

        {/*
          The account dashboard. A root URL carrying query parameters is an
          older sign-in link, which still goes to the login screen.
        */}
        <Route
          path="/"
          element={
            location.search ? (
              <Navigate to={`/login${location.search}`} replace />
            ) : (
              <AccountLayout />
            )
          }
        >
          <Route index element={<Overview />} />
          <Route path="personal-info" element={<PersonalInfo />} />
          <Route path="security" element={<Security />} />
          <Route path="devices" element={<Devices />} />
          <Route path="organisations" element={<Organisations />} />
          <Route path="organisations/:orgId" element={<OrganisationDetail />} />
          <Route path="data-privacy" element={<DataPrivacy />} />
        </Route>

        {/*
          An unknown path is a broken or tampered link, which is the error
          screen's job rather than a 404 of its own.
        */}
        <Route path="*" element={<Navigate to="/error" replace />} />
      </Routes>
    </ClientConfigProvider>
  );
}

export function App({ api }: { api: AuthApi }): JSX.Element {
  return (
    <ApiProvider api={api}>
      <ThemedRoutes />
    </ApiProvider>
  );
}
