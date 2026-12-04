import type { AssignableRole, OrgMember, OrgRole } from "./organisationMocks";

/**
 * What the signed-in user may do in one organisation, from their role there.
 * Mirrors the rules in server/src/services/orgs.ts: one owner, who moves only
 * by transfer; only the owner grants or removes admin; admins manage members
 * and viewers; nobody changes their own role.
 */

const RANK: Record<OrgRole, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };

export const atLeast = (role: OrgRole, min: OrgRole): boolean => RANK[role] >= RANK[min];

export const ROLE_SUMMARY: Record<OrgRole, string> = {
  owner: "You can manage everything here, including admins, ownership and deletion.",
  admin: "You can invite people, manage members and viewers, and rename the organisation.",
  member: "You can use this organisation's products and see who else is in it.",
  viewer: "You can see this organisation and its members, but not change anything.",
};

export interface OrgAccess {
  seeEmails: boolean;
  invite: boolean;
  inviteRoles: AssignableRole[];
  seeInvitations: boolean;
  seeActivity: boolean;
  rename: boolean;
  transfer: boolean;
  remove: boolean;
  leave: boolean;
  /** Roles this user may give `target`; empty when they cannot change it. */
  rolesFor: (target: OrgMember) => AssignableRole[];
  canRemove: (target: OrgMember) => boolean;
}

export function accessFor(role: OrgRole, myUserId: string): OrgAccess {
  const isOwner = role === "owner";
  const isAdmin = atLeast(role, "admin");
  const manageable: AssignableRole[] = isOwner
    ? ["admin", "member", "viewer"]
    : ["member", "viewer"];

  const canManage = (target: OrgMember): boolean =>
    isAdmin &&
    target.userId !== myUserId &&
    target.role !== "owner" &&
    (isOwner || target.role !== "admin");

  return {
    seeEmails: role !== "viewer",
    invite: isAdmin,
    inviteRoles: isAdmin ? manageable : [],
    seeInvitations: isAdmin,
    seeActivity: isAdmin,
    rename: isAdmin,
    transfer: isOwner,
    remove: isOwner,
    leave: !isOwner,
    rolesFor: (target) => (canManage(target) ? manageable : []),
    canRemove: canManage,
  };
}
