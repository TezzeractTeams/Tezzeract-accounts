import { ArrowUpRight, ShieldAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { useAccount } from "../../components/AccountLayout";
import { Avatar } from "../../components/account/ui";

const PRODUCTS = [
  {
    name: "Tezzeract",
    url: "https://app.tezzeract.com/",
    logo: "/brand/tezzeract.svg",
    description: "Plan, run and track your team's work in one place.",
  },
  {
    name: "Tezzeract Talk",
    url: "https://talk.tezzeract.com/",
    logo: "/brand/talk.svg",
    description: "Chat, calls and channels for everyone you work with.",
  },
  {
    name: "Tezzeract Drive",
    url: "https://drive.tezzeract.com/",
    logo: "/images/logo.webp",
    description: "Store, share and collaborate on files securely.",
  },
  {
    name: "Contelli",
    url: "https://contelli.co/",
    logo: "/brand/contelli.svg",
    description: "Create, schedule and publish content faster.",
  },
] as const;

export function Overview(): JSX.Element {
  const { user, security } = useAccount();
  const firstName = user.name.split(" ")[0] || user.name;

  return (
    <div>
      <div className="mb-6 flex items-center gap-4">
        <Avatar name={user.name} />
        <div className="min-w-0">
          <h1 className="text-[22px] font-normal tracking-tight text-[var(--tz-text)]">
            Welcome, {firstName}
          </h1>
          <p className="text-[13px] text-[var(--tz-ink-soft)]">
            One account signs you in to every Tezzeract product.
          </p>
        </div>
      </div>

      {!security.mfa_enabled && (
        <Link
          to="/security"
          className="mb-6 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800 transition-colors hover:bg-amber-100"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="flex-1">Turn on two-step verification to protect your account.</span>
          <span className="font-bold">Set up</span>
        </Link>
      )}

      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-[17px] font-normal text-[var(--tz-text)]">Your products</h2>
        <span className="text-[12.5px] text-[var(--tz-gray)]">{PRODUCTS.length} available</span>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2">
        {PRODUCTS.map((product) => (
          <li key={product.url}>
            <a
              href={product.url}
              className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-[var(--tz-gray-line)] bg-white p-5 shadow-brand-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--tz-primary)]/30 hover:shadow-brand-xl"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-[image:var(--tz-page-gradient)] opacity-70"
              />
              <span className="relative flex items-start justify-between gap-3">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--tz-gray-line)] bg-white shadow-brand-sm">
                  <img src={product.logo} alt="" className="h-8 w-8 object-contain" />
                </span>
                <ArrowUpRight className="h-5 w-5 text-[var(--tz-gray)] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[var(--tz-text)]" />
              </span>
              <span className="relative mt-4 block text-[16px] font-bold text-[var(--tz-text)]">
                {product.name}
              </span>
              <span className="relative mt-1 block flex-1 text-[13px] leading-relaxed text-[var(--tz-ink-soft)]">
                {product.description}
              </span>
              <span className="relative mt-4 flex items-center justify-between border-t border-[var(--tz-gray-line)] pt-3 text-[12.5px]">
                <span className="text-[var(--tz-gray)]">{new URL(product.url).host}</span>
                <span className="font-bold text-[var(--tz-primary)]">Open</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
