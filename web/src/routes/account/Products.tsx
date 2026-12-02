import { ArrowUpRight, Building2, LayoutGrid } from "lucide-react";
import { useAccount } from "../../components/AccountLayout";
import { Badge, Card, PageHeader } from "../../components/account/ui";

const PRODUCTS = [
  { name: "Tezzeract", url: "https://app.tezzeract.com/" },
  { name: "Tezzeract Talk", url: "https://talk.tezzeract.com/" },
  { name: "Tezzeract Drive", url: "https://drive.tezzeract.com/" },
  { name: "Contelli", url: "https://contelli.co/" },
] as const;

export function Products(): JSX.Element {
  const { memberships } = useAccount();

  return (
    <div className="space-y-5">
      <PageHeader title="Products" subtitle="One account signs you in to all of them." />

      <Card icon={LayoutGrid} title="Tezzeract products">
        <ul className="grid gap-2.5 sm:grid-cols-2">
          {PRODUCTS.map((product) => (
            <li key={product.url}>
              <a
                href={product.url}
                className="group flex items-center gap-3 rounded-xl border border-[var(--tz-gray-line)] px-3.5 py-3 transition-colors hover:bg-[var(--tz-gray-soft)]"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[9px] bg-gradient-primary">
                  <img src="/images/logo.webp" alt="" className="h-5 w-5 object-contain" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-bold text-[var(--tz-text)]">
                    {product.name}
                  </span>
                  <span className="block text-[12px] text-[var(--tz-gray)]">
                    {new URL(product.url).host}
                  </span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-[var(--tz-gray)] group-hover:text-[var(--tz-text)]" />
              </a>
            </li>
          ))}
        </ul>
      </Card>

      <Card icon={Building2} title="Organisations" description="Organisations you're a member of.">
        {memberships.length === 0 ? (
          <p className="text-[13px] text-[var(--tz-gray)]">
            You're not a member of any organisation yet.
          </p>
        ) : (
          <ul>
            {memberships.map((membership) => (
              <li
                key={membership.org_id}
                className="flex items-center justify-between gap-3 border-b border-[var(--tz-gray-line)] py-3 text-[13px] last:border-0"
              >
                <span className="truncate font-mono text-[var(--tz-ink-soft)]">
                  {membership.org_id}
                </span>
                <Badge tone="info">
                  <span className="capitalize">{membership.role}</span>
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
