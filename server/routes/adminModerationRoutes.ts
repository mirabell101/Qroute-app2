import { Router, type Request, type Response } from "express";

import {
  getAdminCommunityPosts,
  getAdminReports,
  updateAdminReportStatus,
  applyAdminUserRestrictionFromCommunityReport,
} from "../admin.ts";

import {
  reviewAdminReportsForTarget,
} from "../admin/reports.ts";

import {
  deleteAdminPostFromPostManagement,
  restoreAdminPostFromPostManagement,
  restoreReportedPostFromReportsManagement,
  setPostManagementPostVisibility,
  setReportedPostVisibilityFromReportsManagement,
  softDeleteReportedPostFromReportsManagement,
} from "../admin/community.ts";

import {
  getAdminMapReports,
  getAdminMapReportTargetManagementState,
  applyAdminMapReportTargetAction,
} from "../admin/mapReports.ts";

import {
  getAdminPendingReportCounts,
} from "../admin/pendingReports.ts";

import {
  getAdminMapImagesForLocation,
  getAdminMapImagesForProposal,
  getAdminRouteChangeProposalPhotoQueue,
} from "../adminMapImages.ts";

import {
  getSupabaseAdminClient,
  getSupabaseClientForAccessToken,
} from "../supabaseClient.ts";

import { publishApprovedMapImageById } from "../mapImagePublishing.ts";

import {
  downloadCommunityPhoto,
  parsePhotoIndex,
  resolvePhotoPath,
  sendCommunityPhoto,
} from "../communityPhotos.ts";

import {
  getAdminUserId,
  getRequestBody,
  getSingleRouteParam,
  getVerifiedAdminContext,
  parseRouteId,
  parseUuid,
  recordAdminAudit,
  sendAdminError,
} from "./adminRouteHelpers.ts";

const router = Router();

const ADMIN_NOTE_MAX_LENGTH = 2000;

type CommunityPostModerationSource =
  | "reports_management"
  | "post_management";

// -----------------------------------------------------------------------------
// Shared validation helpers
// -----------------------------------------------------------------------------

function parseRequiredAdminNote(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalizedNote = value.trim();

  if (
    normalizedNote.length === 0 ||
    normalizedNote.length > ADMIN_NOTE_MAX_LENGTH
  ) {
    return null;
  }

  return normalizedNote;
}

function isCommunityPostModerationSource(
  value: unknown,
): value is CommunityPostModerationSource {
  return (
    value === "reports_management" ||
    value === "post_management"
  );
}

function hasOnlyBodyKeys(
  body: Record<string, unknown>,
  allowedKeys: string[],
): boolean {
  return Object.keys(body).every((key) =>
    allowedKeys.includes(key),
  );
}

// -----------------------------------------------------------------------------
// Map-image moderation errors
// -----------------------------------------------------------------------------

/**
 * Handles SQL errors returned by public.moderate_map_image().
 *
 * The database function remains responsible for authorization,
 * image eligibility, parent eligibility, and transactional auditing.
 */
function sendMapImageModerationError(
  res: Response,
  error: unknown,
): void {
  const errorRecord = getRequestBody(error);
  const code = errorRecord?.code;
  const message = errorRecord?.message;

  if (code === "42501") {
    if (
      message ===
        "Approve the associated route-change proposal before approving its photographs." ||
      message ===
        "The associated stop or terminal is not approved and publicly available."
    ) {
      res.status(409).json({
        success: false,
        message:
          typeof message === "string"
            ? message
            : "The associated location is not yet eligible for image approval.",
      });
      return;
    }

    res.status(403).json({
      success: false,
      message:
        "You are not authorized to perform this image moderation action.",
    });
    return;
  }

  if (code === "P0002") {
    res.status(404).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The requested image was not found or is no longer available.",
    });
    return;
  }

  if (code === "40001") {
    res.status(409).json({
      success: false,
      message:
        "The image or its associated location changed during moderation. Refresh the review and try again.",
    });
    return;
  }

  if (code === "22023" || code === "23514") {
    res.status(400).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The requested image moderation action is invalid.",
    });
    return;
  }

  sendAdminError(
    res,
    error,
    "Unable to moderate the map image.",
  );
}

// -----------------------------------------------------------------------------
// Map Report errors
// -----------------------------------------------------------------------------

function sendMapReportStatusError(
  res: Response,
  error: unknown,
): void {
  const errorRecord = getRequestBody(error);
  const code = errorRecord?.code;
  const message = errorRecord?.message;

  if (code === "42501") {
    res.status(403).json({
      success: false,
      message: "Administrator access is required.",
    });
    return;
  }

  if (code === "P0002") {
    res.status(404).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "Map report not found.",
    });
    return;
  }

  if (code === "22023") {
    res.status(400).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "Invalid Map Report operation.",
    });
    return;
  }

  if (code === "55000" || code === "40001") {
    res.status(409).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The reported target or report state changed. Refresh and try again.",
    });
    return;
  }

  sendAdminError(
    res,
    error,
    "Unable to complete the Map Report operation.",
  );
}

// -----------------------------------------------------------------------------
// Community Post moderation errors
// -----------------------------------------------------------------------------

/**
 * Converts known database moderation errors into appropriate HTTP responses.
 *
 * The RPC remains responsible for enforcing administrator authorization,
 * note validation, post state, and transactional audit insertion.
 */
function sendCommunityPostModerationError(
  res: Response,
  error: unknown,
  fallbackMessage: string,
): void {
  const errorRecord = getRequestBody(error);
  const code = errorRecord?.code;
  const message = errorRecord?.message;

  if (code === "42501") {
    res.status(403).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "You are not authorized to moderate this community post.",
    });
    return;
  }

  if (code === "P0002") {
    res.status(404).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The community post was not found.",
    });
    return;
  }

  if (code === "22023" || code === "23514") {
    res.status(400).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The community post moderation request is invalid.",
    });
    return;
  }

  if (
    code === "55000" ||
    code === "40001" ||
    code === "23505"
  ) {
    res.status(409).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The community post moderation state changed. Refresh the report and try again.",
    });
    return;
  }

  sendAdminError(res, error, fallbackMessage);
}
// -----------------------------------------------------------------------------
// Community Comment moderation errors
// -----------------------------------------------------------------------------

/**
 * Converts known database errors returned by the transactional
 * Reports Management comment soft-delete RPC.
 *
 * The database RPC remains responsible for:
 * - Administrator authorization.
 * - Reported-comment eligibility.
 * - Administrator note validation.
 * - Soft deletion.
 * - Transactional audit insertion.
 */
function sendCommunityCommentModerationError(
  res: Response,
  error: unknown,
): void {
  const errorRecord = getRequestBody(error);
  const code = errorRecord?.code;
  const message = errorRecord?.message;

  if (code === "42501") {
    res.status(403).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "You are not authorized to moderate this community comment.",
    });
    return;
  }

  if (code === "P0002") {
    res.status(404).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The reported community comment was not found.",
    });
    return;
  }

  if (code === "22023" || code === "23514") {
    res.status(400).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The community comment moderation request is invalid.",
    });
    return;
  }

  if (
    code === "55000" ||
    code === "40001" ||
    code === "23505"
  ) {
    res.status(409).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The community comment moderation state changed. Refresh the report and try again.",
    });
    return;
  }

  sendAdminError(
    res,
    error,
    "Unable to moderate the reported community comment.",
  );
}

// -----------------------------------------------------------------------------
// Community Report review errors
// -----------------------------------------------------------------------------

/**
 * Converts known database errors returned by the grouped Community
 * Reports review RPC into appropriate HTTP responses.
 *
 * The RPC owns the entire Reviewed transaction:
 * report updates, audit insertion, and reporter notifications.
 */
function sendCommunityReportReviewError(
  res: Response,
  error: unknown,
): void {
  const errorRecord = getRequestBody(error);
  const code = errorRecord?.code;
  const message = errorRecord?.message;

  if (code === "42501") {
    res.status(403).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "Administrator access is required.",
    });
    return;
  }

  if (code === "P0002") {
    res.status(404).json({
      success: false,
      message: "Community report not found.",
    });
    return;
  }

  if (code === "22023") {
    res.status(400).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "Invalid community report review request.",
    });
    return;
  }

  if (code === "40001") {
    res.status(409).json({
      success: false,
      message:
        typeof message === "string"
          ? message
          : "The report target changed during review. Refresh and try again.",
    });
    return;
  }

  sendAdminError(
    res,
    error,
    "Unable to review the community reports.",
  );
}

// -----------------------------------------------------------------------------
// Map Images: standalone stop / terminal photographs
// -----------------------------------------------------------------------------

/**
 * GET /api/admin/map-images/locations/:entityType/:id
 *
 * The returned records contain:
 * - Image metadata.
 * - Moderation state.
 * - Contributor ID.
 * - A short-lived signed URL from private Storage.
 *
 * Proposal-associated photographs are deliberately excluded.
 *
 * The authenticated administrator client is used so the existing
 * map_images and Storage RLS policies remain active.
 *
 * Deleted images are omitted from this review response.
 */
router.get(
  "/map-images/proposal-queue",
  async (_req: Request, res: Response) => {
    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      const images = await getAdminRouteChangeProposalPhotoQueue(
        getSupabaseClientForAccessToken(context.accessToken),
      );

      res.json({
        success: true,
        images,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load pending route-change photographs.",
      );
    }
  },
);

router.get(
  "/map-images/locations/:entityType/:id",
  async (req: Request, res: Response) => {
    const locationType = getSingleRouteParam(
      req.params.entityType,
    );

    const id = parseRouteId(
      getSingleRouteParam(req.params.id),
    );

    if (
      id === null ||
      (locationType !== "terminal" && locationType !== "stop")
    ) {
      res.status(400).json({
        success: false,
        message: "A valid location type and ID are required.",
      });
      return;
    }

    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      const images = await getAdminMapImagesForLocation(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        locationType,
        id,
      );

      res.json({
        success: true,
        images,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load the location photographs.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Map Images: route-change proposal photographs
// -----------------------------------------------------------------------------

/**
 * GET /api/admin/map-images/proposals/:id
 *
 * Returns photographs specifically attached to the selected
 * route-change proposal.
 *
 * Proposal point order is preserved in the response so the frontend
 * can group photographs under their corresponding proposed route locations.
 *
 * Independent photographs attached to existing stops or terminals
 * are never included.
 */
router.get(
  "/map-images/proposals/:id",
  async (req: Request, res: Response) => {
    const proposalId = parseRouteId(
      getSingleRouteParam(req.params.id),
    );

    if (proposalId === null) {
      res.status(400).json({
        success: false,
        message:
          "A valid route-change proposal ID is required.",
      });
      return;
    }

    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      const images = await getAdminMapImagesForProposal(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        proposalId,
      );

      res.json({
        success: true,
        images,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load route proposal photographs.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Map Images: individual image moderation
// -----------------------------------------------------------------------------

/**
 * POST /api/admin/map-images/:id/moderation
 *
 * Request:
 * {
 *   "action": "approve" | "reject",
 *   "moderation_note": "Optional note"
 * }
 *
 * The database RPC is authoritative for:
 * - Administrator authorization.
 * - Image ownership and parent association.
 * - Pending-image eligibility.
 * - Location eligibility.
 * - Proposal eligibility.
 * - Moderation state updates.
 * - Reviewer identity and timestamp.
 * - Transactional audit insertion.
 *
 * Do NOT use the service-role client for this RPC.
 * Do NOT insert a separate audit event here.
 *
 * Public Storage publication is handled separately after
 * a successful database approval.
 */
router.post(
  "/map-images/:id/moderation",
  async (req: Request, res: Response) => {
    const imageId = parseRouteId(
      getSingleRouteParam(req.params.id),
    );

    const body = getRequestBody(req.body);
    const action = body?.action;
    const moderationNote = body?.moderation_note;

    if (
      imageId === null ||
      !body ||
      (action !== "approve" && action !== "reject") ||
      Object.keys(body).some(
        (key) =>
          !["action", "moderation_note"].includes(key),
      ) ||
      (
        moderationNote !== undefined &&
        moderationNote !== null &&
        (
          typeof moderationNote !== "string" ||
          moderationNote.length > 500
        )
      )
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid image ID, moderation action, and optional moderation note are required.",
      });
      return;
    }

    const context = getVerifiedAdminContext(res);
    if (!context) return;

    try {
      const { data, error } =
        await getSupabaseClientForAccessToken(
          context.accessToken,
        ).rpc("moderate_map_image", {
          p_image_id: imageId,
          p_action: action,
          p_moderation_note:
            typeof moderationNote === "string"
              ? moderationNote.trim()
              : null,
        });

      if (error) throw error;

      // The authenticated moderation RPC remains authoritative for approval,
      // parent eligibility, reviewer identity, and transactional auditing.
      // Only after it succeeds do we use the privileged server client to copy
      // an approved image to the public bucket and finalize its public path.
      const publication =
        action === "approve"
          ? await publishApprovedMapImageById(
              getSupabaseAdminClient(),
              imageId,
            )
          : null;

      res.setHeader("Cache-Control", "no-store");

      res.json({
        success: true,
        result: data,
        ...(publication ? { publication } : {}),
      });
    } catch (error: unknown) {
      sendMapImageModerationError(res, error);
    }
  },
);

// -----------------------------------------------------------------------------
// Map Images: retry public publication
// -----------------------------------------------------------------------------

/**
 * POST /api/admin/map-images/:id/publication/retry
 *
 * This endpoint is protected by the router-wide requireAuth and
 * requireAdmin middleware. The publication helper only selects
 * already-approved, active images that have not yet been published.
 *
 * The database publication RPC revalidates the image and its parent
 * before writing public_storage_path.
 *
 * This is intended for retrying a transient Storage-copy or
 * publication-finalization failure. It does not change moderation
 * state and does not create another moderation audit event.
 */
router.post(
  "/map-images/:id/publication/retry",
  async (req: Request, res: Response) => {
    const imageId = parseRouteId(
      getSingleRouteParam(req.params.id),
    );

    const context = getVerifiedAdminContext(res);
    if (!context) return;

    if (imageId === null) {
      res.status(400).json({
        success: false,
        message: "A valid map-image ID is required.",
      });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    try {
      const publication = await publishApprovedMapImageById(
        getSupabaseAdminClient(),
        imageId,
      );

      res.json({
        success: true,
        publication,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to retry map-image publication.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Community Posts: administrator retrieval
// -----------------------------------------------------------------------------

/**
 * GET /api/admin/posts
 *
 * Includes visible, hidden, and soft-deleted posts for administrator review.
 */
router.get(
  "/posts",
  async (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");

    try {
      const posts = await getAdminCommunityPosts(
        getSupabaseAdminClient(),
      );

      res.json({
        success: true,
        posts,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load community posts.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Community Posts: exact moderation state
// -----------------------------------------------------------------------------

/**
 * GET /api/admin/posts/:id/moderation-state
 *
 * Returns the current moderation state for one exact community post.
 *
 * This endpoint includes soft-deleted posts so Reports Management can
 * inspect and reinstate them even though they are excluded from the
 * public Community feed.
 */
router.get(
  "/posts/:id/moderation-state",
  async (req: Request, res: Response) => {
    const postId = parseUuid(
      getSingleRouteParam(req.params.id),
    );

    if (!postId) {
      res.status(400).json({
        success: false,
        message: "A valid community post ID is required.",
      });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    try {
      const { data: post, error } = await getSupabaseAdminClient()
        .from("community_posts")
        .select("id, is_hidden, is_deleted")
        .eq("id", postId)
        .maybeSingle();

      if (error) throw error;

      if (!post) {
        res.status(404).json({
          success: false,
          message: "The reported community post no longer exists.",
        });
        return;
      }

      if (
        typeof post.is_hidden !== "boolean" ||
        typeof post.is_deleted !== "boolean"
      ) {
        throw new Error(
          "The reported post returned invalid moderation state.",
        );
      }

      res.json({
        success: true,
        post: {
          id: post.id,
          isHidden: post.is_hidden,
          isDeleted: post.is_deleted,
        },
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load the reported post's moderation state.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Community Comments: exact moderation state
// -----------------------------------------------------------------------------

/**
 * GET /api/admin/comments/:id/moderation-state
 *
 * Returns the current moderation state of one exact reported comment.
 *
 * Only comments associated with at least one Community Comment report
 * are available through this Reports Management endpoint.
 *
 * Soft-deleted comments remain retrievable for moderation review.
 */
router.get(
  "/comments/:id/moderation-state",
  async (req: Request, res: Response) => {
    const commentId = parseUuid(
      getSingleRouteParam(req.params.id),
    );

    if (!commentId) {
      res.status(400).json({
        success: false,
        message: "A valid community comment ID is required.",
      });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    try {
      const adminClient = getSupabaseAdminClient();

      // Confirm this comment is associated with a Community Comment report.
      const { data: report, error: reportError } = await adminClient
        .from("community_reports")
        .select("id")
        .eq("target_type", "comment")
        .eq("comment_id", commentId)
        .limit(1)
        .maybeSingle();

      if (reportError) throw reportError;

      if (!report) {
        res.status(404).json({
          success: false,
          message: "The reported community comment was not found.",
        });
        return;
      }

      const { data: comment, error: commentError } = await adminClient
        .from("community_post_comments")
        .select("id, post_id, author_id, is_deleted")
        .eq("id", commentId)
        .maybeSingle();

      if (commentError) throw commentError;

      if (!comment) {
        res.status(404).json({
          success: false,
          message: "The reported community comment no longer exists.",
        });
        return;
      }

      if (
        typeof comment.id !== "string" ||
        typeof comment.post_id !== "string" ||
        typeof comment.author_id !== "string" ||
        typeof comment.is_deleted !== "boolean"
      ) {
        throw new Error(
          "The reported comment returned invalid moderation state.",
        );
      }

      res.json({
        success: true,
        comment: {
          id: comment.id,
          postId: comment.post_id,
          authorId: comment.author_id,
          isDeleted: comment.is_deleted,
        },
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load the reported comment's moderation state.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Community Comments: Reports Management soft deletion
// -----------------------------------------------------------------------------

/**
 * DELETE /api/admin/comments/:id
 *
 * Required body:
 * {
 *   "adminNote": "Reason for soft deletion"
 * }
 *
 * This endpoint exclusively uses the Reports Management comment RPC.
 *
 * It does not:
 * - Hide or unhide comments.
 * - Restore comments.
 * - Physically delete comments.
 * - Create a separate best-effort audit event.
 *
 * The database RPC handles soft deletion and audit insertion
 * in the same transaction.
 */
router.delete(
  "/comments/:id",
  async (req: Request, res: Response) => {
    const commentId = parseUuid(
      getSingleRouteParam(req.params.id),
    );

    const body = getRequestBody(req.body);
    const adminNote = parseRequiredAdminNote(body?.adminNote);

    if (
      !commentId ||
      !body ||
      !adminNote ||
      !hasOnlyBodyKeys(body, ["adminNote"])
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid comment ID and nonblank administrator note of no more than 2000 characters are required.",
      });
      return;
    }

    const adminUserId = getAdminUserId(res);

    if (!adminUserId) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    res.setHeader("Cache-Control", "no-store");

    try {
      const { data, error } = await getSupabaseAdminClient().rpc(
        "admin_soft_delete_reported_comment",
        {
          p_comment_id: commentId,
          p_admin_user_id: adminUserId,
          p_admin_note: adminNote,
        },
      );

      if (error) throw error;

      const result = getRequestBody(data);

      if (
        !result ||
        result.success !== true ||
        result.commentId !== commentId ||
        typeof result.postId !== "string" ||
        result.isDeleted !== true ||
        typeof result.changed !== "boolean"
      ) {
        throw new Error(
          "The comment soft-delete RPC returned an invalid response.",
        );
      }

      res.json({
        success: true,
        changed: result.changed,
        comment: {
          id: commentId,
          postId: result.postId,
          isDeleted: true,
        },
      });
    } catch (error: unknown) {
      sendCommunityCommentModerationError(res, error);
    }
  },
);

// -----------------------------------------------------------------------------
// Community Reports: administrator retrieval
// -----------------------------------------------------------------------------

router.get(
  "/reports",
  async (_req: Request, res: Response) => {
    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      const reports = await getAdminReports(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        getSupabaseAdminClient(),
      );

      res.json({
        success: true,
        reports,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load community reports.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Community Reports: status updates
// -----------------------------------------------------------------------------

/**
 * PATCH /api/admin/reports/:id
 *
 * Reviewed:
 * - Uses the dedicated service-role database RPC.
 * - Updates all Pending reports for the exact same target.
 * - Sends one notification to each distinct eligible reporter.
 * - Inserts the audit event in the same transaction.
 *
 * Pending and Dismissed:
 * - Retain the existing single-report update.
 * - Retain their existing best-effort audit behavior.
 */
router.patch(
  "/reports/:id",
  async (req: Request, res: Response) => {
    const id = parseRouteId(
      getSingleRouteParam(req.params.id),
    );

    const body = getRequestBody(req.body);
    const status = body?.status;

    if (
      id === null ||
      (
        status !== "Pending" &&
        status !== "Reviewed" &&
        status !== "Dismissed"
      )
    ) {
      res.status(400).json({
        success: false,
        message: "A valid report ID and status are required.",
      });
      return;
    }

    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      // Reviewed uses the dedicated transactional database RPC.
      // Do not separately call recordAdminAudit for this operation.
      if (status === "Reviewed") {
        const result = await reviewAdminReportsForTarget(
          getSupabaseAdminClient(),
          id,
          context.adminUserId,
        );

        res.json({
          success: true,
          updatedReportIds: result.updatedReportIds,
          updatedCount: result.updatedCount,
          notificationCount: result.notificationCount,
        });

        return;
      }

      // Pending and Dismissed retain their original
      // single-report update behavior.
      const statusUpdate = await updateAdminReportStatus(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        id,
        status,
      );

      const updatedCount = statusUpdate.updatedReportIds.length;

      // Existing best-effort audit behavior stays for these
      // single-report operations.
      if (updatedCount > 0) {
        await recordAdminAudit({
          adminUserId: context.adminUserId,
          categoryKey: "report_management",
          actionKey: "report_status_updated",
          actionTitle: "Report status updated",
          description:
            `Changed report #${id} status to ${status}.`,
          targetType: "report",
          targetId: String(id),
          targetLabel: `Report #${id}`,
          metadata: {
            reportId: id,
            newStatus: status,
            targetType: statusUpdate.targetType,
            targetId: statusUpdate.targetId,
            updatedReportIds: statusUpdate.updatedReportIds,
            updatedReportCount: updatedCount,
          },
        });
      }

      res.json({
        success: true,
        updatedReportIds: statusUpdate.updatedReportIds,
        updatedCount,
        notificationCount: 0,
      });
    } catch (error: unknown) {
      if (status === "Reviewed") {
        sendCommunityReportReviewError(res, error);
        return;
      }

      sendAdminError(
        res,
        error,
        "Unable to update the community report.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Reports: shared pending counts
// -----------------------------------------------------------------------------

/**
 * GET /api/admin/reports/pending-counts
 *
 * Returns aggregate counts only. Community Reports use the authenticated
 * administrator client, while Map Reports use the trusted backend client.
 *
 * No report records or reporter information are returned.
 */
router.get(
  "/reports/pending-counts",
  async (_req: Request, res: Response) => {
    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      const pendingCounts = await getAdminPendingReportCounts(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        getSupabaseAdminClient(),
      );

      res.json({
        success: true,
        ...pendingCounts,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load pending report counts.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Community Posts: soft deletion
// -----------------------------------------------------------------------------

/**
 * DELETE /api/admin/posts/:id
 *
 * Required body:
 * {
 *   "source": "reports_management" | "post_management",
 *   "adminNote": "Reason for soft deletion"
 * }
 *
 * Both sources use separate transactional RPCs.
 *
 * Neither path physically deletes the post or removes photos from Storage.
 */
router.delete(
  "/posts/:id",
  async (req: Request, res: Response) => {
    const postId = parseUuid(
      getSingleRouteParam(req.params.id),
    );

    const body = getRequestBody(req.body);
    const source = body?.source;
    const adminNote = parseRequiredAdminNote(body?.adminNote);

    if (
      !postId ||
      !body ||
      !isCommunityPostModerationSource(source) ||
      !adminNote ||
      !hasOnlyBodyKeys(body, ["source", "adminNote"])
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid post ID, moderation source, and nonblank administrator note of no more than 2000 characters are required.",
      });
      return;
    }

    const adminUserId = getAdminUserId(res);

    if (!adminUserId) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    try {
      const adminClient = getSupabaseAdminClient();

      if (source === "reports_management") {
        await softDeleteReportedPostFromReportsManagement(
          adminClient,
          postId,
          adminUserId,
          adminNote,
        );
      } else {
        await deleteAdminPostFromPostManagement(
          adminClient,
          postId,
          adminUserId,
          adminNote,
        );
      }

      res.json({
        success: true,
      });
    } catch (error: unknown) {
      sendCommunityPostModerationError(
        res,
        error,
        "Unable to soft-delete the community post.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Community Posts: reinstatement
// -----------------------------------------------------------------------------

/**
 * POST /api/admin/posts/:id/reinstate
 *
 * Required body:
 * {
 *   "source": "reports_management" | "post_management",
 *   "adminNote": "Reason for reinstatement"
 * }
 *
 * Reinstatement restores the existing post record. Its ID, comments,
 * votes, reports, and photos are retained.
 */
router.post(
  "/posts/:id/reinstate",
  async (req: Request, res: Response) => {
    const postId = parseUuid(
      getSingleRouteParam(req.params.id),
    );

    const body = getRequestBody(req.body);
    const source = body?.source;
    const adminNote = parseRequiredAdminNote(body?.adminNote);

    if (
      !postId ||
      !body ||
      !isCommunityPostModerationSource(source) ||
      !adminNote ||
      !hasOnlyBodyKeys(body, ["source", "adminNote"])
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid post ID, moderation source, and nonblank administrator note of no more than 2000 characters are required.",
      });
      return;
    }

    const adminUserId = getAdminUserId(res);

    if (!adminUserId) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    try {
      const adminClient = getSupabaseAdminClient();

      if (source === "reports_management") {
        await restoreReportedPostFromReportsManagement(
          adminClient,
          postId,
          adminUserId,
          adminNote,
        );
      } else {
        await restoreAdminPostFromPostManagement(
          adminClient,
          postId,
          adminUserId,
          adminNote,
        );
      }

      res.json({
        success: true,
      });
    } catch (error: unknown) {
      sendCommunityPostModerationError(
        res,
        error,
        "Unable to reinstate the community post.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Protected Community Post photo access
// -----------------------------------------------------------------------------

/**
 * GET /api/admin/posts/:postId/photos/:photoIndex
 *
 * Administrators may preview photos belonging to hidden or soft-deleted posts.
 * Soft deletion does not remove the underlying Storage objects.
 */
router.get(
  "/posts/:postId/photos/:photoIndex",
  async (req: Request, res: Response) => {
    const postId = parseUuid(
      getSingleRouteParam(req.params.postId),
    );

    const photoIndexParam = getSingleRouteParam(
      req.params.photoIndex,
    );

    const photoIndex =
      photoIndexParam === null
        ? null
        : parsePhotoIndex(photoIndexParam);

    res.setHeader("Cache-Control", "no-store");

    if (!postId || photoIndex === null) {
      res.status(400).json({
        success: false,
        message:
          "A valid post ID and photo index are required.",
      });
      return;
    }

    try {
      const { data: post, error } = await getSupabaseAdminClient()
        .from("community_posts")
        .select("photo_paths")
        .eq("id", postId)
        .maybeSingle();

      if (error) throw error;

      if (!post) {
        res.status(404).json({
          success: false,
          message: "Post not found.",
        });
        return;
      }

      const photoPath = resolvePhotoPath(
        post.photo_paths,
        photoIndex,
      );

      if (!photoPath) {
        res.status(404).json({
          success: false,
          message: "Photo not found.",
        });
        return;
      }

      const photo = await downloadCommunityPhoto(
        getSupabaseAdminClient(),
        photoPath,
      );

      sendCommunityPhoto(
        res,
        photo.bytes,
        photo.contentType,
      );
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load the community post photo.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Community Posts: visibility moderation
// -----------------------------------------------------------------------------

/**
 * PATCH /api/admin/posts/:id/visibility
 *
 * Required body:
 * {
 *   "isHidden": boolean,
 *   "source": "reports_management" | "post_management",
 *   "adminNote": "Reason for the visibility change"
 * }
 *
 * Each source uses its own database RPC and audit/notification path.
 * Source-less legacy requests are intentionally rejected.
 */
router.patch(
  "/posts/:id/visibility",
  async (req: Request, res: Response) => {
    const postId = parseUuid(
      getSingleRouteParam(req.params.id),
    );

    const body = getRequestBody(req.body);
    const isHidden = body?.isHidden;
    const source = body?.source;
    const adminNote = parseRequiredAdminNote(body?.adminNote);

    if (
      !postId ||
      !body ||
      typeof isHidden !== "boolean" ||
      !isCommunityPostModerationSource(source) ||
      !adminNote ||
      !hasOnlyBodyKeys(body, [
        "isHidden",
        "source",
        "adminNote",
      ])
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid post ID, boolean visibility value, moderation source, and nonblank administrator note of no more than 2000 characters are required.",
      });
      return;
    }

    const adminUserId = getAdminUserId(res);

    if (!adminUserId) {
      res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
      return;
    }

    try {
      const adminClient = getSupabaseAdminClient();

      if (source === "reports_management") {
        await setReportedPostVisibilityFromReportsManagement(
          adminClient,
          postId,
          isHidden,
          adminUserId,
          adminNote,
        );
      } else {
        await setPostManagementPostVisibility(
          adminClient,
          postId,
          isHidden,
          adminUserId,
          adminNote,
        );
      }

      res.json({
        success: true,
      });
    } catch (error: unknown) {
      sendCommunityPostModerationError(
        res,
        error,
        "Unable to update the community post visibility.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Map Reports: administrator retrieval
// -----------------------------------------------------------------------------

router.get(
  "/map-reports",
  async (_req: Request, res: Response) => {
    if (!getVerifiedAdminContext(res)) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      // The list loader uses the trusted backend client for the complete queue.
      const reports = await getAdminMapReports(
        getSupabaseAdminClient(),
      );

      res.json({
        success: true,
        reports,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to load map reports.",
      );
    }
  },
);

// -----------------------------------------------------------------------------
// Map Reports: exact target-management state and action history
// -----------------------------------------------------------------------------

router.get(
  "/map-reports/:id/target-management",
  async (req: Request, res: Response) => {
    const reportId = parseRouteId(
      getSingleRouteParam(req.params.id),
    );

    if (reportId === null) {
      res.status(400).json({
        success: false,
        message: "A valid map report ID is required.",
      });
      return;
    }

    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      // The RPC depends on auth.uid(); never use the service-role client here.
      const state = await getAdminMapReportTargetManagementState(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        reportId,
      );

      res.json({
        success: true,
        state,
      });
    } catch (error: unknown) {
      sendMapReportStatusError(res, error);
    }
  },
);

// -----------------------------------------------------------------------------
// Map Reports: immediate Archive / Re-instate action
// -----------------------------------------------------------------------------

router.post(
  "/map-reports/:id/target-actions",
  async (req: Request, res: Response) => {
    const reportId = parseRouteId(
      getSingleRouteParam(req.params.id),
    );

    const body = getRequestBody(req.body);
    const action = body?.action;
    const adminNoteInput = body?.adminNote;

    const adminNote =
      typeof adminNoteInput === "string"
        ? adminNoteInput.trim()
        : "";

    if (
      reportId === null ||
      !body ||
      (action !== "archive" && action !== "reinstate") ||
      typeof adminNoteInput !== "string" ||
      !adminNote ||
      adminNote.length > ADMIN_NOTE_MAX_LENGTH ||
      !hasOnlyBodyKeys(body, ["action", "adminNote"])
    ) {
      res.status(400).json({
        success: false,
        message:
          "A valid map report ID, Archive/Re-instate action, and nonblank administrator note of no more than 2000 characters are required.",
      });
      return;
    }

    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      // This authenticated RPC performs the lifecycle change, persistent
      // action-history insert, audit entry, and notifications atomically.
      const result = await applyAdminMapReportTargetAction(
        getSupabaseClientForAccessToken(
          context.accessToken,
        ),
        reportId,
        action,
        adminNote,
      );

      res.json({
        success: true,
        result,
      });
    } catch (error: unknown) {
      sendMapReportStatusError(res, error);
    }
  },
);

// -----------------------------------------------------------------------------
// Map Reports: Confirm / Dismiss status moderation
// -----------------------------------------------------------------------------

router.patch(
  "/map-reports/:id",
  async (req: Request, res: Response) => {
    const reportId = parseRouteId(
      getSingleRouteParam(req.params.id),
    );

    const body = getRequestBody(req.body);
    const status = body?.status;
    const adminNoteInput = body?.adminNote;

    const adminNote =
      typeof adminNoteInput === "string"
        ? adminNoteInput.trim() || null
        : null;

    if (
      reportId === null ||
      (status !== "Reviewed" && status !== "Dismissed") ||
      (
        adminNoteInput !== undefined &&
        adminNoteInput !== null &&
        typeof adminNoteInput !== "string"
      ) ||
      (adminNote !== null &&
        adminNote.length > ADMIN_NOTE_MAX_LENGTH) ||
      (status === "Dismissed" && adminNote === null) ||
      !body ||
      !hasOnlyBodyKeys(body, ["status", "adminNote"])
    ) {
      res.status(400).json({
        success: false,
        message:
          status === "Dismissed"
            ? "A nonblank administrator note of no more than 2000 characters is required to dismiss a Map Report."
            : "A valid map report ID, status, and optional administrator note are required.",
      });
      return;
    }

    const context = getVerifiedAdminContext(res);
    if (!context) return;

    res.setHeader("Cache-Control", "no-store");

    try {
      // The database independently enforces that Confirm requires a
      // successful target action for this exact report. Dismiss only affects
      // this report and notifies only its eligible reporter.
      const { data, error } = await getSupabaseClientForAccessToken(
        context.accessToken,
      ).rpc("admin_update_map_report_status", {
        p_report_id: reportId,
        p_new_status: status,
        p_admin_note: adminNote,
      });

      if (error) throw error;

      const resultRow = Array.isArray(data) ? data[0] : data;
      const result = getRequestBody(resultRow);

      if (
        !result ||
        !Number.isSafeInteger(Number(result.report_id)) ||
        Number(result.report_id) !== reportId ||
        result.report_status !== status ||
        typeof result.reviewer_id !== "string" ||
        typeof result.reviewed_at !== "string" ||
        !(
          result.saved_admin_note === null ||
          typeof result.saved_admin_note === "string"
        )
      ) {
        throw new Error(
          "Map report status RPC returned an invalid response.",
        );
      }

      res.json({
        success: true,
        report: {
          id: Number(result.report_id),
          status: result.report_status,
          reviewedBy: result.reviewer_id,
          reviewedAt: result.reviewed_at,
          adminNote: result.saved_admin_note,
        },
      });
    } catch (error: unknown) {
      sendMapReportStatusError(res, error);
    }
  },
);

router.post(
  "/reports/:id/user-restriction",
  async (req: Request, res: Response) => {
    const reportId = parseRouteId(req.params.id);
    const body = getRequestBody(req.body);

    if (reportId === null || !body) {
      res.status(400).json({
        success: false,
        message: "Valid Community Report restriction details are required.",
      });

      return;
    }

    const action = body.action;

    if (
      action !== "mute" &&
      action !== "ban_temporary" &&
      action !== "ban_permanent"
    ) {
      res.status(400).json({
        success: false,
        message: "A supported report moderation action is required.",
      });

      return;
    }

    const durationValue = body.durationSeconds;
    const durationSeconds =
      durationValue === undefined ? null : durationValue;

    if (
      durationSeconds !== null &&
      (
        typeof durationSeconds !== "number" ||
        !Number.isSafeInteger(durationSeconds)
      )
    ) {
      res.status(400).json({
        success: false,
        message: "Duration must be a whole number of seconds or null.",
      });

      return;
    }

    const reasonValue = body.reason;
    const reason =
      reasonValue === undefined ? null : reasonValue;

    if (reason !== null && typeof reason !== "string") {
      res.status(400).json({
        success: false,
        message: "The restriction reason must be text.",
      });

      return;
    }

    if (
      typeof reason === "string" &&
      reason.length > 1000
    ) {
      res.status(400).json({
        success: false,
        message: "Restriction reasons cannot exceed 1000 characters.",
      });

      return;
    }

    const context = getVerifiedAdminContext(res);

    if (!context) return;

    try {
      const restriction =
        await applyAdminUserRestrictionFromCommunityReport(
          getSupabaseAdminClient(),
          context.adminUserId,
          reportId,
          action,
          durationSeconds,
          reason,
        );

      res.json({
        success: true,
        restriction,
      });
    } catch (error: unknown) {
      sendAdminError(
        res,
        error,
        "Unable to apply the Community Report restriction.",
      );
    }
  },
);
export default router;