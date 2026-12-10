import { requestAdmin } from "./request";
import { isAdminReportRecord } from "./validation";
import type { AdminReportRecord } from "./types";
import { notifyAdminPendingReportsChanged } from "./pendingReports";

export interface AdminReportStatusUpdateResult {
  updatedReportIds: number[];
  updatedCount: number;
  notificationCount: number;
}

function isPositiveSafeInteger(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function isNonNegativeSafeInteger(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

export async function getAdminReports(
  expectedUserId: string,
): Promise<AdminReportRecord[]> {
  const payload = await requestAdmin(
    "/reports",
    expectedUserId,
  );

  if (
    !Array.isArray(payload.reports) ||
    !payload.reports.every(isAdminReportRecord)
  ) {
    throw new Error(
      "Admin service returned invalid reports data.",
    );
  }

  return payload.reports as AdminReportRecord[];
}

/**
 * Updates a report's status.
 *
 * Reviewed:
 * - Reviews all Pending reports for the exact same target.
 * - Notifies each distinct eligible affected reporter once.
 * - Returns the IDs of every report that was updated.
 *
 * Dismissed and Pending:
 * - Continue to affect only the selected report.
 */
export async function updateAdminReportStatus(
  expectedUserId: string,
  id: number,
  status: "Pending" | "Reviewed" | "Dismissed",
): Promise<AdminReportStatusUpdateResult> {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error("A valid report ID is required.");
  }

  const payload = await requestAdmin(
    `/reports/${id}`,
    expectedUserId,
    {
      method: "PATCH",
      body: { status },
    },
  );

  if (
    !Array.isArray(payload.updatedReportIds) ||
    !payload.updatedReportIds.every(isPositiveSafeInteger) ||
    !isNonNegativeSafeInteger(payload.updatedCount) ||
    !isNonNegativeSafeInteger(payload.notificationCount)
  ) {
    throw new Error(
      "Admin service returned an invalid report status update.",
    );
  }

  const updatedReportIds = payload.updatedReportIds as number[];
  const updatedCount = payload.updatedCount;
  const notificationCount = payload.notificationCount;

  if (
    updatedReportIds.length !== updatedCount ||
    new Set(updatedReportIds).size !== updatedReportIds.length ||
    notificationCount > updatedCount ||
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
      "Admin service returned an invalid report status update.",
    );
  }

  if (updatedCount > 0) {
    notifyAdminPendingReportsChanged();
  }

  return {
    updatedReportIds,
    updatedCount,
    notificationCount,
  };
}