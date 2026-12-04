import { cn } from "@tezzeract/ui";
import { X, type LucideIcon } from "lucide-react";
import { useEffect, useId } from "react";
import { createPortal } from "react-dom";

/*
 * Building blocks for the account dashboard, matching Tezzeract Drive:
 * the .drive-btn buttons, rounded-xl cards with a hairline border, and
 * Drive's Modal layout (header, body, right-aligned footer).
 */

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}): JSX.Element {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[25px] font-normal tracking-tight text-[var(--tz-text)]">{title}</h1>
        {subtitle && <p className="text-[13px] text-[var(--tz-gray)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({
  title,
  description,
  icon: Icon,
  actions,
  children,
  className,
}: {
  title?: string;
  description?: string;
  icon?: LucideIcon;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}): JSX.Element {
  return (
    <section
      className={cn(
        "rounded-xl border border-[var(--tz-gray-line)] bg-white shadow-brand-sm",
        className,
      )}
    >
      {title && (
        <div
          className={cn(
            "flex justify-between gap-4 px-5 pt-5",
            children ? "items-start" : "items-center pb-5",
          )}
        >
          <div className="flex min-w-0 items-start gap-3">
            {Icon && (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--tz-blue-soft)] text-[var(--tz-primary)]">
                <Icon className="h-[18px] w-[18px]" />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="text-[15px] font-normal text-[var(--tz-text)]">{title}</h2>
              {description && (
                <p className="mt-0.5 text-[13px] text-[var(--tz-ink-soft)]">{description}</p>
              )}
            </div>
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      {children && <div className={cn("px-5 pb-5", title ? "pt-4" : "pt-5")}>{children}</div>}
    </section>
  );
}

type BadgeTone = "neutral" | "success" | "warning" | "info";

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: "bg-[var(--tz-gray-soft)] text-[#5b6270]",
  success: "bg-emerald-50 text-emerald-700",
  warning: "bg-amber-50 text-amber-700",
  info: "bg-[var(--tz-blue-soft)] text-[var(--tz-primary)]",
};

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: BadgeTone;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-bold",
        BADGE_TONES[tone],
      )}
    >
      {children}
    </span>
  );
}

type ButtonTone = "default" | "dark" | "danger";

export function DriveButton({
  tone = "default",
  className,
  type = "button",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: ButtonTone }): JSX.Element {
  return (
    <button
      type={type}
      className={cn(
        "drive-btn",
        tone === "dark" && "drive-btn-dark",
        tone === "danger" && "drive-btn-danger",
        className,
      )}
      {...props}
    />
  );
}

/** Drive's modal: dimmed backdrop, white panel, header / body / footer. */
export function Modal({
  title,
  description,
  onClose,
  footer,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children?: React.ReactNode;
}): JSX.Element {
  const titleId = useId();

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // Portalled: an animated ancestor's transform would otherwise confine `fixed` to it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        className="tz-backdrop-enter absolute inset-0 bg-black/40"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="tz-dialog-enter relative flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col rounded-xl border border-gray-200 bg-white shadow-brand-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-[var(--tz-text)]">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-[13px] text-[var(--tz-ink-soft)]">{description}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--tz-gray)] hover:bg-[var(--tz-gray-soft)] hover:text-[var(--tz-text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children && <div className="overflow-y-auto px-6 py-5">{children}</div>}
        {footer && (
          <div className="flex justify-end gap-2 border-t border-gray-200 px-6 py-4">{footer}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return letters.map((part) => part?.[0]?.toUpperCase() ?? "").join("") || "?";
}

export function Avatar({ name, size = "sm" }: { name: string; size?: "sm" | "lg" }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-gradient-primary font-bold text-white",
        size === "sm" ? "h-8 w-8 text-xs" : "h-20 w-20 text-2xl",
      )}
    >
      {initials(name)}
    </span>
  );
}
