import { requestAdmin } from "./request";
import { isAdminReportRecord } from "./validation";
import type { AdminReportRecord } from "./types";
import {notifyAdminPendingReportsChanged} from "./pendingReports";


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

export async function getAdminReports(
  expectedUserId: string,
): Promise<AdminReportRecord[]> {
  const payload = await requestAdmin("/reports", expectedUserId);

  if (
    !Array.isArray(payload.reports) ||
    !payload.reports.every(isAdminReportRecord)
  ) {
    throw new Error("Admin service returned invalid reports data.");
  }

  return payload.reports as AdminReportRecord[];
}

/**
 * Updates one report's status.
 *
 * The backend returns every ID affected by the update. For Reviewed, that
 * includes all currently Pending reports for the exact same target. For
 * Dismissed and Pending, it includes only the selected report.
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
    throw new Error("Admin service returned an invalid report status update.");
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
    throw new Error("Admin service returned an invalid report status update.");
  }
    notifyAdminPendingReportsChanged();
  return {
    updatedReportIds,
    updatedCount,
  };
}

