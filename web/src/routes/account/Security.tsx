import { zodResolver } from "@hookform/resolvers/zod";
import { FormField, Skeleton } from "@tezzeract/ui";
import {
  History,
  KeyRound,
  LogIn,
  LogOut,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useApi } from "../../api/context";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  type AccountEvent,
  type MfaEnrollResponse,
} from "../../api/types";
import { useAccount, useReloadAccount } from "../../components/AccountLayout";
import { Alert } from "../../components/Alert";
import { Badge, Card, DriveButton, Modal, PageHeader } from "../../components/account/ui";
import { OtpInput } from "../../components/OtpInput";
import { PasswordInput } from "../../components/PasswordInput";
import { useSubmitError } from "../../components/useSubmitError";
import { describeUserAgent, formatDateTime, timeAgo } from "./describe";
import { InfoRow } from "./PersonalInfo";

/* -------------------------------- password -------------------------------- */

const ChangePasswordSchema = z
  .object({
    current: z.string().min(1, "Enter your current password."),
    next: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`)
      .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters.`),
    confirm: z.string(),
  })
  .refine((values) => values.next === values.confirm, {
    path: ["confirm"],
    message: "The passwords don't match.",
  });
type ChangePasswordValues = z.infer<typeof ChangePasswordSchema>;

function PasswordModal({ onClose }: { onClose: (changed: boolean) => void }): JSX.Element {
  const api = useApi();
  const submitError = useSubmitError();
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(ChangePasswordSchema),
    defaultValues: { current: "", next: "", confirm: "" },
  });

  const onSubmit = async (values: ChangePasswordValues): Promise<void> => {
    submitError.clear();
    try {
      await api.changePassword({ current_password: values.current, new_password: values.next });
      onClose(true);
    } catch (error) {
      submitError.setFromUnknown(error);
    }
  };

  return (
    <Modal
      title="Change password"
      description="You'll stay signed in here. Your other devices will be signed out."
      onClose={() => {
        onClose(false);
      }}
      footer={
        <>
          <DriveButton
            onClick={() => {
              onClose(false);
            }}
          >
            Cancel
          </DriveButton>
          <DriveButton tone="dark" type="submit" form="password-form" disabled={isSubmitting}>
            {isSubmitting ? "Changing…" : "Change password"}
          </DriveButton>
        </>
      }
    >
      <form
        id="password-form"
        noValidate
        onSubmit={(event) => {
          void handleSubmit(onSubmit)(event);
        }}
        className="space-y-4"
      >
        {submitError.error && <Alert variant="error">{submitError.error}</Alert>}
        <FormField label="Current password" required error={errors.current?.message}>
          <PasswordInput autoComplete="current-password" autoFocus {...register("current")} />
        </FormField>
        <FormField label="New password" required error={errors.next?.message}>
          <PasswordInput
            autoComplete="new-password"
            showStrength
            value={watch("next")}
            {...register("next")}
          />
        </FormField>
        <FormField label="Confirm new password" required error={errors.confirm?.message}>
          <PasswordInput autoComplete="new-password" {...register("confirm")} />
        </FormField>
      </form>
    </Modal>
  );
}

/* -------------------------- two-step verification ------------------------- */

const ConfirmSchema = z.object({ password: z.string().min(1, "Enter your password.") });
type ConfirmValues = z.infer<typeof ConfirmSchema>;

/** Asks for the current password before a two-step change. */
function ConfirmPasswordModal({
  title,
  submitLabel,
  pendingLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  title: string;
  submitLabel: string;
  pendingLabel: string;
  danger?: boolean;
  onConfirm: (password: string) => Promise<void>;
  onCancel: () => void;
}): JSX.Element {
  const submitError = useSubmitError();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ConfirmValues>({
    resolver: zodResolver(ConfirmSchema),
    defaultValues: { password: "" },
  });

  return (
    <Modal
      title={title}
      description="To keep your account safe, confirm it's you."
      onClose={onCancel}
      footer={
        <>
          <DriveButton onClick={onCancel}>Cancel</DriveButton>
          <DriveButton
            tone={danger ? "danger" : "dark"}
            type="submit"
            form="confirm-password-form"
            disabled={isSubmitting}
          >
            {isSubmitting ? pendingLabel : submitLabel}
          </DriveButton>
        </>
      }
    >
      <form
        id="confirm-password-form"
        noValidate
        onSubmit={(event) => {
          void handleSubmit(async ({ password }) => {
            submitError.clear();
            try {
              await onConfirm(password);
            } catch (error) {
              submitError.setFromUnknown(error);
            }
          })(event);
        }}
        className="space-y-4"
      >
        {submitError.error && <Alert variant="error">{submitError.error}</Alert>}
        <FormField label="Password" required error={errors.password?.message}>
          <PasswordInput autoComplete="current-password" autoFocus {...register("password")} />
        </FormField>
      </form>
    </Modal>
  );
}

function EnrollModal({
  enrollment,
  onVerified,
  onCancel,
}: {
  enrollment: MfaEnrollResponse;
  onVerified: () => Promise<void>;
  onCancel: () => void;
}): JSX.Element {
  const api = useApi();
  const submitError = useSubmitError();
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);

  const verify = async (value: string): Promise<void> => {
    if (pending) return;
    submitError.clear();
    setPending(true);
    try {
      await api.verifyMfaEnrollment({ code: value });
      await onVerified();
    } catch (error) {
      submitError.setFromUnknown(error);
      setCode("");
      setPending(false);
    }
  };

  return (
    <Modal
      title="Set up your authenticator"
      onClose={onCancel}
      footer={
        <>
          <DriveButton onClick={onCancel}>Cancel</DriveButton>
          <DriveButton
            tone="dark"
            type="submit"
            form="enroll-form"
            disabled={pending || code.length !== 6}
          >
            {pending ? "Verifying…" : "Turn on"}
          </DriveButton>
        </>
      }
    >
      <div className="space-y-4">
        <ol className="list-decimal space-y-1 pl-5 text-[13px] text-[var(--tz-ink-soft)]">
          <li>Open an authenticator app, such as Google Authenticator or 1Password.</li>
          <li>Scan this QR code, or enter the key below.</li>
          <li>Enter the 6-digit code the app shows.</li>
        </ol>
        <div className="flex items-center gap-4 rounded-xl bg-[var(--tz-gray-soft)] p-3">
          <img
            src={enrollment.qr_code}
            alt="QR code for your authenticator app"
            className="h-32 w-32 shrink-0 rounded-lg bg-white p-1.5"
          />
          <div className="min-w-0 text-[12.5px]">
            <p className="font-bold text-[var(--tz-gray)]">Setup key</p>
            <code className="break-all font-mono text-[var(--tz-text)]">{enrollment.secret}</code>
          </div>
        </div>
        <form
          id="enroll-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void verify(code);
          }}
          className="space-y-3"
        >
          {submitError.error && <Alert variant="error">{submitError.error}</Alert>}
          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={(value) => {
              void verify(value);
            }}
            disabled={pending}
            invalid={Boolean(submitError.error)}
          />
        </form>
      </div>
    </Modal>
  );
}

type Dialog = "none" | "password" | "confirm-enable" | "scan" | "confirm-disable";

/* -------------------------------- activity -------------------------------- */

const EVENT_LABELS: Record<AccountEvent["type"], { label: string; icon: LucideIcon }> = {
  sign_in: { label: "Signed in", icon: LogIn },
  password_changed: { label: "Password changed", icon: KeyRound },
  mfa_enabled: { label: "Two-step verification turned on", icon: ShieldCheck },
  mfa_disabled: { label: "Two-step verification turned off", icon: ShieldOff },
  name_changed: { label: "Name changed", icon: UserRound },
  session_revoked: { label: "Signed out a device", icon: LogOut },
};

function ActivityCard(): JSX.Element {
  const api = useApi();
  const [events, setEvents] = useState<AccountEvent[] | undefined>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .getActivity()
      .then((next) => {
        if (live) setEvents(next);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [api]);

  return (
    <Card
      icon={History}
      title="Recent security activity"
      description="Sign-ins and changes to your account. Anything you don't recognise? Change your password."
    >
      {failed ? (
        <Alert variant="error">We couldn't load your activity.</Alert>
      ) : !events ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : events.length === 0 ? (
        <p className="text-[13px] text-[var(--tz-gray)]">No activity yet.</p>
      ) : (
        <ul aria-label="Security activity">
          {events.map((event, index) => {
            const { label, icon: Icon } = EVENT_LABELS[event.type];
            const { browser, os } = describeUserAgent(event.user_agent);
            return (
              <li
                key={`${event.at}-${index}`}
                className="flex items-center gap-3 border-b border-[var(--tz-gray-line)] py-3 last:border-0"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--tz-gray-soft)] text-[var(--tz-ink-soft)]">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold text-[var(--tz-text)]">{label}</div>
                  <div className="truncate text-[12px] text-[var(--tz-gray)]">
                    {browser} on {os}
                    {event.ip && ` · ${event.ip}`}
                  </div>
                </div>
                <time
                  dateTime={event.at}
                  title={formatDateTime(event.at)}
                  className="shrink-0 text-[12px] text-[var(--tz-gray)]"
                >
                  {timeAgo(event.at)}
                </time>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ---------------------------------- page ---------------------------------- */

export function Security(): JSX.Element {
  const api = useApi();
  const reload = useReloadAccount();
  const { security } = useAccount();
  const [dialog, setDialog] = useState<Dialog>("none");
  const [enrollment, setEnrollment] = useState<MfaEnrollResponse | undefined>();
  const [message, setMessage] = useState<string | undefined>();
  const [activityVersion, setActivityVersion] = useState(0);

  const close = (): void => {
    setEnrollment(undefined);
    setDialog("none");
  };

  const finish = (text: string): void => {
    close();
    setMessage(text);
    setActivityVersion((version) => version + 1);
  };

  const open = (next: Dialog): void => {
    setMessage(undefined);
    setDialog(next);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Security" subtitle="Keep your Tezzeract account safe." />
      {message && <Alert variant="success">{message}</Alert>}

      <Card icon={ShieldCheck} title="How you sign in">
        <dl>
          <InfoRow
            label="Password"
            action={
              <DriveButton
                onClick={() => {
                  open("password");
                }}
              >
                Change password
              </DriveButton>
            }
          >
            <span className="tracking-[0.2em] text-[var(--tz-ink-soft)]">••••••••</span>
          </InfoRow>
          <InfoRow
            label="Two-step verification"
            action={
              <DriveButton
                tone={security.mfa_enabled ? "default" : "dark"}
                onClick={() => {
                  open(security.mfa_enabled ? "confirm-disable" : "confirm-enable");
                }}
              >
                {security.mfa_enabled ? "Turn off" : "Turn on"}
              </DriveButton>
            }
          >
            <Smartphone className="h-4 w-4 text-[var(--tz-gray)]" />
            <span>Authenticator app</span>
            <Badge tone={security.mfa_enabled ? "success" : "neutral"}>
              {security.mfa_enabled ? "On" : "Off"}
            </Badge>
          </InfoRow>
        </dl>
      </Card>

      <ActivityCard key={activityVersion} />

      {dialog === "password" && (
        <PasswordModal
          onClose={(changed) => {
            if (changed)
              finish("Your password has been changed. Your other devices were signed out.");
            else close();
          }}
        />
      )}

      {dialog === "confirm-enable" && (
        <ConfirmPasswordModal
          title="Turn on two-step verification"
          submitLabel="Continue"
          pendingLabel="Checking…"
          onCancel={close}
          onConfirm={async (password) => {
            setEnrollment(await api.beginMfaEnrollment({ password }));
            setDialog("scan");
          }}
        />
      )}

      {dialog === "scan" && enrollment && (
        <EnrollModal
          enrollment={enrollment}
          onCancel={close}
          onVerified={async () => {
            await reload();
            finish("Two-step verification is on. You'll be asked for a code when you sign in.");
          }}
        />
      )}

      {dialog === "confirm-disable" && (
        <ConfirmPasswordModal
          title="Turn off two-step verification"
          submitLabel="Turn off"
          pendingLabel="Turning off…"
          danger
          onCancel={close}
          onConfirm={async (password) => {
            await api.disableMfa({ password });
            await reload();
            finish("Two-step verification is off.");
          }}
        />
      )}
    </div>
  );
}
