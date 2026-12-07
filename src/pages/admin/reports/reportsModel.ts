import type {
  AdminMapReportRecord,
  AdminMapReportStatus,
} from "@/lib/admin/types";

export type ReportType = "Post" | "Comment" | "User";
export type ReportStatus = "Pending" | "Reviewed" | "Dismissed";
export type ReportTab = "community" | "map";

export function getMapReportTargetLabel(report: AdminMapReportRecord): string {
  const snapshot = report.targetSnapshot;
  const labelKeys = [
    "name",
    "label",
    "title",
    "display_name",
    "displayName",
    "route_name",
    "routeName",
    "terminal_name",
    "terminalName",
    "stop_name",
    "stopName",
  ];

  for (const key of labelKeys) {
    const value = snapshot[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }

  return report.targetType === "route"
    ? "Reported route"
    : report.targetType === "terminal"
      ? "Reported terminal"
      : "Reported stop";
}

export function formatMapReportReason(reason: string): string {
  return reason
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function formatMapReportDate(value: string): string {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleString()
    : value;
}

export function formatMapReportReporter(displayName: string | null): string {
  return displayName?.trim() || "Unavailable";
}

export function getStatusStyle(
  status: ReportStatus | AdminMapReportStatus,
): string {
  switch (status) {
    case "Pending":
      return "bg-orange-50 text-orange-700";
    case "Reviewed":
      return "bg-green-50 text-green-700";
    case "Dismissed":
      return "bg-slate-100 text-slate-600";
  }
}

export function formatCommunityPostDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString("en-PH", {
        dateStyle: "medium",
        timeStyle: "short",
      });
}
