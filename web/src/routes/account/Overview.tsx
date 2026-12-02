import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { ACCOUNT_NAV, useAccount } from "../../components/AccountLayout";
import { Avatar, Badge } from "../../components/account/ui";

const SUMMARIES: Record<Exclude<(typeof ACCOUNT_NAV)[number]["to"], "/">, string> = {
  "/personal-info": "Your name and email address.",
  "/security": "Password, two-step verification and recent activity.",
  "/devices": "Where you're signed in, and signing out remotely.",
  "/products": "The Tezzeract products and organisations you belong to.",
  "/data-privacy": "Download your data or delete your account.",
};

export function Overview(): JSX.Element {
  const { user, security } = useAccount();

  return (
    <div>
      <div className="mb-8 flex flex-col items-center gap-3 rounded-xl border border-[var(--tz-gray-line)] bg-[image:var(--tz-page-gradient)] px-6 py-8 text-center shadow-brand-sm">
        <Avatar name={user.name} size="lg" />
        <h1 className="text-[25px] font-normal tracking-tight text-[var(--tz-text)]">
          Welcome, {user.name}
        </h1>
        <p className="text-[13px] text-[var(--tz-ink-soft)]">
          Manage your info, security and products across Tezzeract.
        </p>
        {!security.mfa_enabled && (
          <Link to="/security">
            <Badge tone="warning">Turn on two-step verification to protect your account</Badge>
          </Link>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {ACCOUNT_NAV.flatMap((item) => (item.to === "/" ? [] : [{ ...item, to: item.to }])).map(
          ({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              className="group flex items-center gap-3.5 rounded-xl border border-[var(--tz-gray-line)] bg-white p-4 shadow-brand-sm transition-colors hover:bg-[var(--tz-gray-soft)]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--tz-blue-soft)] text-[var(--tz-primary)]">
                <Icon className="h-[19px] w-[19px]" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-bold text-[var(--tz-text)]">{label}</span>
                <span className="block text-[12.5px] text-[var(--tz-ink-soft)]">
                  {SUMMARIES[to]}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--tz-gray)] transition-transform group-hover:translate-x-0.5" />
            </Link>
          ),
        )}
      </div>
    </div>
  );
}
