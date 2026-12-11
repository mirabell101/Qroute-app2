import { Router, type Request, type Response } from "express";

import { getAdminRouteManagementData } from "../admin.ts";
import requireAdmin from "../middleware/requireAdmin.ts";
import requireAuth from "../middleware/requireAuth.ts";
import requireRouteReviewer from "../middleware/requireRouteReviewer.ts";
import {
  getSupabaseAdminClient,
  getSupabaseClientForAccessToken,
} from "../supabaseClient.ts";
import {
  publishApprovedMapImagesForLocation,
  publishApprovedMapImagesForProposal,
} from "../mapImagePublishing.ts";

const router = Router();

const entityTypes = ["route", "stop", "terminal"] as const;
type EntityType = (typeof entityTypes)[number];

const moderationActions = [
  "approve",
  "reject",
  "mute",
  "unmute",
  "ban",
  "unban",
] as const;
type ModerationAction = (typeof moderationActions)[number];

type RouteChangeProposalAction = "approve" | "reject";

function getAccessToken(res: Response): string | null {
  const token = res.locals.accessToken;
  return typeof token === "string" && token ? token : null;
}

type ExpressRouteParam = string | string[] | undefined;

/** Reject array-valued route params rather than coercing them. */
function getSingleRouteParam(value: ExpressRouteParam): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function parseId(value: ExpressRouteParam): number | null {
  const rawValue = getSingleRouteParam(value);
  if (rawValue === null) return null;

  const id = Number(rawValue);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function parseEntityType(value: ExpressRouteParam): EntityType | null {
  const rawValue = getSingleRouteParam(value);
  if (rawValue === null) return null;

  return entityTypes.find((entityType) => entityType === rawValue) ?? null;
}

function isModerationAction(value: unknown): value is ModerationAction {
  return (
    typeof value === "string" &&
    moderationActions.some((action) => action === value)
  );
}

function isRouteChangeProposalAction(
  value: unknown,
): value is RouteChangeProposalAction {
  return value === "approve" || value === "reject";
}

function getObjectBody(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function filterPayload(
  body: Record<string, unknown>,
  allowedFields: readonly string[],
): Record<string, unknown> | null {
  const keys = Object.keys(body);
  if (keys.length === 0 || keys.some((key) => !allowedFields.includes(key))) {
    return null;
  }
  return body;
}

function sendError(
  res: Response,
  error: unknown,
  fallbackMessage: string,
): void {
  const errorRecord = getObjectBody(error);
  const code = errorRecord?.code;
  const message = errorRecord?.message;
  const details = errorRecord?.details;

  if (code === "42501") {
    res.status(403).json({
      success: false,
      message: "You are not authorized to perform this action.",
    });
    return;
  }

  // SQLSTATE 40001 is used by proposal approval when the saved proposal or
  // one of its shared locations no longer matches the current route state.
  if (code === "40001") {
    res.status(409).json({
      success: false,
      message:
        "This proposal conflicts with the current route or one of its shared locations. Refresh Route Management and review the proposal before trying again.",
    });
    return;
  }

  if (
    code === "P0001" &&
    message === "route_management_shared_pending_point"
  ) {
    let conflict: Record<string, unknown> | null = null;

    if (typeof details === "string") {
      try {
        conflict = getObjectBody(JSON.parse(details) as unknown);
      } catch {
        conflict = null;
      }
    }

    const pointType =
      typeof conflict?.pointType === "string" ? conflict.pointType : "point";
    const pointName =
      typeof conflict?.pointName === "string" ? ` "${conflict.pointName}"` : "";
    const routes = Array.isArray(conflict?.routes)
      ? conflict.routes
          .filter(
            (
              route,
            ): route is { id: number; name: string } =>
              route !== null &&
              typeof route === "object" &&
              "id" in route &&
              typeof route.id === "number" &&
              "name" in route &&
              typeof route.name === "string",
          )
          .map((route) => `${route.name} (ID ${route.id})`)
      : [];
    const routeDetails = routes.length ? routes.join(", ") : "another route";

    res.status(409).json({
      success: false,
      message:
        `Cannot approve this route: pending ${pointType}` +
        `${pointName} is also linked to ${routeDetails}.`,
    });
    return;
  }

  if (code === "P0002") {
    res.status(404).json({
      success: false,
      message:
        "The requested record was not found or is no longer pending.",
    });
    return;
  }

  if (
    code === "P0001" ||
    code === "22P02" ||
    code === "22023" ||
    code === "23502" ||
    code === "23503" ||
    code === "23514"
  ) {
    res.status(400).json({
      success: false,
      message: "The requested Route Management change is invalid.",
    });
    return;
  }

  console.error("[routeManagement] Request failed:", error);
  res.status(500).json({ success: false, message: fallbackMessage });
}

async function callManagementRpc(
  res: Response,
  entityType: string,
  action: string,
  entityId: number | null,
  payload: Record<string, unknown> = {},
): Promise<unknown> {
  const accessToken = getAccessToken(res);
  if (!accessToken) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return null;
  }

  const { data, error } = await getSupabaseClientForAccessToken(
    accessToken,
  ).rpc("manage_transit_record", {
    p_entity_type: entityType,
    p_action: action,
    p_entity_id: entityId,
    p_payload: payload,
  });

  if (error) throw error;
  return data;
}

router.use(requireAuth, requireRouteReviewer);

// ============================================================
// ROUTE MANAGEMENT DATA
// ============================================================

router.get("/", async (_req: Request, res: Response) => {
  const accessToken = getAccessToken(res);
  if (!accessToken) {
    res.status(401).json({ success: false, message: "Authentication required." });
    return;
  }

  try {
    const records = await getAdminRouteManagementData(
      getSupabaseClientForAccessToken(accessToken),
    );

    // Preserve the complete proposal data, including route changes, point
    // edits, contributor remarks, and persistent structural/photo-only groups.
    res.setHeader("Cache-Control", "no-store");
    res.json({ success: true, records });
  } catch (error: unknown) {
    sendError(res, error, "Unable to load Route Management records.");
  }
});

// ============================================================
// ADMIN-ONLY ROUTE ARCHIVE RECOVERY STATUS
// ============================================================

router.get(
  "/archive-recovery",
  requireAdmin,
  async (_req: Request, res: Response) => {
    const accessToken = getAccessToken(res);
    if (!accessToken) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    try {
      const supabase = getSupabaseClientForAccessToken(accessToken);
      const [routeRecoveryResult, standaloneLocationRecoveryResult] =
        await Promise.all([
          supabase.rpc("get_route_archive_recovery_status"),
          supabase.rpc("get_standalone_location_archive_recovery_status"),
        ]);

      if (routeRecoveryResult.error) throw routeRecoveryResult.error;
      if (standaloneLocationRecoveryResult.error) {
        throw standaloneLocationRecoveryResult.error;
      }

      res.setHeader("Cache-Control", "no-store");
      res.json({
        success: true,
        recovery: routeRecoveryResult.data,
        standaloneLocationRecovery: standaloneLocationRecoveryResult.data,
      });
    } catch (error: unknown) {
      sendError(res, error, "Unable to load archive recovery status.");
    }
  },
);

// ============================================================
// EXISTING ROUTE / STOP / TERMINAL MODERATION
// ============================================================

router.post(
  "/moderation/:entityType/:id",
  async (req: Request, res: Response) => {
    const entityType = parseEntityType(req.params.entityType);
    const id = parseId(req.params.id);
    const body = getObjectBody(req.body);
    const action = body?.action;
    const moderationNote = body?.moderation_note;

    if (
      !entityType ||
      id === null ||
      !isModerationAction(action) ||
      Object.keys(body ?? {}).some(
        (key) => !["action", "moderation_note"].includes(key),
      ) ||
      (moderationNote !== undefined &&
        (typeof moderationNote !== "string" || moderationNote.length > 500))
    ) {
      res.status(400).json({
        success: false,
        message: "A valid moderation action and record are required.",
      });
      return;
    }

    try {
      const result = await callManagementRpc(res, entityType, action, id, {
        ...(action === "reject"
          ? { moderation_note: moderationNote ?? "" }
          : {}),
      });

      // A stop/terminal approval can approve directly attached pending images.
      // Publish only after that moderation transaction has succeeded.
      const publication =
        action === "approve" &&
        (entityType === "stop" || entityType === "terminal")
          ? await publishApprovedMapImagesForLocation(
              getSupabaseAdminClient(),
              entityType,
              id,
            )
          : null;

      if (!res.headersSent) {
        res.json({
          success: true,
          result,
          ...(publication ? { publication } : {}),
        });
      }
    } catch (error: unknown) {
      sendError(res, error, "Unable to moderate the pending contribution.");
    }
  },
);

// ============================================================
// INDIVIDUAL ROUTE CHANGE PROPOSAL MODERATION
// ============================================================

router.post(
  "/proposals/:id/moderation",
  async (req: Request, res: Response) => {
    const proposalId = parseId(req.params.id);
    const body = getObjectBody(req.body);
    const action = body?.action;
    const moderationNote = body?.moderation_note;

    if (
      proposalId === null ||
      !isRouteChangeProposalAction(action) ||
      Object.keys(body ?? {}).some(
        (key) => !["action", "moderation_note"].includes(key),
      ) ||
      (moderationNote !== undefined &&
        (typeof moderationNote !== "string" || moderationNote.length > 500))
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid route change proposal id and moderation action are required.",
      });
      return;
    }

    const accessToken = getAccessToken(res);
    if (!accessToken) {
      res.status(401).json({ success: false, message: "Authentication required." });
      return;
    }

    try {
      const { data, error } = await getSupabaseClientForAccessToken(
        accessToken,
      ).rpc("moderate_route_change_proposal", {
        p_proposal_id: proposalId,
        p_action: action,
        p_moderation_note:
          typeof moderationNote === "string" ? moderationNote.trim() : "",
      });

      if (error) throw error;

      // The individual proposal RPC and its triggers own the parent proposal
      // decision. Publish its images only after a successful approval result.
      const proposalWasApproved =
        data !== null &&
        typeof data === "object" &&
        !Array.isArray(data) &&
        "status" in data &&
        data.status === "approved";

      const publication =
        action === "approve" && proposalWasApproved
          ? await publishApprovedMapImagesForProposal(
              getSupabaseAdminClient(),
              proposalId,
            )
          : null;

      res.setHeader("Cache-Control", "no-store");
      res.json({ success: true, result: data, ...(publication ? { publication } : {}) });
    } catch (error: unknown) {
      sendError(res, error, "Unable to moderate the route change proposal.");
    }
  },
);

// ============================================================
// ADMIN-ONLY ROUTE / STOP / TERMINAL RECORD UPDATES
// ============================================================

router.patch(
  "/records/:entityType/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    const entityType = parseEntityType(req.params.entityType);
    const id = parseId(req.params.id);
    const body = getObjectBody(req.body);

    const allowedFields =
      entityType === "route"
        ? ["name", "transport_type_id", "variant_id", "is_active", "stops"]
        : entityType === "stop"
          ? [
              "name",
              "description",
              "stop_type",
              "latitude",
              "longitude",
              "transport_type_id",
              "is_active",
            ]
          : [
              "name",
              "latitude",
              "longitude",
              "transport_type_id",
              "is_active",
            ];

    const payload = body ? filterPayload(body, allowedFields) : null;
    if (!entityType || id === null || !payload) {
      res.status(400).json({
        success: false,
        message: "A valid record id and update payload are required.",
      });
      return;
    }

    try {
      const result = await callManagementRpc(res, entityType, "update", id, payload);
      if (!res.headersSent) res.json({ success: true, result });
    } catch (error: unknown) {
      sendError(res, error, "Unable to update the Route Management record.");
    }
  },
);

// ============================================================
// STRUCTURALLY GROUPED ROUTE CHANGE PROPOSAL MODERATION
// ============================================================

router.post(
  "/proposal-groups/:id/moderation",
  async (req: Request, res: Response) => {
    const groupId = parseId(req.params.id);
    const body = getObjectBody(req.body);
    const action = body?.action;
    const moderationNote = body?.moderation_note;

    if (
      groupId === null ||
      !isRouteChangeProposalAction(action) ||
      Object.keys(body ?? {}).some(
        (key) => !["action", "moderation_note"].includes(key),
      ) ||
      (moderationNote !== undefined &&
        (typeof moderationNote !== "string" || moderationNote.length > 500))
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid route-change proposal group ID and moderation action are required.",
      });
      return;
    }

    const accessToken = getAccessToken(res);
    if (!accessToken) {
      res.status(401).json({ success: false, message: "Authentication required." });
      return;
    }

    try {
      const { data, error } = await getSupabaseClientForAccessToken(
        accessToken,
      ).rpc("moderate_route_change_proposal_group", {
        p_group_id: groupId,
        p_action: action,
        p_moderation_note:
          typeof moderationNote === "string" ? moderationNote.trim() : "",
      });

      if (error) throw error;

      // Structural group moderation applies the route at most once. It never
      // approves/rejects member photographs; those remain individual decisions.
      res.setHeader("Cache-Control", "no-store");
      res.json({ success: true, result: data });
    } catch (error: unknown) {
      sendError(res, error, "Unable to moderate the grouped route change proposal.");
    }
  },
);

// ============================================================
// PHOTO-ONLY ROUTE CONTRIBUTION GROUP MODERATION
// ============================================================

router.post(
  "/photo-only-proposal-groups/:id/moderation",
  async (req: Request, res: Response) => {
    const groupId = parseId(req.params.id);
    const body = getObjectBody(req.body);
    const action = body?.action;
    const moderationNote = body?.moderation_note;

    if (
      groupId === null ||
      !isRouteChangeProposalAction(action) ||
      Object.keys(body ?? {}).some(
        (key) => !["action", "moderation_note"].includes(key),
      ) ||
      (moderationNote !== undefined &&
        (typeof moderationNote !== "string" || moderationNote.length > 500))
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid photo-only contribution group ID and moderation action are required.",
      });
      return;
    }

    const accessToken = getAccessToken(res);
    if (!accessToken) {
      res.status(401).json({ success: false, message: "Authentication required." });
      return;
    }

    try {
      const { data, error } = await getSupabaseClientForAccessToken(
        accessToken,
      ).rpc("moderate_route_photo_contribution_group", {
        p_group_id: groupId,
        p_action: action,
        p_moderation_note:
          typeof moderationNote === "string" ? moderationNote.trim() : "",
      });

      if (error) throw error;

      // This RPC moderates only the photo-only parent proposal group. It does
      // not call route application and does not moderate/publish map_images.
      // The images remain independently reviewable in the persistent queue.
      res.setHeader("Cache-Control", "no-store");
      res.json({ success: true, result: data });
    } catch (error: unknown) {
      sendError(
        res,
        error,
        "Unable to moderate the photo-only route contribution group.",
      );
    }
  },
);

// ============================================================
// ADMIN-ONLY ROUTE REINSTATEMENT
// ============================================================

router.post(
  "/records/route/:id/reinstate",
  requireAdmin,
  async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: "A valid route ID is required." });
      return;
    }

    const accessToken = getAccessToken(res);
    if (!accessToken) {
      res.status(401).json({ success: false, message: "Authentication required." });
      return;
    }

    try {
      const { data, error } = await getSupabaseClientForAccessToken(
        accessToken,
      ).rpc("reinstate_archived_route", { p_route_id: id });
      if (error) throw error;
      res.json({ success: true, result: data });
    } catch (error: unknown) {
      const errorRecord = getObjectBody(error);
      const code = errorRecord?.code;

      if (code === "42501") {
        res.status(403).json({
          success: false,
          message: "Administrator access is required to reinstate a route.",
        });
        return;
      }
      if (code === "40001") {
        res.status(409).json({
          success: false,
          message:
            "This route changed after it was archived. Automatic reinstatement is blocked to protect later changes. Review the route before trying again.",
        });
        return;
      }
      if (code === "55000") {
        res.status(409).json({
          success: false,
          message:
            typeof errorRecord?.message === "string"
              ? errorRecord.message
              : "This route has no currently recoverable archive operation. Manual review is required.",
        });
        return;
      }
      if (code === "P0002") {
        res.status(404).json({ success: false, message: "The archived route could not be found." });
        return;
      }

      sendError(res, error, "Unable to reinstate the archived route.");
    }
  },
);

// ============================================================
// ADMIN-ONLY STANDALONE STOP / TERMINAL REINSTATEMENT
// ============================================================

router.post(
  "/records/:entityType/:id/reinstate",
  requireAdmin,
  async (req: Request, res: Response) => {
    const entityType = parseEntityType(req.params.entityType);
    const id = parseId(req.params.id);
    if ((entityType !== "stop" && entityType !== "terminal") || id === null) {
      res.status(400).json({
        success: false,
        message: "A valid standalone stop or terminal ID is required.",
      });
      return;
    }

    const accessToken = getAccessToken(res);
    if (!accessToken) {
      res.status(401).json({ success: false, message: "Authentication required." });
      return;
    }

    try {
      const { data, error } = await getSupabaseClientForAccessToken(
        accessToken,
      ).rpc("reinstate_standalone_location", {
        p_entity_type: entityType,
        p_entity_id: id,
      });
      if (error) throw error;
      res.json({ success: true, result: data });
    } catch (error: unknown) {
      const errorRecord = getObjectBody(error);
      const code = errorRecord?.code;

      if (code === "42501") {
        res.status(403).json({
          success: false,
          message: "Administrator access is required to reinstate a location.",
        });
        return;
      }
      if (code === "40001") {
        res.status(409).json({
          success: false,
          message:
            "This location changed after it was archived. Automatic reinstatement is blocked to protect later changes. Review the location before trying again.",
        });
        return;
      }
      if (code === "55000") {
        res.status(409).json({
          success: false,
          message:
            typeof errorRecord?.message === "string"
              ? errorRecord.message
              : "This location has no currently recoverable standalone archive operation. Refresh Route Management and review its archive history.",
        });
        return;
      }
      if (code === "P0002") {
        res.status(404).json({
          success: false,
          message: "The archived stop or terminal could not be found.",
        });
        return;
      }
      if (code === "22023") {
        res.status(400).json({
          success: false,
          message: "A valid standalone location type and ID are required.",
        });
        return;
      }

      sendError(res, error, "Unable to reinstate the archived stop or terminal.");
    }
  },
);

// ============================================================
// ADMIN-ONLY RECONCILIATION OF AN ALREADY-RESTORED ROUTE
// ============================================================

router.post(
  "/records/route/:id/reconcile-archive",
  requireAdmin,
  async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: "A valid route ID is required." });
      return;
    }

    const accessToken = getAccessToken(res);
    if (!accessToken) {
      res.status(401).json({ success: false, message: "Authentication required." });
      return;
    }

    try {
      const { data, error } = await getSupabaseClientForAccessToken(
        accessToken,
      ).rpc("reconcile_restored_route_archive", { p_route_id: id });
      if (error) throw error;
      res.json({ success: true, result: data });
    } catch (error: unknown) {
      const errorRecord = getObjectBody(error);
      const code = errorRecord?.code;

      if (code === "42501") {
        res.status(403).json({
          success: false,
          message: "Administrator access is required to finalize route recovery.",
        });
        return;
      }
      if (code === "40001") {
        res.status(409).json({
          success: false,
          message:
            typeof errorRecord?.message === "string"
              ? errorRecord.message
              : "The route or one of its snapshotted locations no longer matches its original row. Manual review is required.",
        });
        return;
      }
      if (code === "55000") {
        res.status(409).json({
          success: false,
          message:
            typeof errorRecord?.message === "string"
              ? errorRecord.message
              : "This route does not have an open archive operation to reconcile.",
        });
        return;
      }
      if (code === "P0002") {
        res.status(404).json({ success: false, message: "The route could not be found." });
        return;
      }

      sendError(res, error, "Unable to finalize route archive recovery.");
    }
  },
);

// ============================================================
// ADMIN-ONLY ROUTE / STOP / TERMINAL ARCHIVING
// ============================================================

router.delete(
  "/records/:entityType/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    const entityType = parseEntityType(req.params.entityType);
    const id = parseId(req.params.id);
    if (!entityType || id === null) {
      res.status(400).json({
        success: false,
        message: "A valid record type and id are required.",
      });
      return;
    }

    try {
      const result = await callManagementRpc(res, entityType, "archive", id);
      if (!res.headersSent) res.json({ success: true, result });
    } catch (error: unknown) {
      sendError(res, error, "Unable to archive the Route Management record.");
    }
  },
);

// ============================================================
// ADMIN-ONLY TRANSPORT TYPE MANAGEMENT
// ============================================================

router.post(
  "/transport-types",
  requireAdmin,
  async (req: Request, res: Response) => {
    const body = getObjectBody(req.body);
    const payload = body ? filterPayload(body, ["name", "color"]) : null;
    const name = payload?.name;
    const color = payload?.color;

    if (
      !payload ||
      typeof name !== "string" ||
      name.trim().length === 0 ||
      name.trim().length > 80 ||
      typeof color !== "string" ||
      !/^#[0-9A-Fa-f]{3,8}$/.test(color)
    ) {
      res.status(400).json({
        success: false,
        message: "A valid Transport Type name and color are required.",
      });
      return;
    }

    try {
      const result = await callManagementRpc(res, "transport_type", "create", null, {
        name: name.trim(),
        color,
      });
      if (!res.headersSent) res.status(201).json({ success: true, result });
    } catch (error: unknown) {
      sendError(res, error, "Unable to create the Transport Type.");
    }
  },
);

router.patch(
  "/transport-types/:id",
  requireAdmin,
  async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    const body = getObjectBody(req.body);
    const payload = body ? filterPayload(body, ["name", "color"]) : null;
    const name = payload?.name;
    const color = payload?.color;

    if (
      id === null ||
      !payload ||
      typeof name !== "string" ||
      name.trim().length === 0 ||
      name.trim().length > 80 ||
      typeof color !== "string" ||
      !/^#[0-9A-Fa-f]{3,8}$/.test(color)
    ) {
      res.status(400).json({
        success: false,
        message: "A valid Transport Type id, name, and color are required.",
      });
      return;
    }

    try {
      const result = await callManagementRpc(res, "transport_type", "update", id, {
        name: name.trim(),
        color,
      });
      if (!res.headersSent) res.json({ success: true, result });
    } catch (error: unknown) {
      sendError(res, error, "Unable to update the Transport Type.");
    }
  },
);

export default router;
