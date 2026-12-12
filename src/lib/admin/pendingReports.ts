
import { requestAdmin } from "./request";

export interface AdminPendingReportCounts {
  communityPendingCount: number;
  mapPendingCount: number;
  totalPendingCount: number;
}

export const ADMIN_PENDING_REPORTS_CHANGED_EVENT =
  "qroute:admin-pending-reports-changed";

/**
 * Notifies the shared pending-report provider that a successful
 * report-status mutation has occurred.
 */
export function notifyAdminPendingReportsChanged(): void {
  if (typeof window === "undefined") return;

  window.dispatchEvent(
    new Event(ADMIN_PENDING_REPORTS_CHANGED_EVENT),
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

export async function getAdminPendingReportCounts(
  expectedUserId: string,
): Promise<AdminPendingReportCounts> {
  const payload = await requestAdmin(
    "/reports/pending-counts",
    expectedUserId,
  );

  const {
    communityPendingCount,
    mapPendingCount,
    totalPendingCount,
  } = payload;

  if (
    !isNonNegativeSafeInteger(communityPendingCount) ||
    !isNonNegativeSafeInteger(mapPendingCount) ||
    !isNonNegativeSafeInteger(totalPendingCount) ||
    totalPendingCount !==
      communityPendingCount + mapPendingCount
  ) {
    throw new Error(
      "Admin service returned invalid pending report counts.",
    );
  }

  return {
    communityPendingCount,
    mapPendingCount,
    totalPendingCount,
  };
}
