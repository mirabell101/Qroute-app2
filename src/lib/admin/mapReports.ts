import { requestAdmin } from "./request";
import {
  isAdminMapReportRecord,
  isAdminMapReportTargetAction,
  isAdminMapReportTargetActionResult,
  isAdminMapReportTargetManagementState,
} from "./validation";

import {
  notifyAdminPendingReportsChanged,
} from "./pendingReports";

import type {
  AdminMapReportRecord,
  AdminMapReportStatus,
  AdminMapReportTargetAction,
  AdminMapReportTargetActionResult,
  AdminMapReportTargetManagementState,
} from "./types";

function isPlainRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function assertValidReportId(id: number): void {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error("Invalid map report ID.");
  }
}

export async function getAdminMapReports(
  expectedUserId: string,
): Promise<AdminMapReportRecord[]> {
  const payload = await requestAdmin(
    "/map-reports",
    expectedUserId,
  );

  if (
    !Array.isArray(payload.reports) ||
    !payload.reports.every(isAdminMapReportRecord)
  ) {
    throw new Error(
      "Admin service returned invalid map reports data.",
    );
  }

  return payload.reports as AdminMapReportRecord[];
}

/**
 * Reads the live target state and immutable action history for one exact
 * Map Report. The server performs this through the authenticated admin RPC.
 */
export async function getAdminMapReportTargetManagementState(
  expectedUserId: string,
  reportId: number,
): Promise<AdminMapReportTargetManagementState> {
  assertValidReportId(reportId);

  const payload = await requestAdmin(
    `/map-reports/${reportId}/target-management`,
    expectedUserId,
  );

  if (
    !isAdminMapReportTargetManagementState(payload.state) ||
    payload.state.reportId !== reportId
  ) {
    throw new Error(
      "Admin service returned invalid Map Report target-management data.",
    );
  }

  return payload.state as AdminMapReportTargetManagementState;
}

/**
 * Immediately archives or safely reinstates the exact target associated with
 * one pending Map Report. A nonblank administrator note is mandatory.
 */
export async function applyAdminMapReportTargetAction(
  expectedUserId: string,
  reportId: number,
  action: AdminMapReportTargetAction,
  adminNote: string,
): Promise<AdminMapReportTargetActionResult> {
  assertValidReportId(reportId);

  if (!isAdminMapReportTargetAction(action)) {
    throw new Error("Only Archive or Re-instate is supported for Map Reports.");
  }

  if (typeof adminNote !== "string") {
    throw new Error("An administrator note is required for this target action.");
  }

  const normalizedAdminNote = adminNote.trim();
  if (!normalizedAdminNote || normalizedAdminNote.length > 2000) {
    throw new Error(
      "Enter a nonblank administrator note of no more than 2000 characters.",
    );
  }

  const payload = await requestAdmin(
    `/map-reports/${reportId}/target-actions`,
    expectedUserId,
    {
      method: "POST",
      body: {
        action,
        adminNote: normalizedAdminNote,
      },
    },
  );

  if (
    !isAdminMapReportTargetActionResult(payload.result) ||
    payload.result.reportId !== reportId ||
    payload.result.action !== action
  ) {
    throw new Error(
      "Admin service returned an invalid Map Report target-action result.",
    );
  }

  return payload.result as AdminMapReportTargetActionResult;
}

/**
 * Confirms or dismisses one Map Report only. Confirm is allowed only after a
 * successful action for this exact report; Dismiss requires its own note.
 */
export async function updateAdminMapReportStatus(
  expectedUserId: string,
  id: number,
  status: Exclude<AdminMapReportStatus, "Pending">,
  adminNote?: string | null,
): Promise<void> {
  assertValidReportId(id);

  if (status !== "Reviewed" && status !== "Dismissed") {
    throw new Error("Invalid Map Report status action.");
  }

  const normalizedAdminNote =
    typeof adminNote === "string" ? adminNote.trim() : "";

  if (normalizedAdminNote.length > 2000) {
    throw new Error(
      "The administrator note must not exceed 2000 characters.",
    );
  }

  if (status === "Dismissed" && !normalizedAdminNote) {
    throw new Error(
      "A nonblank administrator note is required to dismiss a Map Report.",
    );
  }

  // Confirm does not require another note: the successful target action
  // already has its own required, immutable note in the action history.
  const payload = await requestAdmin(
    `/map-reports/${id}`,
    expectedUserId,
    {
      method: "PATCH",
      body: {
        status,
        adminNote: status === "Dismissed" ? normalizedAdminNote : null,
      },
    },
  );

  if (
    !isPlainRecord(payload.report) ||
    Number(payload.report.id) !== id ||
    payload.report.status !== status ||
    typeof payload.report.reviewedBy !== "string" ||
    typeof payload.report.reviewedAt !== "string" ||
    !(
      payload.report.adminNote === null ||
      typeof payload.report.adminNote === "string"
    )
  ) {
    throw new Error(
      "Admin service returned an invalid Map Report status result.",
    );
  }
   notifyAdminPendingReportsChanged();
}
