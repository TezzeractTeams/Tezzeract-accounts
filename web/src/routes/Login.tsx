import { zodResolver } from "@hookform/resolvers/zod";
import { FormField, Input } from "@tezzeract/ui";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { useApi } from "../api/context";
import { HOME_PATH } from "../components/AccountLayout";
import { AccountsLoginLayout } from "../components/AccountsLoginLayout";
import { Alert } from "../components/Alert";
import { AuthLayout } from "../components/AuthLayout";
import { PasswordInput } from "../components/PasswordInput";
import { PreservedLink } from "../components/PreservedLink";
import { AuthDivider, GoogleSignInButton } from "../components/GoogleSignInButton";
import { SubmitButton } from "../components/SubmitButton";
import { useSubmitError } from "../components/useSubmitError";
import { usePreservedParams } from "../oidc/usePreservedParams";
import { startDevAuthorize } from "../oidc/devAuthorize";
import { useClientConfig } from "../theme/ClientConfigProvider";

/**
 * Email and password.
 *
 * On success the server returns an opaque `redirect_to`, which is handed
 * straight to location.assign. This screen never inspects, parses or
 * constructs that URL, and never reads redirect_uri from the query string.
 *
 * A visit with no authorization in progress is someone opening the accounts
 * site itself. That starts the accounts client's own sign-in, which lands on
 * the accounts home page after a successful login.
 */

/** Set before leaving for /api/account/signin, so a bounce back does not loop. */
const ACCOUNTS_SIGNIN_ATTEMPT = "tz_accounts_signin";

/**
 * StrictMode remounts this screen once. Remembering the decision on `window`
 * keeps the second mount from starting sign-in again; a real navigation loads
 * a new document and clears it.
 */
const ACCOUNTS_SIGNIN_STARTED = "__tzAccountsSignInStarted";

type AccountsSignInDecision = "start" | "failed";

function accountsSignInDecision(): AccountsSignInDecision | undefined {
  return (window as Window & { [ACCOUNTS_SIGNIN_STARTED]?: AccountsSignInDecision })[
    ACCOUNTS_SIGNIN_STARTED
  ];
}

function rememberAccountsSignInDecision(decision: AccountsSignInDecision): void {
  (window as Window & { [ACCOUNTS_SIGNIN_STARTED]?: AccountsSignInDecision })[
    ACCOUNTS_SIGNIN_STARTED
  ] = decision;
}

function readAccountsSignInAttempt(): boolean {
  try {
    return sessionStorage.getItem(ACCOUNTS_SIGNIN_ATTEMPT) === "1";
  } catch {
    return false;
  }
}

function writeAccountsSignInAttempt(active: boolean): void {
  try {
    if (active) sessionStorage.setItem(ACCOUNTS_SIGNIN_ATTEMPT, "1");
    else sessionStorage.removeItem(ACCOUNTS_SIGNIN_ATTEMPT);
  } catch {
    // Private mode still gets one attempt per document via the window flag.
  }
}

// Only shape is validated client-side. The password length floor is enforced
// on the server; applying it here too would tell someone whose password
// predates the policy that their password is "too short" at sign-in.
const LoginSchema = z.object({
  email: z.string().min(1, "Enter your email address.").email("Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

type LoginValues = z.infer<typeof LoginSchema>;

export function Login(): JSX.Element {
  const api = useApi();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { linkTo, interaction: interactionParam, clientId } = usePreservedParams();
  // The accounts site itself. Another product's sign-in keeps the compact card.
  const accountsSite = clientId === undefined || clientId === "accounts";
  const submitError = useSubmitError();
  const { config, loading: configLoading } = useClientConfig();
  const [interactionActive, setInteractionActive] = useState<boolean | null>(null);
  const [bootstrappingDev, setBootstrappingDev] = useState(false);
  const [bootstrappingAccounts, setBootstrappingAccounts] = useState(false);
  const [accountsSignInFailed, setAccountsSignInFailed] = useState(false);
  const [autoContinuing, setAutoContinuing] = useState(false);
  const devBootstrapStarted = useRef(false);
  const oauthFailed = searchParams.get("oauth_error") === "1";

  useEffect(() => {
    let cancelled = false;
    void api
      .getInteractionStatus()
      .then((status) => {
        if (!cancelled) setInteractionActive(status.active);
      })
      .catch(() => {
        if (!cancelled) setInteractionActive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    if (interactionActive !== true) return;
    let cancelled = false;

    void (async () => {
      try {
        const session = await api.getSessionStatus();
        if (cancelled || !session.signed_in) return;
        setAutoContinuing(true);
        const result = await api.continueInteraction();
        if (cancelled) return;
        if ("mfa_required" in result) {
          void navigate(linkTo("/mfa"));
          return;
        }
        if ("welcome" in result) {
          void navigate(linkTo("/welcome"));
          return;
        }
        window.location.assign(result.redirect_to);
      } catch {
        if (!cancelled) setAutoContinuing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [api, interactionActive, linkTo, navigate]);

  useEffect(() => {
    if (interactionActive === true) {
      writeAccountsSignInAttempt(false);
      return;
    }
    if (interactionActive !== false || configLoading) return;

    if (config.devRedirectUri && !interactionParam && !devBootstrapStarted.current) {
      devBootstrapStarted.current = true;
      setBootstrappingDev(true);
      void startDevAuthorize(config.devRedirectUri);
      return;
    }
    if (config.devRedirectUri) return;

    const decision = accountsSignInDecision();
    if (decision === "start") {
      setBootstrappingAccounts(true);
      return;
    }
    if (decision === "failed") {
      setAccountsSignInFailed(true);
      return;
    }

    // Came back from /api/account/signin without an interaction to finish.
    if (readAccountsSignInAttempt()) {
      rememberAccountsSignInDecision("failed");
      writeAccountsSignInAttempt(false);
      setAccountsSignInFailed(true);
      return;
    }

    rememberAccountsSignInDecision("start");
    writeAccountsSignInAttempt(true);
    setBootstrappingAccounts(true);
    window.location.assign(`/api/account/signin?return_to=${encodeURIComponent(HOME_PATH)}`);
  }, [config.devRedirectUri, configLoading, interactionActive, interactionParam]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(LoginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: LoginValues): Promise<void> => {
    submitError.clear();
    try {
      const result = await api.login(values);

      if ("mfa_required" in result) {
        // navigate() returns a promise in react-router v7; there is nothing
        // to do after the transition, so it is explicitly not awaited.
        void navigate(linkTo("/mfa"));
        return;
      }

      if ("welcome" in result) {
        void navigate(linkTo("/welcome"));
        return;
      }

      // The only navigation this app performs with a server-supplied value,
      // and it is a full page assign rather than a router navigation because
      // the destination belongs to the product, not to this app.
      window.location.assign(result.redirect_to);
    } catch (error) {
      submitError.setFromUnknown(error);
    }
  };

  const waitingForAccountsSignIn =
    interactionActive === false && !config.devRedirectUri && !accountsSignInFailed;

  const Frame = accountsSite ? AccountsLoginLayout : AuthLayout;

  if (
    autoContinuing ||
    bootstrappingDev ||
    bootstrappingAccounts ||
    interactionActive === null ||
    waitingForAccountsSignIn
  ) {
    return (
      <Frame title="Sign in" description="Preparing your sign-in session…">
        <p className="text-sm text-muted-foreground">One moment…</p>
      </Frame>
    );
  }

  return (
    <Frame
      title="Sign in"
      description="Use your Tezzeract account to continue."
      footer={
        <>
          New to Tezzeract? <PreservedLink to="/signup">Create an account</PreservedLink>
        </>
      }
    >
      <div className="space-y-4">
        {oauthFailed && (
          <Alert variant="error">
            Google sign-in could not be started. Check that Google is enabled in Supabase and
            that your redirect URL includes{" "}
            <code className="text-xs">/api/oauth/callback</code> for this host.
          </Alert>
        )}

        {accountsSignInFailed && (
          <Alert variant="error">
            We couldn't start sign-in. Refresh the page to try again.
          </Alert>
        )}

        <GoogleSignInButton disabled={interactionActive === false} />
        <AuthDivider />

        <form
          noValidate
          onSubmit={(event) => {
            void handleSubmit(onSubmit)(event);
          }}
          className="space-y-4"
        >
          {submitError.error && <Alert variant="error">{submitError.error}</Alert>}

          <FormField label="Email" required error={errors.email?.message}>
            <Input
              type="email"
              autoComplete="username"
              // The first field on the entry screen of the journey.
              autoFocus
              placeholder="you@company.com"
              {...register("email")}
            />
          </FormField>

          <FormField label="Password" required error={errors.password?.message}>
            <PasswordInput autoComplete="current-password" {...register("password")} />
          </FormField>

          <div className="flex justify-end">
            <PreservedLink to="/forgot-password" className="text-sm">
              Forgot password?
            </PreservedLink>
          </div>

          <SubmitButton
            pending={isSubmitting}
            pendingLabel="Signing in…"
            disabled={interactionActive === false}
          >
            Sign in
          </SubmitButton>
        </form>
      </div>
    </Frame>
  );
}
