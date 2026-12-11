import type { ReactNode } from "react";
import { useClientConfig } from "../theme/ClientConfigProvider";

/**
 * Signed-out accounts sign-in.
 *
 * Two columns inside a small page inset: a Tezzeract gradient on the left,
 * the form on the right with about 40px of padding and no nested card.
 * Every product signs in here. Drive, Talk, and the rest keep their
 * client_id on the URL; the screen does not change.
 */
export function AccountsLoginLayout({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}): JSX.Element {
  const { config } = useClientConfig();

  return (
    <div className="tz-account flex min-h-dvh overflow-x-hidden p-3 sm:p-4">
      <div
        data-testid="accounts-login"
        className="flex min-h-[calc(100dvh-1.5rem)] w-full min-w-0 flex-col rounded-[1.25rem] bg-white p-3 shadow-brand-xl sm:min-h-[calc(100dvh-2rem)] sm:p-4 md:flex-row"
      >
        <aside className="relative flex flex-col justify-between overflow-hidden rounded-[1.25rem] px-8 py-8 text-white sm:px-10 sm:py-10 md:w-[46%] md:px-12 md:py-12">
          <div
            className="absolute inset-0"
            aria-hidden="true"
            style={{
              background:
                "radial-gradient(90% 70% at 12% 8%, #20C8F9 0%, transparent 55%), radial-gradient(80% 70% at 90% 100%, #00378A 0%, transparent 52%), linear-gradient(165deg, #009BE9 0%, #00378A 100%)",
            }}
          />
          <div className="relative flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-white">
              <img src={config.logoUrl} alt="" className="h-6 w-6 object-contain" />
            </span>
            <span className="text-sm font-medium tracking-tight text-white/90">Tezzeract</span>
          </div>
          <div className="relative mt-8 md:mt-0">
            <p className="text-sm text-white/80">One account</p>
            <p className="mt-2 max-w-sm text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              Sign in once, use it everywhere.
            </p>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 items-center justify-center px-6 py-8 sm:px-10 sm:py-10">
          <div className="w-full min-w-0 max-w-[26rem]">
            <h1 className="text-center text-2xl font-semibold tracking-tight text-[var(--tz-text)]">
              {title}
            </h1>
            {description && (
              <p className="mt-1.5 text-center text-sm text-[var(--tz-ink-soft)]">{description}</p>
            )}
            <div className="mt-6">{children}</div>
            {footer && (
              <div className="mt-5 text-center text-sm text-[var(--tz-ink-soft)]">{footer}</div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
