import { cn } from "@tezzeract/ui";
import {
  Building2,
  House,
  Lock,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useOutletContext } from "react-router-dom";
import { ApiError } from "../api/types";
import type { MeResponse } from "../api/types";
import { useApi } from "../api/context";
import { Alert } from "./Alert";
import { Avatar } from "./account/ui";

/**
 * The frame for every signed-in page on accounts.tezzeract.com, laid out like
 * Tezzeract Drive: a white sidebar on the brand page gradient, and a white
 * content area.
 *
 * Loads the account once and hands it to the page through the outlet context.
 * The shell stays unmounted until that check finishes, so a signed-out visit
 * never paints the dashboard on its way to sign-in. Without a session it
 * starts the dashboard's own sign-in, which comes back to the same path
 * through /account/callback.
 */

/** Product grid. Production: https://accounts.tezzeract.com/home */
export const HOME_PATH = "/home";

export const ACCOUNT_NAV = [
  { to: HOME_PATH, label: "Home", icon: House },
  { to: "/personal-info", label: "Personal info", icon: UserRound },
  { to: "/security", label: "Security", icon: ShieldCheck },
  { to: "/devices", label: "Devices", icon: MonitorSmartphone },
  { to: "/organisations", label: "Organisations", icon: Building2 },
  { to: "/data-privacy", label: "Data & privacy", icon: Lock },
] as const;

interface AccountContext {
  account: MeResponse;
  /** Re-read the account after a change, so every page shows the new state. */
  reload: () => Promise<void>;
}

export function useAccount(): MeResponse {
  return useOutletContext<AccountContext>().account;
}

export function useReloadAccount(): () => Promise<void> {
  return useOutletContext<AccountContext>().reload;
}

const NAV_ITEM =
  "flex w-full items-center gap-[11px] whitespace-nowrap rounded-[9px] px-2.5 py-2 text-left text-[13.5px] font-medium text-[var(--tz-ink-soft)] transition-colors hover:bg-[var(--tz-gray-soft)] hover:text-[var(--tz-text)]";

function Brand(): JSX.Element {
  return (
    <Link to={HOME_PATH} className="flex min-w-0 items-center gap-2 px-1">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-gradient-primary">
        <img src="/images/logo.webp" alt="" className="h-5 w-5 object-contain" />
      </span>
      <span className="truncate text-[15.5px] font-normal tracking-tight text-[var(--tz-text)]">
        Tezzeract Accounts
      </span>
    </Link>
  );
}

function NavItems(): JSX.Element {
  return (
    <>
      {ACCOUNT_NAV.map(({ to, label, icon: Icon }) => (
        <li key={to}>
          <NavLink
            to={to}
            end={to === HOME_PATH}
            className={({ isActive }) =>
              cn(NAV_ITEM, isActive && "bg-[var(--tz-gray-soft)] text-[var(--tz-text)]")
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={cn(
                    "h-[17px] w-[17px] shrink-0",
                    isActive ? "text-[var(--tz-text)]" : "text-[var(--tz-gray)]",
                  )}
                />
                <span className="truncate">{label}</span>
              </>
            )}
          </NavLink>
        </li>
      ))}
    </>
  );
}

export function AccountLayout(): JSX.Element {
  const api = useApi();
  const location = useLocation();
  const [account, setAccount] = useState<MeResponse | undefined>();
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    setAccount(await api.getMe());
  }, [api]);

  useEffect(() => {
    const controller = new AbortController();
    api
      .getMe(controller.signal)
      .then(setAccount)
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.code === "unauthenticated") {
          const returnTo = `${location.pathname}${location.search}`;
          window.location.assign(`/api/account/signin?return_to=${encodeURIComponent(returnTo)}`);
          return;
        }
        setFailed(true);
      });
    return () => {
      controller.abort();
    };
    // Loaded once per visit; switching pages reuses the same account.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  // The provider session can end elsewhere (e.g. another product's /end_session),
  // so an open tab re-checks it whenever it regains attention.
  const signedIn = account !== undefined;
  useEffect(() => {
    if (!signedIn) return;
    let checking = false;
    const recheck = (): void => {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      api
        .getMe()
        .then(setAccount)
        .catch((error: unknown) => {
          if (error instanceof ApiError && error.code === "unauthenticated") {
            window.location.assign("/login");
          }
        })
        .finally(() => {
          checking = false;
        });
    };
    const interval = window.setInterval(recheck, 60_000);
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("focus", recheck);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("focus", recheck);
    };
  }, [api, signedIn]);

  // Child routes (including the / → /home redirect) render through the outlet.
  // Holding them back keeps a signed-out / from flashing the dashboard or
  // rewriting the URL before sign-in starts.
  if (!account) {
    if (!failed) return <div className="min-h-dvh bg-white" aria-busy="true" />;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-white px-6">
        <Alert variant="error">We couldn't load your account. Please refresh the page.</Alert>
      </div>
    );
  }

  return (
    <div className="tz-account flex min-h-dvh flex-col md:h-dvh md:flex-row md:overflow-hidden">
      <aside className="hidden w-[236px] shrink-0 flex-col border-r border-[var(--tz-gray-line)] bg-white px-3.5 py-5 md:flex">
        <div className="mb-4">
          <Brand />
        </div>

        <nav aria-label="Account" className="min-h-0 flex-1 overflow-y-auto">
          <ul className="flex flex-col gap-0.5">
            <NavItems />
          </ul>
        </nav>

        <div className="mt-2 border-t border-[var(--tz-gray-line)] pt-2">
          <Link to="/logout" className={NAV_ITEM}>
            <LogOut className="h-[17px] w-[17px] shrink-0 text-[var(--tz-gray)]" />
            <span>Sign out</span>
          </Link>
        </div>

        <div className="mt-2.5 flex items-center gap-2.5 border-t border-[var(--tz-gray-line)] pb-1 pt-3.5">
          <Avatar name={account.user.name} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12.5px] font-bold text-[var(--tz-text)]">
              {account.user.name}
            </div>
            <div className="truncate text-[11.5px] text-[var(--tz-gray)]">{account.user.email}</div>
          </div>
        </div>
      </aside>

      {/* Below md the sidebar collapses into a header with scrolling tabs. */}
      <header className="border-b border-[var(--tz-gray-line)] bg-white px-3.5 pt-4 md:hidden">
        <div className="flex items-center justify-between gap-3">
          <Brand />
          <Link to="/logout" className="drive-btn">
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Link>
        </div>
        <nav aria-label="Account sections" className="-mx-3.5 mt-3 overflow-x-auto px-3.5 pb-2">
          <ul className="flex gap-0.5">
            <NavItems />
          </ul>
        </nav>
      </header>

      <main className="min-w-0 flex-1 overflow-y-auto bg-white">
        <div className="mx-auto max-w-4xl px-5 py-7 md:px-8">
          <div key={location.pathname} className="tz-enter">
            <Outlet context={{ account, reload } satisfies AccountContext} />
          </div>
        </div>
      </main>
    </div>
  );
}
