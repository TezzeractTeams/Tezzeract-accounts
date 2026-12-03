import { useSyncExternalStore } from "react";

/**
 * In-memory organisations for the account UI until it reads /api/v1/orgs.
 * Kept apart from api/mocks.ts, which only replaces the sign-in API when
 * VITE_USE_MOCKS is set. Changes last until the page is reloaded.
 *
 * Each organisation gives the signed-in user a different role so every level
 * of access can be seen. The rules mirror server/src/services/orgs.ts.
 */

export type OrgRole = "owner" | "admin" | "member" | "viewer";
export type AssignableRole = Exclude<OrgRole, "owner">;

export interface OrgMember {
  userId: string;
  name: string;
  email: string;
  role: OrgRole;
  joinedAt: string;
}

export interface OrgInvitation {
  id: string;
  email: string;
  role: AssignableRole;
  expiresAt: string;
}

export interface OrgEvent {
  id: string;
  summary: string;
  at: string;
}

export interface MockOrg {
  id: string;
  name: string;
  createdAt: string;
  members: OrgMember[];
  invitations: OrgInvitation[];
  events: OrgEvent[];
}

export const ME = { userId: "u-ada", name: "Ada Lovelace", email: "ada@tezzeract.com" };

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): string => new Date(Date.now() - days * DAY).toISOString();
const daysFromNow = (days: number): string => new Date(Date.now() + days * DAY).toISOString();

let nextId = 1;
const newId = (prefix: string): string => `${prefix}-${nextId++}`;

const person = (userId: string, name: string, role: OrgRole, joinedDaysAgo: number): OrgMember => ({
  userId,
  name,
  email: `${name.split(" ")[0]?.toLowerCase() ?? userId}@tezzeract.com`,
  role,
  joinedAt: daysAgo(joinedDaysAgo),
});

function seed(): MockOrg[] {
  return [
    {
      id: "org-tezzeract",
      name: "Tezzeract",
      createdAt: daysAgo(120),
      members: [
        { ...ME, role: "owner", joinedAt: daysAgo(120) },
        person("u-grace", "Grace Hopper", "admin", 90),
        person("u-alan", "Alan Turing", "member", 30),
        person("u-katherine", "Katherine Johnson", "viewer", 4),
      ],
      invitations: [
        { id: "inv-1", email: "margaret@tezzeract.com", role: "member", expiresAt: daysFromNow(5) },
      ],
      events: [
        { id: "ev-2", summary: "Ada Lovelace invited margaret@tezzeract.com.", at: daysAgo(2) },
        { id: "ev-1", summary: "Katherine Johnson joined as a viewer.", at: daysAgo(4) },
      ],
    },
    {
      id: "org-contelli",
      name: "Contelli Studio",
      createdAt: daysAgo(60),
      members: [
        person("u-grace", "Grace Hopper", "owner", 60),
        { ...ME, role: "admin", joinedAt: daysAgo(45) },
        person("u-linus", "Linus Pauling", "member", 20),
      ],
      invitations: [
        { id: "inv-2", email: "dorothy@contelli.co", role: "viewer", expiresAt: daysFromNow(2) },
      ],
      events: [
        { id: "ev-4", summary: "Linus Pauling joined as a member.", at: daysAgo(20) },
        { id: "ev-3", summary: "Grace Hopper made Ada Lovelace an admin.", at: daysAgo(40) },
      ],
    },
    {
      id: "org-talk",
      name: "Talk Beta Testers",
      createdAt: daysAgo(30),
      members: [
        person("u-alan", "Alan Turing", "owner", 30),
        { ...ME, role: "member", joinedAt: daysAgo(12) },
        person("u-mary", "Mary Jackson", "member", 10),
      ],
      invitations: [],
      events: [{ id: "ev-5", summary: "Ada Lovelace joined as a member.", at: daysAgo(12) }],
    },
    {
      id: "org-drive",
      name: "Drive Partners",
      createdAt: daysAgo(15),
      members: [
        person("u-katherine", "Katherine Johnson", "owner", 15),
        person("u-mary", "Mary Jackson", "admin", 14),
        { ...ME, role: "viewer", joinedAt: daysAgo(3) },
      ],
      invitations: [],
      events: [{ id: "ev-6", summary: "Ada Lovelace joined as a viewer.", at: daysAgo(3) }],
    },
  ];
}

let orgs: MockOrg[] = seed();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function commit(next: MockOrg[]): void {
  orgs = next;
  listeners.forEach((listener) => {
    listener();
  });
}

function update(orgId: string, change: (org: MockOrg) => MockOrg): void {
  commit(orgs.map((org) => (org.id === orgId ? change(org) : org)));
}

function log(org: MockOrg, summary: string): OrgEvent[] {
  return [{ id: newId("ev"), summary, at: new Date().toISOString() }, ...org.events];
}

const nameOf = (org: MockOrg, userId: string): string =>
  org.members.find((m) => m.userId === userId)?.name ?? "Someone";

export function useOrganisations(): MockOrg[] {
  return useSyncExternalStore(subscribe, () => orgs);
}

export function myRole(org: MockOrg): OrgRole | undefined {
  return org.members.find((m) => m.userId === ME.userId)?.role;
}

export const orgActions = {
  create(name: string): string {
    const id = newId("org");
    const now = new Date().toISOString();
    commit([
      ...orgs,
      {
        id,
        name,
        createdAt: now,
        members: [{ ...ME, role: "owner", joinedAt: now }],
        invitations: [],
        events: [{ id: newId("ev"), summary: `${ME.name} created the organisation.`, at: now }],
      },
    ]);
    return id;
  },

  rename(orgId: string, name: string): void {
    update(orgId, (org) => ({
      ...org,
      name,
      events: log(org, `${ME.name} renamed the organisation to ${name}.`),
    }));
  },

  invite(orgId: string, email: string, role: AssignableRole): void {
    update(orgId, (org) => ({
      ...org,
      invitations: [
        ...org.invitations,
        { id: newId("inv"), email, role, expiresAt: daysFromNow(7) },
      ],
      events: log(org, `${ME.name} invited ${email} as a ${role}.`),
    }));
  },

  revokeInvitation(orgId: string, invitationId: string): void {
    update(orgId, (org) => {
      const email = org.invitations.find((i) => i.id === invitationId)?.email ?? "an invite";
      return {
        ...org,
        invitations: org.invitations.filter((i) => i.id !== invitationId),
        events: log(org, `${ME.name} revoked the invitation for ${email}.`),
      };
    });
  },

  changeRole(orgId: string, userId: string, role: AssignableRole): void {
    update(orgId, (org) => ({
      ...org,
      members: org.members.map((m) => (m.userId === userId ? { ...m, role } : m)),
      events: log(org, `${ME.name} made ${nameOf(org, userId)} a ${role}.`),
    }));
  },

  removeMember(orgId: string, userId: string): void {
    update(orgId, (org) => ({
      ...org,
      members: org.members.filter((m) => m.userId !== userId),
      events: log(org, `${ME.name} removed ${nameOf(org, userId)}.`),
    }));
  },

  transferOwnership(orgId: string, userId: string): void {
    update(orgId, (org) => ({
      ...org,
      members: org.members.map((m) =>
        m.userId === userId
          ? { ...m, role: "owner" }
          : m.userId === ME.userId
            ? { ...m, role: "admin" }
            : m,
      ),
      events: log(org, `${ME.name} transferred ownership to ${nameOf(org, userId)}.`),
    }));
  },

  /** Leaving and deleting both take the organisation off this user's list. */
  leave(orgId: string): void {
    commit(orgs.filter((org) => org.id !== orgId));
  },

  remove(orgId: string): void {
    commit(orgs.filter((org) => org.id !== orgId));
  },
};

/** Restores the seeded organisations. For tests. */
export function resetOrganisations(): void {
  commit(seed());
}
