import { ChevronDown, Eye, Search, X } from "lucide-react";
import type {
  AdminMapReportRecord,
  AdminMapReportStatus,
  AdminMapReportTargetType,
} from "@/lib/admin/types";
import {
  formatMapReportDate,
  formatMapReportReason,
  formatMapReportReporter,
  getMapReportTargetLabel,
  getStatusStyle,
} from "../../../pages/admin/reports/reportsModel";;

interface MapReportsTableProps {
  reports: AdminMapReportRecord[];
  totalReports: number;
  isLoading: boolean;
  errorMessage: string | null;
  searchTerm: string;
  typeFilter: "All" | AdminMapReportTargetType;
  statusFilter: "All" | AdminMapReportStatus;
  onSearchChange: (value: string) => void;
  onTypeChange: (value: "All" | AdminMapReportTargetType) => void;
  onStatusChange: (value: "All" | AdminMapReportStatus) => void;
  onRetry: () => void;
  onOpenReport: (report: AdminMapReportRecord) => void;
}

export default function MapReportsTable({
  reports,
  totalReports,
  isLoading,
  errorMessage,
  searchTerm,
  typeFilter,
  statusFilter,
  onSearchChange,
  onTypeChange,
  onStatusChange,
  onRetry,
  onOpenReport,
}: MapReportsTableProps) {
  return (
    <>
      <section className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 shadow-sm transition focus-within:border-[#102E4D] focus-within:ring-2 focus-within:ring-blue-100">
          <Search size={18} className="shrink-0 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search report ID, target, reason, or description"
            aria-label="Search Map Reports"
            className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
          {searchTerm && (
            <button
              type="button"
              aria-label="Clear Map Reports search"
              onClick={() => onSearchChange("")}
              className="text-slate-400 hover:text-slate-700"
            >
              <X size={17} />
            </button>
          )}
        </div>

        <div className="relative sm:w-[180px]">
          <select
            value={statusFilter}
            onChange={(event) =>
              onStatusChange(event.target.value as "All" | AdminMapReportStatus)
            }
            aria-label="Filter Map Reports by status"
            className="h-12 w-full appearance-none rounded-xl border border-slate-200 bg-white px-4 pr-10 text-sm shadow-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
          >
            <option value="All">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Reviewed">Reviewed</option>
            <option value="Dismissed">Dismissed</option>
          </select>
          <ChevronDown
            size={16}
            className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-500"
          />
        </div>
      </section>

      <section className="mb-7 flex flex-wrap gap-2.5">
        {(["All", "route", "stop", "terminal"] as const).map((type) => {
          const labels: Record<"All" | AdminMapReportTargetType, string> = {
            All: "All",
            route: "Routes",
            stop: "Stops",
            terminal: "Terminals",
          };
          const active = typeFilter === type;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onTypeChange(type)}
              className={`min-w-[70px] rounded-full border px-5 py-2.5 text-sm font-medium shadow-sm transition ${
                active
                  ? "border-[#102E4D] bg-[#102E4D] text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
              }`}
            >
              {labels[type]}
            </button>
          );
        })}
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_3px_14px_rgba(15,23,42,0.035)]">
        <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h4 className="font-bold text-slate-900">Map Reports</h4>
            <p className="mt-1 text-xs text-slate-500">
              Review reports submitted about routes, stops, and terminals.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500">
            {reports.length} {reports.length === 1 ? "report" : "reports"} found
          </span>
        </div>

        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
            <thead className="bg-[#DFEAF4] text-xs text-slate-700">
              <tr>
                <th className="px-4 py-4 font-semibold">Report ID</th>
                <th className="px-4 py-4 font-semibold">Target</th>
                <th className="px-4 py-4 font-semibold">Reason</th>
                <th className="px-4 py-4 font-semibold">Reporter</th>
                <th className="px-4 py-4 font-semibold">Date Submitted</th>
                <th className="px-4 py-4 font-semibold">Status</th>
                <th className="px-4 py-4 text-center font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reports.map((report) => (
                <tr key={report.id} className="transition hover:bg-[#F8FAFD]">
                  <td className="whitespace-nowrap px-4 py-4 font-semibold text-[#102E4D]">
                    #{report.id}
                  </td>
                  <td className="max-w-[230px] px-4 py-4">
                    <p className="truncate font-medium text-slate-700">
                      {getMapReportTargetLabel(report)}
                    </p>
                    <p className="mt-1 text-xs capitalize text-slate-400">
                      {report.targetType} report
                    </p>
                  </td>
                  <td className="max-w-[190px] px-4 py-4">
                    <p className="truncate text-slate-600">
                      {formatMapReportReason(report.reason)}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-slate-500">
                    {formatMapReportReporter(report.reporterDisplayName)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-4 text-slate-500">
                    {formatMapReportDate(report.createdAt)}
                  </td>
                  <td className="px-4 py-4">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${getStatusStyle(report.status)}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          report.status === "Pending"
                            ? "bg-orange-500"
                            : report.status === "Reviewed"
                              ? "bg-green-500"
                              : "bg-slate-400"
                        }`}
                      />
                      {report.status}
                    </span>
                  </td>
                  <td className="px-4 py-4">
                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        onClick={() => onOpenReport(report)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:border-[#102E4D] hover:bg-blue-50 hover:text-[#102E4D]"
                      >
                        <Eye size={14} />
                        Review
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {reports.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-16 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                      <Search size={22} />
                    </div>
                    <p className="mt-3 font-semibold text-slate-700">
                      {isLoading
                        ? "Loading Map Reports..."
                        : errorMessage
                          ? "Map Reports could not be loaded"
                          : totalReports === 0
                            ? "No Map Reports are available"
                            : "No Map Reports found"}
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      {errorMessage ??
                        (isLoading
                          ? "Loading Map Report records from the server."
                          : totalReports === 0
                            ? "The Map Reports service returned no reports."
                            : "Try another search term or change your filters.")}
                    </p>
                    {errorMessage ? (
                      <button
                        type="button"
                        onClick={onRetry}
                        className="mt-4 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white"
                      >
                        Retry
                      </button>
                    ) : (
                      (searchTerm || typeFilter !== "All" || statusFilter !== "All") && (
                        <button
                          type="button"
                          onClick={() => {
                            onSearchChange("");
                            onTypeChange("All");
                            onStatusChange("All");
                          }}
                          className="mt-4 text-sm font-semibold text-[#102E4D] underline underline-offset-4"
                        >
                          Clear filters
                        </button>
                      )
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-100 px-5 py-4 sm:px-6">
          <p className="text-xs text-slate-400">QRoute Map Reports</p>
        </div>
      </section>
    </>
  );
}
