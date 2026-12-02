import { Skeleton } from "@tezzeract/ui";
import { LogOut, Monitor, Smartphone, Tablet, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useApi } from "../../api/context";
import type { Device } from "../../api/types";
import { Alert } from "../../components/Alert";
import { Badge, Card, DriveButton, Modal, PageHeader } from "../../components/account/ui";
import { useSubmitError } from "../../components/useSubmitError";
import { describeUserAgent, formatDateTime, timeAgo, type DeviceKind } from "./describe";

const KIND_ICONS: Record<DeviceKind, LucideIcon> = {
  desktop: Monitor,
  phone: Smartphone,
  tablet: Tablet,
};

/** What a confirmation is about to do: one device, or every device but this one. */
type Pending = { kind: "one"; device: Device } | { kind: "others" };

function deviceName(device: Device): string {
  const { browser, os } = describeUserAgent(device.user_agent);
  return `${browser} on ${os}`;
}

function DeviceRow({ device, onSignOut }: { device: Device; onSignOut: () => void }): JSX.Element {
  const Icon = KIND_ICONS[describeUserAgent(device.user_agent).kind];
  return (
    <li className="flex items-center gap-3.5 border-b border-[var(--tz-gray-line)] py-3.5 last:border-0">
      <span
        className={
          device.current
            ? "flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--tz-blue-soft)] text-[var(--tz-primary)]"
            : "flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--tz-gray-soft)] text-[var(--tz-ink-soft)]"
        }
      >
        <Icon className="h-[19px] w-[19px]" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-bold text-[var(--tz-text)]">{deviceName(device)}</span>
          {device.current && <Badge tone="info">This device</Badge>}
        </div>
        <div className="text-[12px] text-[var(--tz-gray)]">
          {device.current ? (
            "Active now"
          ) : (
            <time dateTime={device.last_active_at} title={formatDateTime(device.last_active_at)}>
              Last active {timeAgo(device.last_active_at).toLowerCase()}
            </time>
          )}
          {device.ip && ` · ${device.ip}`}
          {` · Signed in ${formatDateTime(device.signed_in_at)}`}
        </div>
        {device.apps.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {device.apps.map((app) => (
              <Badge key={app}>{app}</Badge>
            ))}
          </div>
        )}
      </div>
      {!device.current && (
        <DriveButton onClick={onSignOut} aria-label={`Sign out ${deviceName(device)}`}>
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </DriveButton>
      )}
    </li>
  );
}

function ConfirmModal({
  pending,
  onCancel,
  onDone,
}: {
  pending: Pending;
  onCancel: () => void;
  onDone: () => Promise<void>;
}): JSX.Element {
  const api = useApi();
  const submitError = useSubmitError();
  const [working, setWorking] = useState(false);

  const confirm = async (): Promise<void> => {
    submitError.clear();
    setWorking(true);
    try {
      if (pending.kind === "one") await api.revokeDevice(pending.device.id);
      else await api.revokeOtherDevices();
      await onDone();
    } catch (error) {
      submitError.setFromUnknown(error);
      setWorking(false);
    }
  };

  return (
    <Modal
      title={
        pending.kind === "one"
          ? `Sign out ${deviceName(pending.device)}?`
          : "Sign out of all other devices?"
      }
      onClose={onCancel}
      footer={
        <>
          <DriveButton onClick={onCancel}>Cancel</DriveButton>
          <DriveButton
            tone="danger"
            disabled={working}
            onClick={() => {
              void confirm();
            }}
          >
            {working ? "Signing out…" : "Sign out"}
          </DriveButton>
        </>
      }
    >
      {submitError.error && (
        <Alert variant="error" className="mb-3">
          {submitError.error}
        </Alert>
      )}
      <p className="text-[13px] text-[var(--tz-ink-soft)]">
        {pending.kind === "one"
          ? "This device will need to sign in again to use Tezzeract."
          : "Every device except this one will need to sign in again to use Tezzeract."}{" "}
        Apps that are open may keep working for a few minutes.
      </p>
    </Modal>
  );
}

export function Devices(): JSX.Element {
  const api = useApi();
  const [devices, setDevices] = useState<Device[] | undefined>();
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<Pending | undefined>();
  const [message, setMessage] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      setDevices(await api.getDevices());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const others = devices?.filter((device) => !device.current) ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Devices"
        subtitle="Where your Tezzeract account is signed in."
        actions={
          others.length > 0 && (
            <DriveButton
              onClick={() => {
                setMessage(undefined);
                setPending({ kind: "others" });
              }}
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out of all other devices
            </DriveButton>
          )
        }
      />
      {message && <Alert variant="success">{message}</Alert>}

      <Card
        icon={Monitor}
        title="Where you're signed in"
        description="Don't recognise a device? Sign it out and change your password."
      >
        {failed ? (
          <Alert variant="error">We couldn't load your devices. Please refresh the page.</Alert>
        ) : !devices ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : devices.length === 0 ? (
          <p className="text-[13px] text-[var(--tz-gray)]">No devices to show yet.</p>
        ) : (
          <ul aria-label="Devices">
            {devices.map((device) => (
              <DeviceRow
                key={device.id}
                device={device}
                onSignOut={() => {
                  setMessage(undefined);
                  setPending({ kind: "one", device });
                }}
              />
            ))}
          </ul>
        )}
      </Card>

      {pending && (
        <ConfirmModal
          pending={pending}
          onCancel={() => {
            setPending(undefined);
          }}
          onDone={async () => {
            setMessage(
              pending.kind === "one"
                ? `Signed out ${deviceName(pending.device)}.`
                : "Signed out of all other devices.",
            );
            setPending(undefined);
            await load();
          }}
        />
      )}
    </div>
  );
}
