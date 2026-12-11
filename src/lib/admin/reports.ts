import { requestAdmin } from "./request";
import { isAdminReportRecord } from "./validation";
import type {
  AdminReportRecord,
  AdminUserRestrictionPayload,
} from "./types";


export type CommunityReportRestrictionAction = Extract<
  AdminUserRestrictionPayload["action"],
  "mute" | "ban_temporary" | "ban_permanent"
>;

export interface CommunityReportRestrictionPayload {
  action: CommunityReportRestrictionAction;
  durationSeconds?: number | null;
  reason?: string;
}

export interface AdminReportStatusUpdateResult {
  updatedReportIds: number[];
  updatedCount: number;
}

export interface AdminReportStatusUpdateResult {
  updatedReportIds: number[];
  updatedCount: number;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

const maximumRestrictionDurationSeconds = 365 * 24 * 60 * 60;

export async function getAdminReports(expectedUserId: string): Promise<AdminReportRecord[]> {
  const payload = await requestAdmin("/reports", expectedUserId);
  if (!Array.isArray(payload.reports) || !payload.reports.every(isAdminReportRecord)) {
    throw new Error("Admin service returned invalid reports data.");
  }
  return payload.reports as AdminReportRecord[];
}

/**
 * Updates one report's status.
 *
 * The backend returns every report ID affected by the update.
 * When marking a report Reviewed, this includes all Pending reports
 * belonging to the exact same reported target.
 *
 * Dismissed and Pending updates affect only the selected report.
 */
export async function updateAdminReportStatus(
  expectedUserId: string,
  id: number,
  status: "Pending" | "Reviewed" | "Dismissed",
): Promise<AdminReportStatusUpdateResult> {
  const payload = await requestAdmin(`/reports/${id}`, expectedUserId, {
    method: "PATCH",
    body: { status },
  });

  if (
    !Array.isArray(payload.updatedReportIds) ||
    !payload.updatedReportIds.every(isPositiveSafeInteger) ||
    !isPositiveSafeInteger(payload.updatedCount)
  ) {
    throw new Error(
      "Admin service returned an invalid report status update.",
    );
  }

  const updatedReportIds = payload.updatedReportIds.filter(
    isPositiveSafeInteger,
  );

  const updatedCount = payload.updatedCount;

  if (
    updatedReportIds.length !== payload.updatedReportIds.length ||
    new Set(updatedReportIds).size !== updatedReportIds.length ||
    updatedCount !== updatedReportIds.length ||
    !updatedReportIds.includes(id)
  ) {
    throw new Error(
      "Admin service returned an invalid report status update.",
    );
  }

  return {
    updatedReportIds,
    updatedCount,
  };
}

/** Applies a mute or ban through the exact Community Report ID. */
export async function applyAdminUserRestrictionFromCommunityReport(
  expectedUserId: string,
  reportId: number,
  restriction: CommunityReportRestrictionPayload,
): Promise<void> {
  if (!Number.isSafeInteger(reportId) || reportId <= 0) {
    throw new Error("A valid Community Report ID is required.");
  }

  const { action, durationSeconds, reason } = restriction;
  const normalizedReason = reason?.trim() ?? "";
  if (!normalizedReason) throw new Error("A reason is required for this restriction.");
  if (normalizedReason.length > 1000) throw new Error("Restriction reasons cannot exceed 1000 characters.");

  if (action === "ban_temporary") {
    if (
      typeof durationSeconds !== "number" ||
      !Number.isSafeInteger(durationSeconds) ||
      durationSeconds < 60 ||
      durationSeconds > maximumRestrictionDurationSeconds
    ) {
      throw new Error("A temporary ban must be between 60 seconds and 365 days.");
    }
  } else if (action === "mute") {
    if (
      durationSeconds !== undefined &&
      durationSeconds !== null &&
      (!Number.isSafeInteger(durationSeconds) || durationSeconds < 60 || durationSeconds > maximumRestrictionDurationSeconds)
    ) {
      throw new Error("A temporary mute must be between 60 seconds and 365 days.");
    }
  } else if (action === "ban_permanent") {
    if (durationSeconds !== undefined && durationSeconds !== null) {
      throw new Error("A permanent ban must not have a duration.");
    }
  } else {
    throw new Error("Community Reports support mute and ban actions only.");
  }

  await requestAdmin(`/reports/${reportId}/user-restriction`, expectedUserId, {
    method: "POST",
    body: {
      action,
      durationSeconds: durationSeconds ?? null,
      reason: normalizedReason,
    },
  });
}
