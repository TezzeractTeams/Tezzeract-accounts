import { z } from "zod";
import { MembershipRoleSchema, StandingSchema } from "./claims.js";

/**
 * The single source of truth for the /api surface.
 *
 * Every request schema is .strict(): unknown fields are a validation error
 * rather than being silently dropped. web/src/api mirrors these types; if the
 * two drift, this file is the one that is right.
 */

/** Normalised email. Lowercased so rate limiting and lookups agree on a key. */
export const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(254)
  .email("Enter a valid email address.");

/**
 * Password policy: length only, no composition rules, per NIST SP 800-63B.
 * The upper bound exists because bcrypt-family hashes truncate and because an
 * unbounded body is a cheap denial-of-service.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`);

export const NameSchema = z.string().trim().min(1, "Enter your name.").max(100);

/** Opaque single-use token from a password-reset or verification email. */
export const OpaqueTokenSchema = z.string().min(16).max(4096);

/** Six digits. Whitespace is stripped so a pasted "123 456" still works. */
export const MfaCodeSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code."));

/**
 * A completed interaction. The frontend treats redirect_to as opaque and only
 * calls window.location.assign on it; it never parses or rebuilds the URL.
 */
export const RedirectResponseSchema = z.object({ redirect_to: z.string().url() }).strict();
export type RedirectResponse = z.infer<typeof RedirectResponseSchema>;

/* ---------------------------------- login --------------------------------- */

export const LoginRequestSchema = z
  .object({ email: EmailSchema, password: PasswordSchema })
  .strict();
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

/** Signals that credentials were accepted but a second factor is outstanding. */
export const MfaRequiredResponseSchema = z.object({ mfa_required: z.literal(true) }).strict();
export type MfaRequiredResponse = z.infer<typeof MfaRequiredResponseSchema>;

/** Sign-in succeeded; the UI should route to /welcome before OIDC resume. */
export const WelcomeResponseSchema = z.object({ welcome: z.literal(true) }).strict();
export type WelcomeResponse = z.infer<typeof WelcomeResponseSchema>;

export const LoginResponseSchema = z.union([
  RedirectResponseSchema,
  MfaRequiredResponseSchema,
  WelcomeResponseSchema,
]);
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

/* --------------------------------- signup --------------------------------- */

export const SignupRequestSchema = z
  .object({ name: NameSchema, email: EmailSchema, password: PasswordSchema })
  .strict();
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

/**
 * Always { verify_email: true } on success, whether or not the address was
 * already registered. An existing address gets a "someone tried to sign up"
 * email instead of a verification link, so the response cannot be used to
 * enumerate accounts.
 */
export const SignupResponseSchema = z.object({ verify_email: z.literal(true) }).strict();
export type SignupResponse = z.infer<typeof SignupResponseSchema>;

/* ----------------------------- password reset ----------------------------- */

export const ForgotPasswordRequestSchema = z.object({ email: EmailSchema }).strict();
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequestSchema>;

export const ResetPasswordRequestSchema = z
  .object({ token: OpaqueTokenSchema, password: PasswordSchema })
  .strict();
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

/* ------------------------------- mfa + email ------------------------------ */

export const MfaVerifyRequestSchema = z.object({ code: MfaCodeSchema }).strict();
export type MfaVerifyRequest = z.infer<typeof MfaVerifyRequestSchema>;

export const MfaVerifyResponseSchema = z.union([RedirectResponseSchema, WelcomeResponseSchema]);
export type MfaVerifyResponse = z.infer<typeof MfaVerifyResponseSchema>;

export const ResendVerificationRequestSchema = z.object({ email: EmailSchema }).strict();
export type ResendVerificationRequest = z.infer<typeof ResendVerificationRequestSchema>;

/* -------------------------------- logout ---------------------------------- */

/** POST /api/logout takes no body. Authority comes from the session cookie. */
export const LogoutRequestSchema = z.object({}).strict();
export type LogoutRequest = z.infer<typeof LogoutRequestSchema>;

/* -------------------------------- account --------------------------------- */

/** GET /api/me. Authority comes from the session cookie. */
export const MeResponseSchema = z
  .object({
    user: z
      .object({
        id: z.string(),
        email: z.string(),
        name: z.string(),
        email_verified: z.boolean(),
      })
      .strict(),
    security: z.object({ mfa_enabled: z.boolean() }).strict(),
    standing: StandingSchema,
    memberships: z.array(z.object({ org_id: z.string(), role: MembershipRoleSchema }).strict()),
  })
  .strict();
export type MeResponse = z.infer<typeof MeResponseSchema>;

/** The current password, re-entered to authorise a sensitive change. Not policy-checked. */
const CurrentPasswordSchema = z.string().min(1).max(PASSWORD_MAX_LENGTH);

export const UpdateProfileRequestSchema = z.object({ name: NameSchema }).strict();
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const ChangePasswordRequestSchema = z
  .object({ current_password: CurrentPasswordSchema, new_password: PasswordSchema })
  .strict();
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

/** Body for enabling or disabling two-step verification. */
export const ConfirmPasswordRequestSchema = z.object({ password: CurrentPasswordSchema }).strict();
export type ConfirmPasswordRequest = z.infer<typeof ConfirmPasswordRequestSchema>;

/** qr_code is an SVG data URI from the credential store; secret is for manual entry. */
export const MfaEnrollResponseSchema = z
  .object({ qr_code: z.string(), secret: z.string() })
  .strict();
export type MfaEnrollResponse = z.infer<typeof MfaEnrollResponseSchema>;

/** GET /api/me/devices. Browser details are raw; the dashboard formats them. */
export const DevicesResponseSchema = z
  .object({
    devices: z.array(
      z
        .object({
          id: z.string(),
          user_agent: z.string().nullable(),
          ip: z.string().nullable(),
          signed_in_at: z.string(),
          last_active_at: z.string(),
          current: z.boolean(),
          apps: z.array(z.string()),
        })
        .strict(),
    ),
  })
  .strict();
export type DevicesResponse = z.infer<typeof DevicesResponseSchema>;

export const ActivityResponseSchema = z
  .object({
    events: z.array(
      z
        .object({
          type: z.enum([
            "sign_in",
            "password_changed",
            "mfa_enabled",
            "mfa_disabled",
            "name_changed",
            "session_revoked",
          ]),
          user_agent: z.string().nullable(),
          ip: z.string().nullable(),
          at: z.string(),
        })
        .strict(),
    ),
  })
  .strict();
export type ActivityResponse = z.infer<typeof ActivityResponseSchema>;

/* -------------------------------- health ---------------------------------- */

export const HealthResponseSchema = z
  .object({
    status: z.enum(["ok", "degraded"]),
    version: z.string(),
    checks: z.record(z.enum(["ok", "fail"])),
  })
  .strict();
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
