import { FormField, Input } from "@tezzeract/ui";
import { Building2, ChevronRight, Plus, Users } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Badge, DriveButton, Modal, PageHeader } from "../../components/account/ui";
import { myRole, orgActions, useOrganisations } from "./organisationMocks";

const NAME_MAX = 100;

function CreateOrganisationModal({ onClose }: { onClose: () => void }): JSX.Element {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();

  const submit = (): void => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a name.");
      return;
    }
    if (trimmed.length > NAME_MAX) {
      setError(`Use at most ${NAME_MAX} characters.`);
      return;
    }
    navigate(`/organisations/${orgActions.create(trimmed)}`);
  };

  return (
    <Modal
      title="Create organisation"
      description="You'll be its owner, and can invite people once it's created."
      onClose={onClose}
      footer={
        <>
          <DriveButton onClick={onClose}>Cancel</DriveButton>
          <DriveButton tone="dark" type="submit" form="create-org-form">
            Create
          </DriveButton>
        </>
      }
    >
      <form
        id="create-org-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <FormField label="Name" required error={error}>
          <Input
            autoFocus
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError(undefined);
            }}
          />
        </FormField>
      </form>
    </Modal>
  );
}

export function Organisations(): JSX.Element {
  const orgs = useOrganisations();
  const [creating, setCreating] = useState(false);

  return (
    <div>
      <PageHeader
        title="Organisations"
        subtitle="Organisations you belong to. What you can change depends on your role in each."
        actions={
          <DriveButton
            tone="dark"
            onClick={() => {
              setCreating(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Create organisation
          </DriveButton>
        }
      />

      {orgs.length === 0 ? (
        <p className="rounded-xl border border-[var(--tz-gray-line)] px-5 py-4 text-[13px] text-[var(--tz-gray)] shadow-brand-sm">
          You're not a member of any organisation yet.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {orgs.map((org) => {
            const role = myRole(org);
            return (
              <li key={org.id}>
                <Link
                  to={`/organisations/${org.id}`}
                  className="group flex items-center gap-3.5 rounded-xl border border-[var(--tz-gray-line)] bg-white p-4 shadow-brand-sm transition-colors hover:bg-[var(--tz-gray-soft)]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-[var(--tz-blue-soft)] text-[var(--tz-primary)]">
                    <Building2 className="h-[19px] w-[19px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-bold text-[var(--tz-text)]">
                      {org.name}
                    </span>
                    <span className="flex items-center gap-1 text-[12.5px] text-[var(--tz-ink-soft)]">
                      <Users className="h-3.5 w-3.5" />
                      {org.members.length} {org.members.length === 1 ? "member" : "members"}
                    </span>
                  </span>
                  {role && (
                    <Badge tone={role === "owner" || role === "admin" ? "info" : "neutral"}>
                      <span className="capitalize">{role}</span>
                    </Badge>
                  )}
                  <ChevronRight className="h-4 w-4 shrink-0 text-[var(--tz-gray)] transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {creating && (
        <CreateOrganisationModal
          onClose={() => {
            setCreating(false);
          }}
        />
      )}
    </div>
  );
}
