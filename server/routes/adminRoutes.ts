import { Router, type Request, type Response } from "express";

import adminModerationRoutes from "./adminModerationRoutes.ts";

import requireAdmin from "../middleware/requireAdmin.ts";
import requireAuth from "../middleware/requireAuth.ts";

import {
  applyAdminUserRestriction,
  deleteAdminRoute,
  getAdminRoutes,
  getAdminSummary,
  getAdminUserModerationHistory,
  getAdminUsersPage,
  updateAdminRoute,
  updateAdminUserRole,
  type AdminUserManagementStatus,
  type AdminUserRestrictionAction,
  type AdminUserRole,
} from "../admin.ts";

import {
  getAdminAuditLogsPage,
  type AdminAuditPageSize,
} from "../adminAudit.ts";

import {
  getAdminUnreadNotificationCount,
  listAdminNotifications,
  markAdminNotificationRead,
} from "../adminNotifications.ts";

import {
  parseAdminRouteUpdateInput,
} from "../adminValidation.ts";

import {
  getSupabaseAdminClient,
  getSupabaseClientForAccessToken,
} from "../supabaseClient.ts";

import {
  getAccessToken,
  getRequestBody,
  getVerifiedAdminContext,
  parseRouteId,
  parseUuid,
  sendAdminError,
} from "./adminRouteHelpers.ts";

const router = Router();
const userRestrictionActions = [
  "mute",
  "unmute",
  "ban_temporary",
  "ban_permanent",
  "unban",
] as const satisfies readonly AdminUserRestrictionAction[];

const maximumRestrictionReasonLength = 1000;

// -----------------------------------------------------------------------------
// User Management pagination validation
// -----------------------------------------------------------------------------

const ADMIN_USER_PAGE_SIZES = [
  10,
  25,
  50,
  100,
] as const;

const ADMIN_USER_STATUSES = [
  "all",
  "active",
  "muted",
  "banned",
  "deleted",
] as const;

/**
 * Parses a positive integer from an Express query parameter.
 *
 * Rejects arrays, decimals, negative numbers, zero, and
 * values outside JavaScript's safe integer range.
 */
function parsePositiveIntegerQuery(
  value: unknown,
): number | null {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/.test(value)
  ) {
    return null;
  }

  const parsed = Number(value);

  return Number.isSafeInteger(parsed)
    ? parsed
    : null;
}

/**
 * Validates the selected page size.
 */
function isAdminUserPageSize(
  value: number,
): value is (typeof ADMIN_USER_PAGE_SIZES)[number] {
  return (
    ADMIN_USER_PAGE_SIZES as readonly number[]
  ).includes(value);
}

/**
 * Validates the status filter.
 *
 * Accepts the frontend's labels case-insensitively:
 * All, Active, Muted, Banned, Deleted.
 */
function parseAdminUserStatus(
  value: unknown,
): AdminUserManagementStatus | null {
  if (value === undefined) {
    return "all";
  }

  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim().toLowerCase();

  return (
    ADMIN_USER_STATUSES as readonly string[]
  ).includes(normalized)
    ? normalized as AdminUserManagementStatus
    : null;
}

function isAdminUserRole(
  value: unknown,
): value is AdminUserRole {
  return (
    value === "registered_user" ||
    value === "admin"
  );
}

function isAdminUserRestrictionAction(
  value: unknown,
): value is AdminUserRestrictionAction {
  return (
    typeof value === "string" &&
    userRestrictionActions.includes(
      value as AdminUserRestrictionAction,
    )
  );
}

// -----------------------------------------------------------------------------
// Global authentication and administrator authorization
// -----------------------------------------------------------------------------

router.use(requireAuth, requireAdmin);

// Moderation routes share the same authenticated administrator boundary.
router.use(adminModerationRoutes);

// -----------------------------------------------------------------------------
// Dashboard summary
// -----------------------------------------------------------------------------

router.get(
  "/summary",
  async (_req: Request, res: Response) => {
    const context = getVerifiedAdminContext(res);

    if (!context) return;

    try {
      const summary = await getAdminSummary(
        getSupabaseAdminClient(),
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
      );

      res.json({
        success: true,
        summary,
      });
    } catch (error: unknown) {
      sendAdminError(res, error);
    }
  },
);

// -----------------------------------------------------------------------------
// Audit logs (paginated activity history)
// -----------------------------------------------------------------------------

router.get(
  "/audit-logs",
  async (req: Request, res: Response) => {
    const context = getVerifiedAdminContext(res);

    if (!context) return;

    const rawPage = req.query.page;
    const page =
      rawPage === undefined
        ? 1
        : parsePositiveIntegerQuery(rawPage);

    if (page === null) {
      res.status(400).json({
        success: false,
        message: "Page must be a positive integer.",
      });
      return;
    }

    const rawPageSize = req.query.pageSize;
    const pageSize =
      rawPageSize === undefined
        ? 25
        : parsePositiveIntegerQuery(rawPageSize);

    if (
      pageSize === null ||
      !isAdminUserPageSize(pageSize)
    ) {
      res.status(400).json({
        success: false,
        message: "Page size must be 10, 25, 50, or 100.",
      });
      return;
    }

    const rawSearch = req.query.search;

    if (
      rawSearch !== undefined &&
      typeof rawSearch !== "string"
    ) {
      res.status(400).json({
        success: false,
        message: "Search must be a single text value.",
      });
      return;
    }

    const search =
      typeof rawSearch === "string" ? rawSearch.trim() : "";

    if (search.length > 100) {
      res.status(400).json({
        success: false,
        message: "Search text cannot exceed 100 characters.",
      });
      return;
    }

    const rawCategory = req.query.category;

    if (
      rawCategory !== undefined &&
      typeof rawCategory !== "string"
    ) {
      res.status(400).json({
        success: false,
        message: "Category must be a single text value.",
      });
      return;
    }

    const category =
      typeof rawCategory === "string" && rawCategory.trim()
        ? rawCategory.trim()
        : "all";

    res.setHeader("Cache-Control", "no-store");

    try {
      const auditPage = await getAdminAuditLogsPage(
        getSupabaseAdminClient(),
        {
          page,
          pageSize: pageSize as AdminAuditPageSize,
          search,
          category,
        },
      );

      res.json({
        success: true,
        ...auditPage,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load admin audit logs.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Routes
// -----------------------------------------------------------------------------

router.get(
  "/routes",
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
      const routes = await getAdminRoutes(
        getSupabaseClientForAccessToken(accessToken),
      );

      res.json({
        success: true,
        routes,
      });
    } catch (error: unknown) {
      sendAdminError(res, error);
    }
  },
);

router.patch(
  "/routes/:id",
  async (req: Request, res: Response) => {
    const id = parseRouteId(req.params.id);

    if (id === null) {
      res.status(400).json({
        success: false,
        message: "A valid route id is required.",
      });

      return;
    }

    const parsed = parseAdminRouteUpdateInput(req.body);
    const routeUpdate = parsed.data;

    if (parsed.error || routeUpdate === null) {
      res.status(400).json({
        success: false,
        message:
          parsed.error ?? "Valid route update details are required.",
      });

      return;
    }

    const accessToken = getAccessToken(res);

    if (!accessToken) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });

      return;
    }

    try {
      await updateAdminRoute(
        getSupabaseClientForAccessToken(accessToken),
        id,
        routeUpdate,
      );

      res.json({
        success: true,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to update the route.",
      );
    }
  },
);

router.delete(
  "/routes/:id",
  async (req: Request, res: Response) => {
    const id = parseRouteId(req.params.id);

    if (id === null) {
      res.status(400).json({
        success: false,
        message: "A valid route id is required.",
      });

      return;
    }

    const accessToken = getAccessToken(res);

    if (!accessToken) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });

      return;
    }

    try {
      await deleteAdminRoute(
        getSupabaseClientForAccessToken(accessToken),
        id,
      );

      res.json({
        success: true,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to delete the route.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// User Management: paginated account listing
// -----------------------------------------------------------------------------
//
// Supported query parameters:
//
// page       = 1
// pageSize   = 25
// search     = optional search text
// status     = all | active | muted | banned | deleted
//
// The database RPC performs:
//
// - Administrator verification.
// - Server-side search.
// - Server-side status filtering.
// - Exact matching account count.
// - Database-side pagination.
// - Effective ban and mute calculation.
// - Uploaded profile-photo lookup.
//
// The backend resolves public profile-photo URLs using:
//
// profile-photos/{userId}/profile
//
// Google photo metadata is used as a fallback.
//
// The endpoint never exposes usernames as display fields.
// Username is returned internally as searchUsername only.
//

router.get(
  "/users",
  async (req: Request, res: Response) => {
    const context = getVerifiedAdminContext(res);

    if (!context) return;

    const rawPage = req.query.page;

    const page =
      rawPage === undefined
        ? 1
        : parsePositiveIntegerQuery(rawPage);

    if (page === null) {
      res.status(400).json({
        success: false,
        message: "Page must be a positive integer.",
      });

      return;
    }

    const rawPageSize = req.query.pageSize;

    const pageSize =
      rawPageSize === undefined
        ? 25
        : parsePositiveIntegerQuery(rawPageSize);

    if (
      pageSize === null ||
      !isAdminUserPageSize(pageSize)
    ) {
      res.status(400).json({
        success: false,
        message:
          "Page size must be 10, 25, 50, or 100.",
      });

      return;
    }

    const rawSearch = req.query.search;

    if (
      rawSearch !== undefined &&
      typeof rawSearch !== "string"
    ) {
      res.status(400).json({
        success: false,
        message: "Search must be a single text value.",
      });

      return;
    }

    const search =
      typeof rawSearch === "string"
        ? rawSearch.trim()
        : "";

    if (search.length > 100) {
      res.status(400).json({
        success: false,
        message:
          "Search text cannot exceed 100 characters.",
      });

      return;
    }

    const status = parseAdminUserStatus(
      req.query.status,
    );

    if (status === null) {
      res.status(400).json({
        success: false,
        message:
          "Status must be all, active, muted, banned, or deleted.",
      });

      return;
    }

    try {
      const usersPage = await getAdminUsersPage(
        getSupabaseAdminClient(),
        context.adminUserId,
        {
          page,
          pageSize,
          search,
          status,
        },
      );

      res.json({
        success: true,
        ...usersPage,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load user accounts.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// User Management: role assignment
// -----------------------------------------------------------------------------
//
// Only these roles are accepted:
// - registered_user
// - admin
//
// The database RPC performs:
// - Administrator verification.
// - Deleted-actor protection.
// - Deleted-target promotion protection.
// - Effective-ban promotion protection.
// - Last-administrator protection.
// - Self-demotion protection.
// - Transactional audit insertion.
//
// Do not insert a second audit entry here.

router.patch(
  "/users/:id/role",
  async (req: Request, res: Response) => {
    const userId = parseUuid(req.params.id);
    const body = getRequestBody(req.body);

    const role = body?.role;

    if (!userId || !isAdminUserRole(role)) {
      res.status(400).json({
        success: false,
        message:
          "A valid user id and supported account role are required.",
      });

      return;
    }

    const context = getVerifiedAdminContext(res);

    if (!context) return;

    try {
      await updateAdminUserRole(
        getSupabaseAdminClient(),
        context.adminUserId,
        userId,
        role,
      );

      res.json({
        success: true,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to update the user's role.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// User Management: restriction management
// -----------------------------------------------------------------------------
//
// Supported actions:
// - mute
// - unmute
// - ban_temporary
// - ban_permanent
// - unban
//
// Expected request body:
// {
//   action: "mute",
//   durationSeconds: 86400 | null,
//   reason: "Reason"
// }
//
// Duration rules are ultimately enforced by the database RPC.
// A null mute duration means an indefinite mute.
//
// The database RPC changes the moderation row and writes the audit
// event transactionally. Auth synchronization occurs afterward for
// ban-related actions only.
//
// No separate recordAdminAudit() call is permitted here.

router.post(
  "/users/:id/restrictions",
  async (req: Request, res: Response) => {
    const userId = parseUuid(req.params.id);
    const body = getRequestBody(req.body);

    if (!userId || !body) {
      res.status(400).json({
        success: false,
        message: "Valid user restriction details are required.",
      });

      return;
    }

    const action = body.action;
    const durationValue = body.durationSeconds;
    const reasonValue = body.reason;

    if (!isAdminUserRestrictionAction(action)) {
      res.status(400).json({
        success: false,
        message: "A supported moderation action is required.",
      });

      return;
    }

    const durationSeconds =
      durationValue === undefined
        ? null
        : durationValue;

    if (
      durationSeconds !== null &&
      (
        typeof durationSeconds !== "number" ||
        !Number.isSafeInteger(durationSeconds)
      )
    ) {
      res.status(400).json({
        success: false,
        message:
          "Duration must be a whole number of seconds or null.",
      });

      return;
    }

    const reason =
      reasonValue === undefined
        ? null
        : reasonValue;

    if (
      reason !== null &&
      typeof reason !== "string"
    ) {
      res.status(400).json({
        success: false,
        message: "The restriction reason must be text.",
      });

      return;
    }

    if (
      typeof reason === "string" &&
      reason.length > maximumRestrictionReasonLength
    ) {
      res.status(400).json({
        success: false,
        message:
          `Restriction reasons cannot exceed ${maximumRestrictionReasonLength} characters.`,
      });

      return;
    }

    const context = getVerifiedAdminContext(res);

    if (!context) return;

    if (userId === context.adminUserId) {
      res.status(403).json({
        success: false,
        message: "You cannot modify your own moderation status.",
      });
      return;
    }

    const trimmedReason = typeof reason === "string" ? reason.trim() : "";
    const requiresReason =
      action === "mute" ||
      action === "ban_temporary" ||
      action === "ban_permanent";

    if (requiresReason && !trimmedReason) {
      res.status(400).json({
        success: false,
        message: "A reason is required for this restriction.",
      });
      return;
    }

    const minDurationSeconds = 60;
    const maxDurationSeconds = 365 * 24 * 60 * 60;

    if (action === "ban_temporary") {
      if (
        durationSeconds === null ||
        durationSeconds < minDurationSeconds ||
        durationSeconds > maxDurationSeconds
      ) {
        res.status(400).json({
          success: false,
          message:
            "A temporary ban duration must be between 60 seconds and 365 days.",
        });
        return;
      }
    } else if (action === "mute") {
      if (
        durationSeconds !== null &&
        (durationSeconds < minDurationSeconds ||
          durationSeconds > maxDurationSeconds)
      ) {
        res.status(400).json({
          success: false,
          message:
            "A temporary mute duration must be between 60 seconds and 365 days.",
        });
        return;
      }
    } else if (durationSeconds !== null) {
      res.status(400).json({
        success: false,
        message: "This moderation action must not include a duration.",
      });
      return;
    }

    try {
      const restriction = await applyAdminUserRestriction(
        getSupabaseAdminClient(),
        context.adminUserId,
        userId,
        action,
        durationSeconds,
        trimmedReason || null,
      );

      res.json({
        success: true,
        restriction,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to update the user's restrictions.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// User Management: moderation history
// -----------------------------------------------------------------------------
//
// History comes from admin_audit_logs.
// The verified database RPCs already create the entries atomically.

router.get(
  "/users/:id/moderation-history",
  async (req: Request, res: Response) => {
    const userId = parseUuid(req.params.id);

    if (!userId) {
      res.status(400).json({
        success: false,
        message: "A valid user id is required.",
      });

      return;
    }

    const context = getVerifiedAdminContext(res);

    if (!context) return;

    try {
      const history = await getAdminUserModerationHistory(
        getSupabaseAdminClient(),
        userId,
      );

      res.json({
        success: true,
        history,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load the user's moderation history.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Admin notifications
// -----------------------------------------------------------------------------

router.get(
  "/notifications",
  async (_req: Request, res: Response) => {
    const context = getVerifiedAdminContext(res);

    if (!context) return;

    try {
      const result = await listAdminNotifications(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        context.adminUserId,
      );

      res.json({
        success: true,
        ...result,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load admin notifications.",
      );
    }
  },
);

router.get(
  "/notifications/unread-count",
  async (_req: Request, res: Response) => {
    const context = getVerifiedAdminContext(res);

    if (!context) return;

    try {
      const unreadCount =
        await getAdminUnreadNotificationCount(
          getSupabaseClientForAccessToken(
            context.accessToken,
          ),
          context.adminUserId,
        );

      res.json({
        success: true,
        unreadCount,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load the unread notification count.",
      );
    }
  },
);

router.patch(
  "/notifications/:id/read",
  async (req: Request, res: Response) => {
    const notificationId = parseUuid(req.params.id);

    if (!notificationId) {
      res.status(400).json({
        success: false,
        message: "A valid notification id is required.",
      });

      return;
    }

    const context = getVerifiedAdminContext(res);

    if (!context) return;

    try {
      await markAdminNotificationRead(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        context.adminUserId,
        notificationId,
      );

      res.json({
        success: true,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to mark the notification as read.",
      );
    }
  },
);

export default router;
