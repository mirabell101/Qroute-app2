import type { SupabaseClient } from "@supabase/supabase-js";

import { AdminNotFoundError } from "./errors.ts";
import { isNullableDatabaseString, isPlainRecord } from "./helpers.ts";
import type {
  AdminReportRecord,
  AdminReportStatusUpdateResult,
} from "./types.ts";

type AdminReportStatus = "Pending" | "Reviewed" | "Dismissed";
type AdminReportTargetType = "post" | "comment" | "user";

function parseNullableId(value: unknown, fieldLabel: string): string | null {
  if (value === null) return null;

  if (typeof value !== "string") {
    throw new Error(`Admin reports returned an invalid ${fieldLabel}.`);
  }

  return value;
}

export async function getAdminReports(
  client: SupabaseClient,
): Promise<AdminReportRecord[]> {
  const { data, error } = await client
    .from("community_reports")
    .select(
      "id, target_type, post_id, comment_id, reported_user_id, reported_user_name, reported_content, reporter_id, reason, status, description, created_at",
    )
    .order("created_at", { ascending: false });

  if (error) throw error;

  // Validate the raw rows independently of generated PostgREST relationship types.
  const rawRows: unknown = data;

  if (!Array.isArray(rawRows)) {
    throw new Error("Admin reports returned an invalid database result.");
  }

  return rawRows.map((rawRow: unknown) => {
    if (!isPlainRecord(rawRow)) {
      throw new Error("Admin reports returned an invalid record.");
    }

    const targetType = rawRow.target_type;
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
      throw new Error("Admin reports returned an invalid target type.");
    }

    const id = Number(rawRow.id);

    if (
      !Number.isSafeInteger(id) ||
      id < 1 ||
      typeof rawRow.reporter_id !== "string" ||
      typeof rawRow.reported_user_name !== "string" ||
      typeof rawRow.reported_content !== "string" ||
      typeof rawRow.reason !== "string" ||
      (
        rawRow.status !== "Pending" &&
        rawRow.status !== "Reviewed" &&
        rawRow.status !== "Dismissed"
      ) ||
      typeof rawRow.created_at !== "string" ||
      !isNullableDatabaseString(rawRow.description)
    ) {
      throw new Error("Admin reports returned an invalid record.");
    }

    const postId = parseNullableId(rawRow.post_id, "post id");
    const commentId = parseNullableId(rawRow.comment_id, "comment id");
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
      date: new Date(rawRow.created_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }),
      status: rawRow.status,
      description: rawRow.description ?? "",
    };
  });
}

/**
 * Updates one report, except when marking a report Reviewed: that action
 * reviews every currently Pending report for the same target type and ID.
 * Dismissed and Pending remain single-report operations.
 */
export async function updateAdminReportStatus(
  client: SupabaseClient,
  id: number,
  status: AdminReportStatus,
): Promise<AdminReportStatusUpdateResult> {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error("A valid community report id is required.");
  }

  const { data: selectedReport, error: lookupError } = await client
    .from("community_reports")
    .select("target_type, post_id, comment_id, reported_user_id, status")
    .eq("id", id)
    .maybeSingle();

  if (lookupError) throw lookupError;

  const rawSelectedReport: unknown = selectedReport;

  if (!isPlainRecord(rawSelectedReport)) {
    throw new AdminNotFoundError("Community report not found.");
  }

  const targetType = rawSelectedReport.target_type;

  if (
    targetType !== "post" &&
    targetType !== "comment" &&
    targetType !== "user"
  ) {
    throw new Error("Community report has an invalid target type.");
  }

  const targetIdValue =
    targetType === "post"
      ? rawSelectedReport.post_id
      : targetType === "comment"
        ? rawSelectedReport.comment_id
        : rawSelectedReport.reported_user_id;

  if (!isNullableDatabaseString(targetIdValue)) {
    throw new Error("Community report has an invalid target identifier.");
  }

  const targetId = targetIdValue;
  const updatedAt = new Date().toISOString();
  let updatedReportIds: number[] = [];

  if (status === "Reviewed") {
    // Do not use a stale already-processed report to review its remaining duplicates.
    if (rawSelectedReport.status !== "Pending") {
      return { updatedReportIds: [], targetType, targetId };
    }

    if (targetId !== null) {
      const targetColumn =
        targetType === "post"
          ? "post_id"
          : targetType === "comment"
            ? "comment_id"
            : "reported_user_id";

      // A single SQL UPDATE statement changes the complete pending duplicate set.
      const { data, error } = await client
        .from("community_reports")
        .update({ status: "Reviewed", updated_at: updatedAt })
        .eq("target_type", targetType)
        .eq(targetColumn, targetId)
        .eq("status", "Pending")
        .select("id");

      if (error) throw error;
      updatedReportIds = parseUpdatedReportIds(data);
    } else {
      // Never group orphaned reports with unknown/missing target IDs.
      const { data, error } = await client
        .from("community_reports")
        .update({ status: "Reviewed", updated_at: updatedAt })
        .eq("id", id)
        .eq("status", "Pending")
        .select("id");

      if (error) throw error;
      updatedReportIds = parseUpdatedReportIds(data);
    }
  } else {
    // Dismiss and reset affect only the selected report.
    const { data, error } = await client
      .from("community_reports")
      .update({ status, updated_at: updatedAt })
      .eq("id", id)
      .select("id");

    if (error) throw error;
    updatedReportIds = parseUpdatedReportIds(data);

    if (updatedReportIds.length === 0) {
      throw new AdminNotFoundError("Community report not found.");
    }
  }

  return {
    updatedReportIds,
    targetType,
    targetId,
  };
}

function parseUpdatedReportIds(value: unknown): number[] {
  if (!Array.isArray(value)) {
    throw new Error("Community report update returned invalid data.");
  }

  return value.map((row: unknown) => {
    if (!isPlainRecord(row)) {
      throw new Error("Community report update returned an invalid row.");
    }

    const id = Number(row.id);

    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error("Community report update returned an invalid report id.");
    }

    return id;
  });
}
