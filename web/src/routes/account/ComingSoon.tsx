import { Download, Trash2 } from "lucide-react";
import { Badge, Card, PageHeader } from "../../components/account/ui";

/** Data & privacy has no endpoints yet. Says so rather than faking controls. */
export function DataPrivacy(): JSX.Element {
  return (
    <div className="space-y-5">
      <PageHeader title="Data & privacy" subtitle="Your data, and what happens to it." />
      <Card
        icon={Download}
        title="Download your data"
        description="Get a copy of your Tezzeract account data."
        actions={<Badge>Coming soon</Badge>}
      />
      <Card
        icon={Trash2}
        title="Delete your account"
        description="Permanently delete your Tezzeract account."
        actions={<Badge>Coming soon</Badge>}
      />
    </div>
  );
}
