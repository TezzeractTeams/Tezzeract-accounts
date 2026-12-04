import type { AuthApi } from "./auth";
import { ApiError, type AccountEvent, type Device } from "./types";

/**
 * In-memory stand-in for the server, so the screens can be developed and
 * demonstrated without Postgres or Supabase running.
 *
 * Enabled only by VITE_USE_MOCKS=true, and reached only through the dynamic
 * import in resolveApi(), so this module is not part of a production bundle.
 * It is a UI fixture, not a second implementation of the rules: it exists to
 * exercise loading, error and success states.
 *
 * Accounts it knows about:
 *   ok@tezzeract.com       / correct horse battery  -> signs in
 *   mfa@tezzeract.com      / correct horse battery  -> asks for a code (123456)
 *   locked@tezzeract.com   / anything               -> rate limited
 *   anything else                                   -> incorrect credentials
 */

const PASSWORD = "correct horse battery";
const MFA_CODE = "123456";

/** Where a real server would send the browser after a successful sign-in. */
const SUCCESS_REDIRECT = "/mock/signed-in";

const latency = (ms = 600): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

let mfaPending = false;

const mockAccount = { name: "Ada Lovelace", mfaEnabled: false };

const minutesAgo = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString();

let mockDevices: Device[] = [
  {
    id: "d-mac",
    user_agent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    ip: "203.0.113.7",
    signed_in_at: minutesAgo(60 * 26),
    last_active_at: minutesAgo(1),
    current: true,
    apps: ["Tezzeract Accounts", "Tezzeract Drive"],
  },
  {
    id: "d-iphone",
    user_agent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    ip: "198.51.100.23",
    signed_in_at: minutesAgo(60 * 24 * 6),
    last_active_at: minutesAgo(60 * 3),
    current: false,
    apps: ["Tezzeract Talk"],
  },
  {
    id: "d-windows",
    user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    ip: "192.0.2.144",
    signed_in_at: minutesAgo(60 * 24 * 12),
    last_active_at: minutesAgo(60 * 24 * 2),
    current: false,
    apps: ["Tezzeract", "Tezzeract Drive"],
  },
];

const mockEvents: AccountEvent[] = [
  {
    type: "sign_in",
    user_agent: mockDevices[0]?.user_agent ?? "",
    ip: "203.0.113.7",
    at: minutesAgo(60 * 26),
  },
  {
    type: "mfa_disabled",
    user_agent: mockDevices[0]?.user_agent ?? "",
    ip: "203.0.113.7",
    at: minutesAgo(60 * 50),
  },
  {
    type: "sign_in",
    user_agent: mockDevices[1]?.user_agent ?? "",
    ip: "198.51.100.23",
    at: minutesAgo(60 * 24 * 6),
  },
  {
    type: "password_changed",
    user_agent: mockDevices[2]?.user_agent ?? "",
    ip: "192.0.2.144",
    at: minutesAgo(60 * 24 * 9),
  },
];

function logEvent(type: AccountEvent["type"]): void {
  mockEvents.unshift({
    type,
    user_agent: mockDevices[0]?.user_agent ?? "",
    ip: "203.0.113.7",
    at: new Date().toISOString(),
  });
}

export const mockApi: AuthApi = {
  async getClientConfig(clientId) {
    await latency(200);
    switch (clientId) {
      case "talk":
        return {
          name: "Tezzeract Talk",
          logoUrl: "/brand/talk.svg",
          accentColor: "#20C8F9",
          postLoginWelcome: false,
          postSignOutReturnUrl: "https://talk.tezzeract.com/",
        };
      case "drive":
        return {
          name: "Tezzeract Drive",
          logoUrl: "/brand/Tezzeract%20-%20Symbolic%20Logo%20%28Gradient%29.webp",
          accentColor: "#009BE9",
          postLoginWelcome: false,
          postSignOutReturnUrl: "https://drive.tezzeract.com/",
        };
      case "contelli":
        return {
          name: "Contelli",
          logoUrl: "/brand/contelli.svg",
          accentColor: "#00378A",
          postLoginWelcome: false,
          postSignOutReturnUrl: "https://contelli.co/",
        };
      case "accounts":
        return {
          name: "Tezzeract Accounts",
          logoUrl: "/brand/Tezzeract%20-%20Symbolic%20Logo%20%28Gradient%29.webp",
          wordmarkUrl: "/brand/Tezzeract%20-%20Text%20Logo%20%28Gradient%29.png",
          accentColor: "#009BE9",
          postLoginWelcome: false,
          postSignOutReturnUrl: "https://accounts.tezzeract.com/",
        };
      case "boom":
        // Exercises the "fall back to Tezzeract defaults on failure" path.
        throw new ApiError("internal_error", "Mock failure", 500);
      default:
        return {
          name: "Tezzeract",
          logoUrl: "/brand/Tezzeract%20-%20Symbolic%20Logo%20%28Gradient%29.webp",
          wordmarkUrl: "/brand/Tezzeract%20-%20Text%20Logo%20%28Gradient%29.png",
          accentColor: "#009BE9",
          postLoginWelcome: false,
          postSignOutReturnUrl: "https://app.tezzeract.com/",
        };
    }
  },

  async login({ email, password }) {
    await latency();
    if (email === "locked@tezzeract.com") {
      throw new ApiError("rate_limited", "Too many attempts. Please wait a moment.", 429, 42);
    }
    if (password !== PASSWORD) {
      throw new ApiError("invalid_credentials", "Incorrect email or password.", 401);
    }
    if (email === "mfa@tezzeract.com") {
      mfaPending = true;
      return { mfa_required: true };
    }
    if (email !== "ok@tezzeract.com") {
      throw new ApiError("invalid_credentials", "Incorrect email or password.", 401);
    }
    return { redirect_to: SUCCESS_REDIRECT };
  },

  async signup() {
    await latency();
    // Always succeeds, exactly as the real endpoint does, so the mock cannot
    // teach the UI to expect an "email already taken" state that the server
    // will never send.
    return { verify_email: true };
  },

  async forgotPassword() {
    await latency();
  },

  async resetPassword({ token }) {
    await latency();
    if (token === "expired") {
      throw new ApiError("invalid_token", "This link is invalid or has expired.", 400);
    }
  },

  async verifyMfa({ code }) {
    await latency();
    if (!mfaPending) {
      throw new ApiError("no_interaction", "Your sign-in session has expired.", 400);
    }
    if (code !== MFA_CODE) {
      throw new ApiError("invalid_credentials", "That code is not correct.", 401);
    }
    mfaPending = false;
    return { redirect_to: SUCCESS_REDIRECT };
  },

  async resendVerification() {
    await latency();
  },

  async logout() {
    await latency(300);
    mfaPending = false;
  },

  async getInteractionStatus() {
    await latency(50);
    return { active: true };
  },

  async getSessionStatus() {
    await latency(50);
    return { signed_in: false };
  },

  async continueInteraction() {
    await latency();
    return { redirect_to: SUCCESS_REDIRECT };
  },

  async checkWelcomeAccess() {
    await latency(100);
  },

  async getPostLoginContinue() {
    await latency(100);
    return undefined;
  },

  async getMe() {
    await latency(200);
    return {
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        email: "ok@tezzeract.com",
        name: mockAccount.name,
        email_verified: true,
      },
      security: { mfa_enabled: mockAccount.mfaEnabled },
      standing: "active",
      memberships: [{ org_id: "3f2504e0-4f89-11d3-9a0c-0305e82c3301", role: "admin" }],
    };
  },

  async updateProfile({ name }) {
    await latency();
    mockAccount.name = name;
    logEvent("name_changed");
  },

  async changePassword({ current_password }) {
    await latency();
    if (current_password !== PASSWORD) {
      throw new ApiError("invalid_credentials", "Incorrect email or password.", 401);
    }
    logEvent("password_changed");
  },

  async beginMfaEnrollment({ password }) {
    await latency();
    if (password !== PASSWORD) {
      throw new ApiError("invalid_credentials", "Incorrect email or password.", 401);
    }
    return {
      qr_code:
        "data:image/svg+xml;utf-8," +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#eee"/><rect x="2" y="2" width="6" height="6"/></svg>',
        ),
      secret: "JBSWY3DPEHPK3PXP",
    };
  },

  async verifyMfaEnrollment({ code }) {
    await latency();
    if (code.replace(/\s+/g, "") !== MFA_CODE) {
      throw new ApiError("invalid_credentials", "That code is not correct.", 401);
    }
    mockAccount.mfaEnabled = true;
    logEvent("mfa_enabled");
  },

  async disableMfa({ password }) {
    await latency();
    if (password !== PASSWORD) {
      throw new ApiError("invalid_credentials", "Incorrect email or password.", 401);
    }
    mockAccount.mfaEnabled = false;
    logEvent("mfa_disabled");
  },

  async getDevices() {
    await latency(250);
    return mockDevices;
  },

  async revokeDevice(id) {
    await latency();
    mockDevices = mockDevices.filter((device) => device.id !== id || device.current);
    logEvent("session_revoked");
  },

  async revokeOtherDevices() {
    await latency();
    mockDevices = mockDevices.filter((device) => device.current);
    logEvent("session_revoked");
  },

  async getActivity() {
    await latency(250);
    return mockEvents.slice(0, 20);
  },
};
