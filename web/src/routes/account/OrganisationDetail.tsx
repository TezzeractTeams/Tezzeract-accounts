import { cn, FormField, Input } from "@tezzeract/ui";
import { ArrowLeft, Building2, UserPlus } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { Alert } from "../../components/Alert";
import { Avatar, Badge, Card, DriveButton, Modal } from "../../components/account/ui";
import { formatDateTime, timeAgo } from "./describe";
import { accessFor, ROLE_SUMMARY, type OrgAccess } from "./organisationAccess";
import {
  ME,
  myRole,
  orgActions,
  useOrganisations,
  type AssignableRole,
  type MockOrg,
  type OrgRole,
} from "./organisationMocks";

type Tab = "members" | "invitations" | "activity" | "settings";

const SELECT =
  "h-9 rounded-lg border border-[var(--tz-gray-line)] bg-white px-2.5 text-[13px] text-[var(--tz-text)] capitalize";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function RoleBadge({ role }: { role: OrgRole }): JSX.Element {
  return (
    <Badge tone={role === "owner" || role === "admin" ? "info" : "neutral"}>
      <span className="capitalize">{role}</span>
    </Badge>
  );
}

interface Confirmation {
  title: string;
  description: string;
  action: string;
  run: () => void;
}

function ConfirmModal({
  confirmation,
  onClose,
}: {
  confirmation: Confirmation;
  onClose: () => void;
}): JSX.Element {
  return (
    <Modal
      title={confirmation.title}
      description={confirmation.description}
      onClose={onClose}
      footer={
        <>
          <DriveButton onClick={onClose}>Cancel</DriveButton>
          <DriveButton
            tone="danger"
            onClick={() => {
              confirmation.run();
              onClose();
            }}
          >
            {confirmation.action}
          </DriveButton>
        </>
      }
    />
  );
}

function InviteModal({
  org,
  roles,
  onClose,
}: {
  org: MockOrg;
  roles: AssignableRole[];
  onClose: () => void;
}): JSX.Element {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AssignableRole>("member");
  const [error, setError] = useState<string>();

  const submit = (): void => {
    const trimmed = email.trim().toLowerCase();
    if (!EMAIL.test(trimmed)) {
      setError("Enter a valid email address.");
      return;
    }
    orgActions.invite(org.id, trimmed, role);
    onClose();
  };

  return (
    <Modal
      title={`Invite to ${org.name}`}
      description="They'll join the next time they sign in with this email. Invites expire after 7 days."
      onClose={onClose}
      footer={
        <>
          <DriveButton onClick={onClose}>Cancel</DriveButton>
          <DriveButton tone="dark" type="submit" form="invite-form">
            Send invite
          </DriveButton>
        </>
      }
    >
      <form
        id="invite-form"
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <FormField label="Email" required error={error}>
          <Input
            type="email"
            autoFocus
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              setError(undefined);
            }}
          />
        </FormField>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium text-[var(--tz-text)]">Role</span>
          <select
            className={cn(SELECT, "w-full")}
            value={role}
            onChange={(event) => {
              setRole(event.target.value as AssignableRole);
            }}
          >
            {roles.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      </form>
    </Modal>
  );
}

function MembersTab({
  org,
  access,
  confirm,
}: {
  org: MockOrg;
  access: OrgAccess;
  confirm: (confirmation: Confirmation) => void;
}): JSX.Element {
  const [inviting, setInviting] = useState(false);

  return (
    <Card
      title="Members"
      description={`${org.members.length} ${org.members.length === 1 ? "person" : "people"} in ${org.name}.`}
      actions={
        access.invite && (
          <DriveButton
            tone="dark"
            onClick={() => {
              setInviting(true);
            }}
          >
            <UserPlus className="h-3.5 w-3.5" />
            Invite
          </DriveButton>
        )
      }
    >
      <ul aria-label="Members">
        {org.members.map((member) => {
          const roles = access.rolesFor(member);
          return (
            <li
              key={member.userId}
              className="flex flex-wrap items-center gap-3 border-b border-[var(--tz-gray-line)] py-3 last:border-0"
            >
              <Avatar name={member.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-bold text-[var(--tz-text)]">
                  {member.name}
                  {member.userId === ME.userId && (
                    <span className="font-normal text-[var(--tz-gray)]"> (you)</span>
                  )}
                </span>
                <span className="block truncate text-[12px] text-[var(--tz-gray)]">
                  {access.seeEmails ? member.email : `Joined ${timeAgo(member.joinedAt)}`}
                </span>
              </span>
              {roles.length > 0 ? (
                <select
                  aria-label={`Role for ${member.name}`}
                  className={SELECT}
                  value={member.role}
                  onChange={(event) => {
                    orgActions.changeRole(
                      org.id,
                      member.userId,
                      event.target.value as AssignableRole,
                    );
                  }}
                >
                  {roles.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              ) : (
                <RoleBadge role={member.role} />
              )}
              {access.canRemove(member) && (
                <DriveButton
                  tone="danger"
                  aria-label={`Remove ${member.name}`}
                  onClick={() => {
                    confirm({
                      title: `Remove ${member.name}?`,
                      description: `They'll lose access to ${org.name} and its products.`,
                      action: "Remove",
                      run: () => {
                        orgActions.removeMember(org.id, member.userId);
                      },
                    });
                  }}
                >
                  Remove
                </DriveButton>
              )}
            </li>
          );
        })}
      </ul>

      {inviting && (
        <InviteModal
          org={org}
          roles={access.inviteRoles}
          onClose={() => {
            setInviting(false);
          }}
        />
      )}
    </Card>
  );
}

function InvitationsTab({ org }: { org: MockOrg }): JSX.Element {
  return (
    <Card title="Pending invitations" description="People who haven't joined yet.">
      {org.invitations.length === 0 ? (
        <p className="text-[13px] text-[var(--tz-gray)]">No pending invitations.</p>
      ) : (
        <ul aria-label="Invitations">
          {org.invitations.map((invitation) => (
            <li
              key={invitation.id}
              className="flex items-center gap-3 border-b border-[var(--tz-gray-line)] py-3 last:border-0"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-bold text-[var(--tz-text)]">
                  {invitation.email}
                </span>
                <span className="block text-[12px] text-[var(--tz-gray)]">
                  Expires {formatDateTime(invitation.expiresAt)}
                </span>
              </span>
              <RoleBadge role={invitation.role} />
              <DriveButton
                onClick={() => {
                  orgActions.revokeInvitation(org.id, invitation.id);
                }}
              >
                Revoke
              </DriveButton>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ActivityTab({ org }: { org: MockOrg }): JSX.Element {
  return (
    <Card title="Activity" description="Membership changes, newest first.">
      <ul aria-label="Organisation activity">
        {org.events.map((event) => (
          <li
            key={event.id}
            className="border-b border-[var(--tz-gray-line)] py-3 text-[13px] last:border-0"
          >
            <span className="block text-[var(--tz-text)]">{event.summary}</span>
            <span className="block text-[12px] text-[var(--tz-gray)]">
              {formatDateTime(event.at)}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SettingsTab({
  org,
  access,
  confirm,
}: {
  org: MockOrg;
  access: OrgAccess;
  confirm: (confirmation: Confirmation) => void;
}): JSX.Element {
  const navigate = useNavigate();
  const [name, setName] = useState(org.name);
  const [saved, setSaved] = useState(false);
  const [nameError, setNameError] = useState<string>();
  const candidates = org.members.filter((m) => m.userId !== ME.userId);
  const [transferTo, setTransferTo] = useState(candidates[0]?.userId ?? "");

  const leaveList = (): void => {
    navigate("/organisations");
  };

  return (
    <div className="space-y-5">
      {access.rename && (
        <Card title="Name" description="Shown to everyone in this organisation.">
          <form
            noValidate
            className="flex flex-wrap items-start gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const trimmed = name.trim();
              if (!trimmed) {
                setNameError("Enter a name.");
                return;
              }
              orgActions.rename(org.id, trimmed);
              setSaved(true);
            }}
          >
            <div className="min-w-0 flex-1">
              <FormField label="Organisation name" error={nameError}>
                <Input
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    setNameError(undefined);
                    setSaved(false);
                  }}
                />
              </FormField>
            </div>
            <DriveButton tone="dark" type="submit" className="mt-6">
              Save
            </DriveButton>
          </form>
          {saved && (
            <div className="mt-3">
              <Alert variant="success">Name updated.</Alert>
            </div>
          )}
        </Card>
      )}

      {access.transfer && (
        <Card
          title="Transfer ownership"
          description="The new owner takes over everything. You'll become an admin."
        >
          {candidates.length === 0 ? (
            <p className="text-[13px] text-[var(--tz-gray)]">
              Invite someone first. Ownership can only go to an existing member.
            </p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="New owner"
                className={cn(SELECT, "min-w-0 flex-1 normal-case")}
                value={transferTo}
                onChange={(event) => {
                  setTransferTo(event.target.value);
                }}
              >
                {candidates.map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.name}
                  </option>
                ))}
              </select>
              <DriveButton
                onClick={() => {
                  const target = candidates.find((m) => m.userId === transferTo);
                  if (!target) return;
                  confirm({
                    title: `Make ${target.name} the owner?`,
                    description: "You'll become an admin and can't undo this yourself.",
                    action: "Transfer",
                    run: () => {
                      orgActions.transferOwnership(org.id, target.userId);
                    },
                  });
                }}
              >
                Transfer
              </DriveButton>
            </div>
          )}
        </Card>
      )}

      {access.leave && (
        <Card
          title="Leave organisation"
          description={`You'll lose access to ${org.name} until someone invites you again.`}
          actions={
            <DriveButton
              tone="danger"
              onClick={() => {
                confirm({
                  title: `Leave ${org.name}?`,
                  description: "You'll need a new invitation to come back.",
                  action: "Leave",
                  run: () => {
                    orgActions.leave(org.id);
                    leaveList();
                  },
                });
              }}
            >
              Leave
            </DriveButton>
          }
        />
      )}

      {access.remove && (
        <Card
          title="Delete organisation"
          description="Removes everyone's access. This can't be undone."
          actions={
            <DriveButton
              tone="danger"
              onClick={() => {
                confirm({
                  title: `Delete ${org.name}?`,
                  description: "Every member loses access, and the organisation can't be restored.",
                  action: "Delete",
                  run: () => {
                    orgActions.remove(org.id);
                    leaveList();
                  },
                });
              }}
            >
              Delete
            </DriveButton>
          }
        />
      )}
    </div>
  );
}

export function OrganisationDetail(): JSX.Element {
  const { orgId } = useParams();
  const org = useOrganisations().find((candidate) => candidate.id === orgId);
  const [tab, setTab] = useState<Tab>("members");
  const [confirmation, setConfirmation] = useState<Confirmation>();

  const role = org && myRole(org);
  if (!org || !role) return <Navigate to="/organisations" replace />;

  const access = accessFor(role, ME.userId);
  const tabs: { id: Tab; label: string }[] = [
    { id: "members", label: "Members" },
    ...(access.seeInvitations ? [{ id: "invitations" as const, label: "Invitations" }] : []),
    ...(access.seeActivity ? [{ id: "activity" as const, label: "Activity" }] : []),
    { id: "settings", label: "Settings" },
  ];
  const current = tabs.some((t) => t.id === tab) ? tab : "members";

  return (
    <div>
      <Link
        to="/organisations"
        className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-[var(--tz-ink-soft)] hover:text-[var(--tz-text)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        All organisations
      </Link>

      <div className="mb-5 flex flex-wrap items-center gap-3.5">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--tz-blue-soft)] text-[var(--tz-primary)]">
          <Building2 className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[25px] font-normal tracking-tight text-[var(--tz-text)]">
            {org.name}
          </h1>
          <p className="text-[13px] text-[var(--tz-gray)]">
            Created {formatDateTime(org.createdAt)}
          </p>
        </div>
        <RoleBadge role={role} />
      </div>

      <p className="mb-5 rounded-xl bg-[var(--tz-gray-soft)] px-4 py-3 text-[13px] text-[var(--tz-ink-soft)]">
        <span className="font-bold capitalize text-[var(--tz-text)]">{role}.</span>{" "}
        {ROLE_SUMMARY[role]}
      </p>

      <div
        role="tablist"
        aria-label="Organisation sections"
        className="mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--tz-gray-line)]"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={current === t.id}
            onClick={() => {
              setTab(t.id);
            }}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13.5px] font-medium transition-colors",
              current === t.id
                ? "border-[var(--tz-text)] text-[var(--tz-text)]"
                : "border-transparent text-[var(--tz-ink-soft)] hover:text-[var(--tz-text)]",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div key={current} className="tz-enter">
        {current === "members" && (
          <MembersTab org={org} access={access} confirm={setConfirmation} />
        )}
        {current === "invitations" && <InvitationsTab org={org} />}
        {current === "activity" && <ActivityTab org={org} />}
        {current === "settings" && (
          <SettingsTab key={org.id} org={org} access={access} confirm={setConfirmation} />
        )}
      </div>

      {confirmation && (
        <ConfirmModal
          confirmation={confirmation}
          onClose={() => {
            setConfirmation(undefined);
          }}
        />
      )}
    </div>
  );
}
