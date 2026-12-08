
// Backwards-compatible public surface for the server-side Admin service.

export * from "./types.ts";
export * from "./errors.ts";
export * from "./summary.ts";
export * from "./routes.ts";
export * from "./users.ts";
export * from "./reports.ts";
export * from "./community.ts";

// Export Map Reports functions explicitly.
// Map Report types are already exported through types.ts.
export {
  getAdminMapReports,
  getAdminMapReportTargetManagementState,
  applyAdminMapReportTargetAction,
} from "./mapReports.ts";

export * from "./pendingReports.ts";
