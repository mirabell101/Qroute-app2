
import { useContext } from "react";

import {
  AdminPendingReportsContext,
} from "./AdminPendingReportsProvider";

export function useAdminPendingReportCounts() {
  const context = useContext(AdminPendingReportsContext);

  if (!context) {
    throw new Error(
      "useAdminPendingReportCounts requires AdminPendingReportsProvider.",
    );
  }

  return context;
}
