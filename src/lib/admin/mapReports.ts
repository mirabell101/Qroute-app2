import { requestAdmin } from "./request";
import { isAdminMapReportRecord } from "./validation";

import type {
  AdminMapReportRecord,
} from "./types";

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
 * Updates the status of one Map Report.
 *
 * Unlike Community Reports, this operation only updates
 * the selected Map Report. It does not update other reports
 * for the same target.
 */
export async function updateAdminMapReportStatus(
  expectedUserId: string,
  id: number,
  status: "Reviewed" | "Dismissed",
  adminNote?: string | null,
): Promise<void> {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error("Invalid map report ID.");
  }

  const normalizedAdminNote = adminNote?.trim() || null;

  if (
    normalizedAdminNote !== null &&
    normalizedAdminNote.length > 2000
  ) {
    throw new Error(
      "The admin note must not exceed 2000 characters.",
    );
  }

  await requestAdmin(
    `/map-reports/${id}`,
    expectedUserId,
    {
      method: "PATCH",
      body: {
        status,
        adminNote: normalizedAdminNote,
      },
    },
  );
}