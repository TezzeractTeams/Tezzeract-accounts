import { z } from "zod";
import { EmailSchema } from "./api.js";
import type { MembershipRole } from "./claims.js";

/**
 * The /api/v1/orgs surface: organisation and membership management for
 * Tezzeract products.
 *
 * Products call these endpoints server-to-server with the signed-in user's own
 * access token as a Bearer credential. Every request schema is .strict().
 */

/** Roles that can be granted directly. `owner` moves only by transfer. */
export const AssignableRoleSchema = z.enum(["admin", "member", "viewer"]);
export type AssignableRole = z.infer<typeof AssignableRoleSchema>;

export const ROLE_RANK: Record<MembershipRole, number> = {
  viewer: 0,
  member: 1,
  admin: 2,
  owner: 3,
};

export function roleAtLeast(role: MembershipRole, min: MembershipRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

export const OrgNameSchema = z.string().trim().min(1).max(100);
export const OrgIdSchema = z.string().uuid();
export const UserIdSchema = z.string().min(1).max(128);

export const CreateOrgRequestSchema = z.object({ name: OrgNameSchema }).strict();
export type CreateOrgRequest = z.infer<typeof CreateOrgRequestSchema>;

export const UpdateOrgRequestSchema = z.object({ name: OrgNameSchema }).strict();
export type UpdateOrgRequest = z.infer<typeof UpdateOrgRequestSchema>;

export const InviteMemberRequestSchema = z
  .object({ email: EmailSchema, role: AssignableRoleSchema })
  .strict();
export type InviteMemberRequest = z.infer<typeof InviteMemberRequestSchema>;

export const UpdateMemberRequestSchema = z.object({ role: AssignableRoleSchema }).strict();
export type UpdateMemberRequest = z.infer<typeof UpdateMemberRequestSchema>;

export const TransferOwnershipRequestSchema = z.object({ userId: UserIdSchema }).strict();
export type TransferOwnershipRequest = z.infer<typeof TransferOwnershipRequestSchema>;

export const EventsQuerySchema = z
  .object({
    cursor: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export interface Org {
  id: string;
  name: string;
  /** The caller's role in this organisation. */
  role: MembershipRole;
  createdAt: string;
}

export interface Member {
  userId: string;
  /** Omitted for callers with the viewer role. */
  email?: string;
  name: string;
  role: MembershipRole;
  joinedAt: string;
}

export interface Invitation {
  id: string;
  role: AssignableRole;
  expiresAt: string;
  createdAt: string;
}

export type MembershipEventAction =
  | "org.create"
  | "org.rename"
  | "org.delete"
  | "member.invite"
  | "member.join"
  | "member.role_change"
  | "member.remove"
  | "member.leave"
  | "owner.transfer"
  | "invite.revoke";

export interface MembershipEvent {
  id: number;
  action: MembershipEventAction;
  actorId: string;
  targetId: string | null;
  fromRole: string | null;
  toRole: string | null;
  clientId: string;
  createdAt: string;
}
