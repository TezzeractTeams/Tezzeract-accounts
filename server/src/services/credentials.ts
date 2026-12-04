import { createClient } from "@supabase/supabase-js";
import { env } from "../config/env.js";
import { logger } from "../util/logger.js";

/**
 * The credential store: passwords, MFA, email verification and recovery.
 *
 * Every Supabase call in this service lives behind the CredentialStore
 * interface below, so the backing identity provider can be replaced (WorkOS,
 * Ory, Clerk) by writing one new implementation and changing nothing else.
 * No other module imports @supabase/supabase-js, and the service-role key
 * never leaves this file.
 *
 * Error mapping is deliberately lossy. Supabase distinguishes "user not
 * found" from "invalid password" from "email not confirmed"; this service
 * collapses all of them into `rejected`, because the difference is exactly
 * what an account-enumeration attack is looking for.
 */

export interface CredentialUser {
  userId: string;
  email: string;
  name: string;
  emailVerified: boolean;
}

/**
 * An authentication that passed the password check but still owes a second
 * factor. Held in server-side interaction storage, never sent to the browser.
 */
export interface PendingMfa {
  userId: string;
  factorId: string;
  challengeId: string;
  /** Supabase session needed to complete the challenge. Server-side only. */
  accessToken: string;
  refreshToken: string;
}

export type AuthOutcome =
  | { kind: "authenticated"; user: CredentialUser }
  | { kind: "mfa_required"; pending: PendingMfa }
  | { kind: "email_unverified"; email: string }
  | { kind: "rejected" };

export type OAuthProvider = "google";

export interface CredentialStore {
  authenticate(input: { email: string; password: string }): Promise<AuthOutcome>;
  verifyMfa(input: { pending: PendingMfa; code: string }): Promise<AuthOutcome>;
  beginOAuth(input: { provider: OAuthProvider; redirectTo: string }): Promise<
    | { ok: true; authorizationUrl: string; codeVerifier: string; flowId?: string }
    | { ok: false }
  >;
  completeOAuth(input: {
    code: string;
    codeVerifier: string;
    flowId?: string;
  }): Promise<AuthOutcome>;
  register(input: { name: string; email: string; password: string; redirectTo: string }): Promise<void>;
  requestPasswordReset(input: { email: string; redirectTo: string }): Promise<void>;
  resetPassword(input: { token: string; password: string }): Promise<{ ok: boolean }>;
  resendVerification(input: { email: string; redirectTo: string }): Promise<void>;
  getUser(userId: string): Promise<CredentialUser | undefined>;

  /* Account management, for a user already signed in to this service. */
  verifyPassword(input: { userId: string; email: string; password: string }): Promise<boolean>;
  updateName(input: { userId: string; name: string }): Promise<{ ok: boolean }>;
  setPassword(input: { userId: string; password: string }): Promise<{ ok: boolean }>;
  mfaEnabled(userId: string): Promise<boolean>;
  beginMfaEnrollment(input: { userId: string; email: string; password: string }): Promise<
    { ok: true; enrollment: MfaEnrollment; qrCode: string; secret: string } | { ok: false }
  >;
  completeMfaEnrollment(input: { enrollment: MfaEnrollment; code: string }): Promise<{ ok: boolean }>;
  disableMfa(userId: string): Promise<{ ok: boolean }>;
}

/**
 * A TOTP factor awaiting its first code. Holds the user's provider session,
 * so it is sealed before it leaves the server (see routes/account.ts).
 */
export interface MfaEnrollment {
  userId: string;
  factorId: string;
  accessToken: string;
  refreshToken: string;
}

/* -------------------------------- Supabase -------------------------------- */

/**
 * The client type as this version of the SDK constructs it. Taken from
 * createClient rather than the exported SupabaseClient, whose default
 * generics do not match what the factory returns.
 */
type Client = ReturnType<typeof createClient>;

let admin: Client | undefined;

/** Service-role client. Full access, so it is confined to this module. */
function adminClient(): Client {
  admin ??= createClient(env().SUPABASE_URL, env().SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return admin;
}

/** A fresh anon-style client used for one operation, holding no session. */
function scopedClient(): Client {
  return createClient(env().SUPABASE_URL, env().SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function supabaseAuthStorageKey(): string {
  const ref = new URL(env().SUPABASE_URL).hostname.split(".")[0];
  return `sb-${ref}-auth-token`;
}

function parseStoredVerifier(raw: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "string" ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function readPkceVerifier(
  store: Map<string, string>,
  flowId?: string | null,
): string | undefined {
  const storageKey = supabaseAuthStorageKey();
  if (flowId) {
    const slot = store.get(`${storageKey}-flow-${flowId}-code-verifier`);
    if (slot) return parseStoredVerifier(slot);
  }
  const legacy = store.get(`${storageKey}-code-verifier`);
  return legacy ? parseStoredVerifier(legacy) : undefined;
}

function seedPkceVerifier(
  store: Map<string, string>,
  codeVerifier: string,
  flowId?: string,
): void {
  const storageKey = supabaseAuthStorageKey();
  const encoded = JSON.stringify(codeVerifier);
  store.set(`${storageKey}-code-verifier`, encoded);
  if (flowId) {
    store.set(`${storageKey}-flow-${flowId}-code-verifier`, encoded);
  }
}

/**
 * Supabase OAuth PKCE stores the code verifier in the client's auth storage.
 * Custom storage is only wired when `persistSession` is true; with false the
 * SDK uses an internal memory adapter and our adapter is ignored.
 */
function oauthClient(seed?: { codeVerifier: string; flowId?: string }): {
  client: Client;
  readVerifier: (flowId?: string | null) => string | undefined;
} {
  const store = new Map<string, string>();
  if (seed) seedPkceVerifier(store, seed.codeVerifier, seed.flowId);

  const storage = {
    getItem: (key: string): string | null => store.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      store.set(key, value);
    },
    removeItem: (key: string): void => {
      store.delete(key);
    },
  };

  const client = createClient(env().SUPABASE_URL, env().SUPABASE_ANON_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: false,
      storage,
      flowType: "pkce",
    },
  });

  return {
    client: client as Client,
    readVerifier: (flowId) => readPkceVerifier(store, flowId),
  };
}

async function outcomeFromSession(
  client: Client,
  user: SupabaseUserLike,
  session: { access_token: string; refresh_token: string },
): Promise<AuthOutcome> {
  const credentialUser = toCredentialUser(user);

  if (!credentialUser.emailVerified) {
    return { kind: "email_unverified", email: credentialUser.email };
  }

  const verifiedFactor = user.factors?.find((factor) => factor.status === "verified");

  if (!verifiedFactor) {
    return { kind: "authenticated", user: credentialUser };
  }

  const { data: challenge, error: challengeError } = await client.auth.mfa.challenge({
    factorId: verifiedFactor.id,
  });

  if (challengeError || !challenge) {
    logProviderFailure("mfa.challenge", challengeError?.status);
    return { kind: "rejected" };
  }

  return {
    kind: "mfa_required",
    pending: {
      userId: credentialUser.userId,
      factorId: verifiedFactor.id,
      challengeId: challenge.id,
      accessToken: session.access_token,
      refreshToken: session.refresh_token,
    },
  };
}

interface SupabaseUserLike {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
  user_metadata?: Record<string, unknown> | null;
  factors?: { id: string; status: string; factor_type?: string }[] | null;
}

function toCredentialUser(user: SupabaseUserLike): CredentialUser {
  const metadata: Record<string, unknown> = user.user_metadata ?? {};
  const rawName: unknown = metadata["name"] ?? metadata["full_name"];
  return {
    userId: user.id,
    email: user.email ?? "",
    name: typeof rawName === "string" && rawName.trim() !== "" ? rawName : (user.email ?? "user"),
    emailVerified: Boolean(user.email_confirmed_at),
  };
}

/**
 * Log a provider failure without the detail that would leak account state.
 *
 * The operation name and status code are useful operationally; the message is
 * not logged, because Supabase puts the email address and the reason
 * ("User already registered") into it.
 */
function logProviderFailure(operation: string, status?: number): void {
  logger.warn({ operation, status }, "credential provider rejected an operation");
}

export const supabaseCredentials: CredentialStore = {
  async authenticate({ email, password }) {
    const client = scopedClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });

    if (error || !data.user || !data.session) {
      logProviderFailure("signInWithPassword", error?.status);
      return { kind: "rejected" };
    }

    return outcomeFromSession(client, data.user as SupabaseUserLike, data.session);
  },

  async beginOAuth({ provider, redirectTo }) {
    const { client, readVerifier } = oauthClient();
    const { data, error } = await client.auth.signInWithOAuth({
      provider,
      options: { redirectTo, skipBrowserRedirect: true },
    });

    if (error || !data.url) {
      logProviderFailure("signInWithOAuth", error?.status);
      return { ok: false };
    }

    const flowId = typeof data.flowId === "string" ? data.flowId : undefined;
    const codeVerifier = readVerifier(flowId);
    if (!codeVerifier) {
      logger.warn({ operation: "signInWithOAuth" }, "pkce code verifier was not stored");
      return { ok: false };
    }

    return {
      ok: true,
      authorizationUrl: data.url,
      codeVerifier,
      ...(flowId !== undefined ? { flowId } : {}),
    };
  },

  async completeOAuth({ code, codeVerifier, flowId }) {
    const { client } = oauthClient({
      codeVerifier,
      ...(flowId !== undefined ? { flowId } : {}),
    });
    const { data, error } = flowId
      ? await client.auth.exchangeCodeForSession(code, { flowId })
      : await client.auth.exchangeCodeForSession(code);

    if (error || !data.user || !data.session) {
      logProviderFailure("exchangeCodeForSession", error?.status);
      return { kind: "rejected" };
    }

    return outcomeFromSession(client, data.user as SupabaseUserLike, data.session);
  },

  async verifyMfa({ pending, code }) {
    const client = scopedClient();

    // The challenge is bound to the session created by the password step, so
    // that session has to be restored before the code can be verified.
    const { error: sessionError } = await client.auth.setSession({
      access_token: pending.accessToken,
      refresh_token: pending.refreshToken,
    });
    if (sessionError) {
      logProviderFailure("setSession", sessionError.status);
      return { kind: "rejected" };
    }

    const { data, error } = await client.auth.mfa.verify({
      factorId: pending.factorId,
      challengeId: pending.challengeId,
      code,
    });

    if (error || !data) {
      logProviderFailure("mfa.verify", error?.status);
      return { kind: "rejected" };
    }

    const user = await this.getUser(pending.userId);
    if (!user) return { kind: "rejected" };
    return { kind: "authenticated", user };
  },

  async register({ name, email, password, redirectTo }) {
    const { error } = await scopedClient().auth.signUp({
      email,
      password,
      options: { data: { name }, emailRedirectTo: redirectTo },
    });

    // Swallowed on purpose. The route answers { verify_email: true } whether
    // or not the address was already registered, so the response cannot be
    // used to enumerate accounts. Supabase emails the existing account owner
    // rather than the person who submitted the form.
    if (error) logProviderFailure("signUp", error.status);
  },

  async requestPasswordReset({ email, redirectTo }) {
    const { error } = await scopedClient().auth.resetPasswordForEmail(email, { redirectTo });
    // Swallowed: /api/forgot-password returns 204 unconditionally.
    if (error) logProviderFailure("resetPasswordForEmail", error.status);
  },

  async resetPassword({ token, password }) {
    const client = scopedClient();

    // The recovery link carries a token_hash. Exchanging it yields a session
    // scoped to that user, which is the only authority for the password change.
    const { data, error } = await client.auth.verifyOtp({
      type: "recovery",
      token_hash: token,
    });

    if (error || !data.session) {
      logProviderFailure("verifyOtp(recovery)", error?.status);
      return { ok: false };
    }

    const { error: updateError } = await client.auth.updateUser({ password });
    if (updateError) {
      logProviderFailure("updateUser(password)", updateError.status);
      return { ok: false };
    }

    // Changing a password must not leave older sessions usable.
    await client.auth.signOut({ scope: "global" }).catch(() => undefined);
    return { ok: true };
  },

  async resendVerification({ email, redirectTo }) {
    const { error } = await scopedClient().auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: redirectTo },
    });
    // Swallowed: /api/resend-verification returns 204 unconditionally.
    if (error) logProviderFailure("resend", error.status);
  },

  async getUser(userId) {
    const { data, error } = await adminClient().auth.admin.getUserById(userId);
    if (error || !data.user) {
      logProviderFailure("admin.getUserById", error?.status);
      return undefined;
    }
    return toCredentialUser(data.user);
  },

  async verifyPassword({ userId, email, password }) {
    const client = scopedClient();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      logProviderFailure("signInWithPassword", error?.status);
      return false;
    }
    await client.auth.signOut({ scope: "local" }).catch(() => undefined);
    return data.user.id === userId;
  },

  async updateName({ userId, name }) {
    const { error } = await adminClient().auth.admin.updateUserById(userId, {
      user_metadata: { name },
    });
    if (error) logProviderFailure("admin.updateUserById(name)", error.status);
    return { ok: !error };
  },

  async setPassword({ userId, password }) {
    const { error } = await adminClient().auth.admin.updateUserById(userId, { password });
    if (error) logProviderFailure("admin.updateUserById(password)", error.status);
    return { ok: !error };
  },

  async mfaEnabled(userId) {
    const { data, error } = await adminClient().auth.admin.mfa.listFactors({ userId });
    if (error) {
      logProviderFailure("admin.mfa.listFactors", error.status);
      return false;
    }
    return data.factors.some((factor) => factor.status === "verified");
  },

  async beginMfaEnrollment({ userId, email, password }) {
    const admin = adminClient().auth.admin.mfa;
    const { data: existing, error: listError } = await admin.listFactors({ userId });
    if (listError) {
      logProviderFailure("admin.mfa.listFactors", listError.status);
      return { ok: false };
    }
    // An abandoned setup leaves an unverified factor that blocks a new one.
    for (const factor of existing.factors) {
      if (factor.status !== "verified") await admin.deleteFactor({ userId, id: factor.id });
    }

    const client = scopedClient();
    const { data: signIn, error: signInError } = await client.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError || !signIn.session || signIn.user.id !== userId) {
      logProviderFailure("signInWithPassword", signInError?.status);
      return { ok: false };
    }

    const { data, error } = await client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Authenticator app",
    });
    if (error) {
      logProviderFailure("mfa.enroll", error.status);
      return { ok: false };
    }

    return {
      ok: true,
      enrollment: {
        userId,
        factorId: data.id,
        accessToken: signIn.session.access_token,
        refreshToken: signIn.session.refresh_token,
      },
      qrCode: data.totp.qr_code,
      secret: data.totp.secret,
    };
  },

  async completeMfaEnrollment({ enrollment, code }) {
    const client = scopedClient();
    const { error: sessionError } = await client.auth.setSession({
      access_token: enrollment.accessToken,
      refresh_token: enrollment.refreshToken,
    });
    if (sessionError) {
      logProviderFailure("setSession", sessionError.status);
      return { ok: false };
    }

    const { error } = await client.auth.mfa.challengeAndVerify({
      factorId: enrollment.factorId,
      code,
    });
    if (error) logProviderFailure("mfa.challengeAndVerify", error.status);
    await client.auth.signOut({ scope: "local" }).catch(() => undefined);
    return { ok: !error };
  },

  async disableMfa(userId) {
    const admin = adminClient().auth.admin.mfa;
    const { data, error } = await admin.listFactors({ userId });
    if (error) {
      logProviderFailure("admin.mfa.listFactors", error.status);
      return { ok: false };
    }
    for (const factor of data.factors) {
      const { error: deleteError } = await admin.deleteFactor({ userId, id: factor.id });
      if (deleteError) {
        logProviderFailure("admin.mfa.deleteFactor", deleteError.status);
        return { ok: false };
      }
    }
    return { ok: true };
  },
};

/** The active credential store. Swap this one binding to change provider. */
export const credentials: CredentialStore = supabaseCredentials;
