import { useEffect, useState, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { AuthApi } from "./api/auth";
import { ApiProvider, useApi } from "./api/context";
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
import { ACCOUNT_NAV, AccountLayout, HOME_PATH } from "./components/AccountLayout";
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
  pathname === "/" || ACCOUNT_PATHS.has(pathname) || pathname.startsWith("/organisations/");

function resolveClientId(pathname: string, search: string): string | undefined {
  return (
    clientIdFrom(search) ??
    (pathname === "/signed-out" ? clientIdFromLogoutState(search) : undefined) ??
    (isAccountPath(pathname) ? "accounts" : undefined)
  );
}

type SignedInDecision = "pending" | "home" | "stay";

/**
 * Where a public URL should go once we know whether this browser is signed in.
 *
 * Home when there is a session and this visit is the accounts site itself,
 * including an accounts sign-in that is still open. An interaction for another
 * client stays put so that product sign-in can finish. A failed check stays
 * put too: the screen the visitor asked for is safer than guessing they are
 * signed in.
 */
function useSignedInDecision(): SignedInDecision {
  const api = useApi();
  const location = useLocation();
  const [decision, setDecision] = useState<SignedInDecision>("pending");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [session, interaction] = await Promise.all([
          api.getSessionStatus(),
          api.getInteractionStatus(),
        ]);
        if (cancelled) return;
        const clientId = clientIdFrom(location.search);
        const productSignIn = interaction.active && clientId !== "accounts";
        setDecision(session.signed_in && !productSignIn ? "home" : "stay");
      } catch {
        if (!cancelled) setDecision("stay");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, location.search]);

  return decision;
}

/**
 * Signed-in visitors opening any public accounts URL land on the home page.
 * Dashboard pages, sign-out, and one-time email links are not wrapped in this.
 */
function WhenSignedInGoHome({ children }: { children: ReactNode }): JSX.Element | null {
  const decision = useSignedInDecision();
  if (decision === "pending") return null;
  if (decision === "home") return <Navigate to={HOME_PATH} replace />;
  return <>{children}</>;
}

function ThemedRoutes(): JSX.Element {
  const location = useLocation();

  return (
    <ClientConfigProvider
      clientId={resolveClientId(location.pathname, location.search)}
      title={isAccountPath(location.pathname) ? "Tezzeract Accounts" : undefined}
    >
      <Routes>
        <Route
          path="/login"
          element={
            <WhenSignedInGoHome>
              <Login />
            </WhenSignedInGoHome>
          }
        />
        <Route
          path="/signup"
          element={
            <WhenSignedInGoHome>
              <Signup />
            </WhenSignedInGoHome>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <WhenSignedInGoHome>
              <ForgotPassword />
            </WhenSignedInGoHome>
          }
        />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route
          path="/mfa"
          element={
            <WhenSignedInGoHome>
              <Mfa />
            </WhenSignedInGoHome>
          }
        />
        <Route path="/logout" element={<Logout />} />
        <Route
          path="/signed-out"
          element={
            <WhenSignedInGoHome>
              <SignedOut />
            </WhenSignedInGoHome>
          }
        />
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/dev/callback" element={<DevCallback />} />
        <Route
          path="/error"
          element={
            <WhenSignedInGoHome>
              <ErrorPage />
            </WhenSignedInGoHome>
          }
        />

        <Route path="/account/callback" element={<AccountCallback />} />

        {/*
          The account dashboard. The product grid lives at /home. A bare /
          goes there. A root URL carrying query parameters is an older
          sign-in link: a signed-in visitor still goes home; everyone else
          continues to the login screen.
        */}
        <Route
          path="/"
          element={
            location.search ? (
              <WhenSignedInGoHome>
                <Navigate to={`/login${location.search}`} replace />
              </WhenSignedInGoHome>
            ) : (
              <AccountLayout />
            )
          }
        >
          <Route index element={<Navigate to={HOME_PATH} replace />} />
          <Route path="home" element={<Overview />} />
          <Route path="personal-info" element={<PersonalInfo />} />
          <Route path="security" element={<Security />} />
          <Route path="devices" element={<Devices />} />
          <Route path="organisations" element={<Organisations />} />
          <Route path="organisations/:orgId" element={<OrganisationDetail />} />
          <Route path="data-privacy" element={<DataPrivacy />} />
        </Route>

        {/*
          An unknown path is a broken or tampered link. A signed-in visitor
          goes home; everyone else gets the error screen rather than a 404.
        */}
        <Route
          path="*"
          element={
            <WhenSignedInGoHome>
              <Navigate to="/error" replace />
            </WhenSignedInGoHome>
          }
        />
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
