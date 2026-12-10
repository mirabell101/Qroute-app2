import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getGoogleProfilePhotoUrl,
  getProfilePhotoUrl,
} from "../account.ts";

import { AdminNotFoundError } from "./errors.ts";
import {
  isNullableDatabaseString,
  isPlainRecord,
} from "./helpers.ts";

import type {
  AdminReportRecord,
} from "./types.ts";

type AdminReportStatus = "Pending" | "Reviewed" | "Dismissed";
type AdminReportTargetType = "post" | "comment" | "user";

interface AdminReportStatusUpdateResult {
  updatedReportIds: number[];
  targetType: AdminReportTargetType;
  targetId: string | null;
}

export interface AdminGroupedReportReviewResult {
  updatedReportIds: number[];
  updatedCount: number;
  notificationCount: number;
  targetType: AdminReportTargetType;
  targetId: string | null;
}

interface ReportedUserAvatar {
  profilePhotoUrl: string | null;
  googleProfilePhotoUrl: string | null;
}

/**
 * Retrieves both possible profile-photo sources for the reported account.
 *
 * Uploaded profile photos take priority in AccountAvatar.
 * Google metadata is retrieved through the trusted Auth Admin client.
 *
 * Photo lookup failures do not prevent administrators from reviewing reports.
 */
async function getReportedUserAvatar(
  adminClient: SupabaseClient,
  userId: string,
): Promise<ReportedUserAvatar> {
  const uploadedPhotoPromise = getProfilePhotoUrl(
    adminClient,
    userId,
  ).catch(() => null);

  let userMetadata: Record<string, unknown> | null = null;

  try {
    const { data, error } =
      await adminClient.auth.admin.getUserById(userId);

    if (
      !error &&
      data.user &&
      isPlainRecord(data.user.user_metadata)
    ) {
      userMetadata = data.user.user_metadata;
    }
  } catch {
    // A missing or unavailable Auth record should not prevent report review.
  }

  const profilePhotoUrl = await uploadedPhotoPromise;

  return {
    profilePhotoUrl,
    googleProfilePhotoUrl: getGoogleProfilePhotoUrl(userMetadata),
  };
}

function parseNullableId(
  value: unknown,
  fieldLabel: string,
): string | null {
  if (value === null) return null;

  if (typeof value !== "string") {
    throw new Error(
      `Admin reports returned an invalid ${fieldLabel}.`,
    );
  }

  return value;
}

function parseAdminReportStatus(
  value: unknown,
): AdminReportRecord["status"] {
  if (
    value === "Pending" ||
    value === "Reviewed" ||
    value === "Dismissed"
  ) {
    return value;
  }

  throw new Error(
    "Admin reports returned an invalid report status.",
  );
}

export async function getAdminReports(
  client: SupabaseClient,
  adminClient: SupabaseClient,
): Promise<AdminReportRecord[]> {
  const { data, error } = await client
    .from("community_reports")
    .select(
      "id, target_type, post_id, comment_id, reported_user_id, reported_user_name, reported_content, reporter_id, reason, status, description, created_at",
    )
    .order("created_at", { ascending: false });

  if (error) throw error;

  // Validate raw rows independently of generated PostgREST relationship types.
  const rawRows: unknown = data;

  if (!Array.isArray(rawRows)) {
    throw new Error(
      "Admin reports returned an invalid database result.",
    );
  }

  const parsedReports = rawRows.map((rawRow: unknown) => {
    if (!isPlainRecord(rawRow)) {
      throw new Error(
        "Admin reports returned an invalid record.",
      );
    }

    const targetType = rawRow.target_type;
    const status = parseAdminReportStatus(rawRow.status);

    let type: AdminReportRecord["type"];
    let normalizedTargetType: AdminReportTargetType;

    if (targetType === "post") {
      type = "Post";
      normalizedTargetType = "post";
    } else if (targetType === "comment") {
      type = "Comment";
      normalizedTargetType = "comment";
    } else if (targetType === "user") {
      type = "User";
      normalizedTargetType = "user";
    } else {
      throw new Error(
        "Admin reports returned an invalid target type.",
      );
    }

    const id = Number(rawRow.id);

    if (
      !Number.isSafeInteger(id) ||
      id < 1 ||
      typeof rawRow.reporter_id !== "string" ||
      typeof rawRow.reported_user_name !== "string" ||
      typeof rawRow.reported_content !== "string" ||
      typeof rawRow.reason !== "string" ||
      typeof rawRow.created_at !== "string" ||
      !isNullableDatabaseString(rawRow.description)
    ) {
      throw new Error(
        "Admin reports returned an invalid record.",
      );
    }

    const postId = parseNullableId(
      rawRow.post_id,
      "post id",
    );

    const commentId = parseNullableId(
      rawRow.comment_id,
      "comment id",
    );

    const reportedUserId = parseNullableId(
      rawRow.reported_user_id,
      "reported user id",
    );

    return {
      id,
      type,
      targetType: normalizedTargetType,
      postId,
      commentId,
      reportedUserId,
      reason: rawRow.reason,
      reportedContent: rawRow.reported_content,
      reporter: rawRow.reporter_id,
      reportedUser: rawRow.reported_user_name,
      date: new Date(rawRow.created_at).toLocaleDateString(
        "en-US",
        {
          month: "short",
          day: "numeric",
          year: "numeric",
        },
      ),
      status,
      description: rawRow.description ?? "",
    };
  });

  // Resolve each distinct reported account only once.
  const reportedUserIds = [
    ...new Set(
      parsedReports
        .map((report) => report.reportedUserId)
        .filter(
          (userId): userId is string => userId !== null,
        ),
    ),
  ];

  const avatarResults = await Promise.all(
    reportedUserIds.map(async (userId) => ({
      userId,
      avatar: await getReportedUserAvatar(
        adminClient,
        userId,
      ),
    })),
  );

  const avatarByUserId = new Map(
    avatarResults.map(({ userId, avatar }) => [
      userId,
      avatar,
    ]),
  );

  return parsedReports.map((report) => {
    const avatar = report.reportedUserId
      ? avatarByUserId.get(report.reportedUserId)
      : undefined;

    return {
      ...report,
      reportedUserProfilePhotoUrl:
        avatar?.profilePhotoUrl ?? null,
      reportedUserGoogleProfilePhotoUrl:
        avatar?.googleProfilePhotoUrl ?? null,
    };
  });
}

/**
 * Updates one report, except when marking a report Reviewed: that action
 * reviews every currently Pending report for the same target type and ID.
 *
 * Dismissed and Pending remain single-report operations.
 *
 * This function is retained for Pending and Dismissed.
 * Reviewed is handled by reviewAdminReportsForTarget().
 */
export async function updateAdminReportStatus(
  client: SupabaseClient,
  id: number,
  status: AdminReportStatus,
): Promise<AdminReportStatusUpdateResult> {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(
      "A valid community report id is required.",
    );
  }

  const { data: selectedReport, error: lookupError } = await client
    .from("community_reports")
    .select(
      "target_type, post_id, comment_id, reported_user_id, status",
    )
    .eq("id", id)
    .maybeSingle();

  if (lookupError) throw lookupError;

  const rawSelectedReport: unknown = selectedReport;

  if (!isPlainRecord(rawSelectedReport)) {
    throw new AdminNotFoundError(
      "Community report not found.",
    );
  }

  const targetType = rawSelectedReport.target_type;

  if (
    targetType !== "post" &&
    targetType !== "comment" &&
    targetType !== "user"
  ) {
    throw new Error(
      "Community report has an invalid target type.",
    );
  }

  const targetIdValue =
    targetType === "post"
      ? rawSelectedReport.post_id
      : targetType === "comment"
        ? rawSelectedReport.comment_id
        : rawSelectedReport.reported_user_id;

  if (!isNullableDatabaseString(targetIdValue)) {
    throw new Error(
      "Community report has an invalid target identifier.",
    );
  }

  const targetId = targetIdValue;
  const updatedAt = new Date().toISOString();

  let updatedReportIds: number[] = [];

  if (status === "Reviewed") {
    // Reviewed must use the atomic RPC instead.
    throw new Error(
      "Reviewed reports must be processed through the grouped review operation.",
    );
  }

  // Dismiss and reset affect only the selected report.
  const { data, error } = await client
    .from("community_reports")
    .update({
      status,
      updated_at: updatedAt,
    })
    .eq("id", id)
    .select("id");

  if (error) throw error;

  updatedReportIds = parseUpdatedReportIds(data);

  if (updatedReportIds.length === 0) {
    throw new AdminNotFoundError(
      "Community report not found.",
    );
  }

  return {
    updatedReportIds,
    targetType,
    targetId,
  };
}

function parseUpdatedReportIds(
  value: unknown,
): number[] {
  if (!Array.isArray(value)) {
    throw new Error(
      "Community report update returned invalid data.",
    );
  }

  return value.map((row: unknown) => {
    if (!isPlainRecord(row)) {
      throw new Error(
        "Community report update returned an invalid row.",
      );
    }

    const id = Number(row.id);

    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error(
        "Community report update returned an invalid report id.",
      );
    }

    return id;
  });
}

/**
 * Reviews every Pending report associated with the exact target
 * of the selected report.
 *
 * The database RPC transactionally:
 * - Updates the grouped reports.
 * - Inserts one audit event.
 * - Notifies each distinct eligible reporter once.
 *
 * Do not add a separate recordAdminAudit() call for this operation.
 */
export async function reviewAdminReportsForTarget(
  adminClient: SupabaseClient,
  id: number,
  adminUserId: string,
): Promise<AdminGroupedReportReviewResult> {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error(
      "A valid community report id is required.",
    );
  }

  if (
    typeof adminUserId !== "string" ||
    adminUserId.trim().length === 0
  ) {
    throw new Error(
      "A valid administrator id is required.",
    );
  }

  const { data, error } = await adminClient.rpc(
    "admin_review_community_reports",
    {
      p_report_id: id,
      p_admin_user_id: adminUserId,
    },
  );

  if (error) throw error;

  const rawResult: unknown = data;

  if (
    !isPlainRecord(rawResult) ||
    rawResult.success !== true
  ) {
    throw new Error(
      "Community report review returned an invalid response.",
    );
  }

  const rawIds = rawResult.updatedReportIds;

  if (!Array.isArray(rawIds)) {
    throw new Error(
      "Community report review returned invalid report IDs.",
    );
  }

  const updatedReportIds = rawIds.map((value: unknown) => {
    if (
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value < 1
    ) {
      throw new Error(
        "Community report review returned an invalid report ID.",
      );
    }

    return value;
  });

  const updatedCount = rawResult.updatedCount;
  const notificationCount = rawResult.notificationCount;
  const targetType = rawResult.targetType;
  const targetId = rawResult.targetId;

  if (
    typeof updatedCount !== "number" ||
    !Number.isSafeInteger(updatedCount) ||
    updatedCount < 0 ||
    typeof notificationCount !== "number" ||
    !Number.isSafeInteger(notificationCount) ||
    notificationCount < 0 ||
    notificationCount > updatedCount ||
    !(
      targetType === "post" ||
      targetType === "comment" ||
      targetType === "user"
    ) ||
    !isNullableDatabaseString(targetId) ||
    updatedCount !== updatedReportIds.length ||
    new Set(updatedReportIds).size !== updatedReportIds.length ||
    (
      updatedCount > 0 &&
      !updatedReportIds.includes(id)
    ) ||
    (
      updatedCount === 0 &&
      updatedReportIds.length !== 0
    )
  ) {
    throw new Error(
      "Community report review returned invalid operation details.",
    );
  }

  return {
    updatedReportIds,
    updatedCount,
    notificationCount,
    targetType,
    targetId,
  };
}