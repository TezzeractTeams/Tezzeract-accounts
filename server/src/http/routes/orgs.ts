import { Router, type NextFunction, type Request, type Response } from "express";
import {
  CreateOrgRequestSchema,
  EventsQuerySchema,
  InviteMemberRequestSchema,
  OrgIdSchema,
  TransferOwnershipRequestSchema,
  UpdateMemberRequestSchema,
  UpdateOrgRequestSchema,
  UserIdSchema,
} from "../../contracts/orgs.js";
import {
  OrgError,
  createOrg,
  deleteOrg,
  getMyRole,
  getOrg,
  inviteMember,
  listEvents,
  listInvitations,
  listMembers,
  listMyOrgs,
  removeMember,
  renameOrg,
  revokeInvitation,
  transferOwnership,
  updateMemberRole,
} from "../../services/orgs.js";
import { AppError, asyncRoute } from "../errors.js";
import { actorKey, requireBearer, type AuthedRequest } from "../middleware/bearer.js";
import { limit } from "../middleware/ratelimit.js";

/**
 * Transport for /api/v1/orgs. Thin by design: validate, call services/orgs.ts,
 * serialise. Every authorization rule lives in the service.
 */

const route = (handler: (req: AuthedRequest, res: Response) => Promise<void>) =>
  asyncRoute<AuthedRequest>(handler);

function orgId(req: Request): string {
  return OrgIdSchema.parse(req.params["orgId"]);
}

function userId(req: Request): string {
  return UserIdSchema.parse(req.params["userId"]);
}

/** Rule refusals from the service become the standard error envelope. */
function orgErrors(error: unknown, _req: Request, _res: Response, next: NextFunction): void {
  next(error instanceof OrgError ? new AppError(error.code) : error);
}

export function orgRoutes(): Router {
  const router = Router();

  router.use("/orgs", requireBearer, limit("orgs:user", actorKey));

  router.get(
    "/orgs",
    route(async (req, res) => {
      res.json({ orgs: await listMyOrgs(req.actor) });
    }),
  );

  router.post(
    "/orgs",
    route(async (req, res) => {
      const { name } = CreateOrgRequestSchema.parse(req.body);
      res.status(201).json({ org: await createOrg(req.actor, name) });
    }),
  );

  router.get(
    "/orgs/:orgId",
    route(async (req, res) => {
      res.json({ org: await getOrg(req.actor, orgId(req)) });
    }),
  );

  router.patch(
    "/orgs/:orgId",
    route(async (req, res) => {
      const { name } = UpdateOrgRequestSchema.parse(req.body);
      res.json({ org: await renameOrg(req.actor, orgId(req), name) });
    }),
  );

  router.delete(
    "/orgs/:orgId",
    route(async (req, res) => {
      await deleteOrg(req.actor, orgId(req));
      res.status(204).end();
    }),
  );

  router.get(
    "/orgs/:orgId/me",
    route(async (req, res) => {
      res.json({ role: await getMyRole(req.actor, orgId(req)) });
    }),
  );

  router.get(
    "/orgs/:orgId/members",
    route(async (req, res) => {
      res.json({ members: await listMembers(req.actor, orgId(req)) });
    }),
  );

  router.post(
    "/orgs/:orgId/members",
    limit("orgs:invite", actorKey),
    route(async (req, res) => {
      const { email, role } = InviteMemberRequestSchema.parse(req.body);
      res.status(202).json({ invitation: await inviteMember(req.actor, orgId(req), email, role) });
    }),
  );

  router.patch(
    "/orgs/:orgId/members/:userId",
    route(async (req, res) => {
      const { role } = UpdateMemberRequestSchema.parse(req.body);
      await updateMemberRole(req.actor, orgId(req), userId(req), role);
      res.status(204).end();
    }),
  );

  router.delete(
    "/orgs/:orgId/members/:userId",
    route(async (req, res) => {
      await removeMember(req.actor, orgId(req), userId(req));
      res.status(204).end();
    }),
  );

  router.get(
    "/orgs/:orgId/invitations",
    route(async (req, res) => {
      res.json({ invitations: await listInvitations(req.actor, orgId(req)) });
    }),
  );

  router.delete(
    "/orgs/:orgId/invitations/:invitationId",
    route(async (req, res) => {
      const invitationId = OrgIdSchema.parse(req.params["invitationId"]);
      await revokeInvitation(req.actor, orgId(req), invitationId);
      res.status(204).end();
    }),
  );

  router.post(
    "/orgs/:orgId/transfer-ownership",
    route(async (req, res) => {
      const { userId: target } = TransferOwnershipRequestSchema.parse(req.body);
      await transferOwnership(req.actor, orgId(req), target);
      res.status(204).end();
    }),
  );

  router.get(
    "/orgs/:orgId/events",
    route(async (req, res) => {
      const page = EventsQuerySchema.parse(req.query);
      res.json(await listEvents(req.actor, orgId(req), page));
    }),
  );

  router.use(orgErrors);
  return router;
}
