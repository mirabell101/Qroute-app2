
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Link,
  useLocation,
  useNavigate,
} from "react-router-dom";

import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  FileText,
  MapPin,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";

import {
  getMyMapReports,
} from "@/lib/myMapReports";

import type {
  MyMapReport,
  MyMapReportStatus,
} from "@/lib/myMapReports";

// ============================================================
// TYPES
// ============================================================

type MyMapReportsProps = {
  currentUserId: string;
};

type ReportFilter = "All" | MyMapReportStatus;

interface NotificationShortcut {
  relatedEntityType?: unknown;
  relatedEntityId?: unknown;
  metadata?: unknown;
}

interface RouterNotificationState {
  notificationShortcut?: NotificationShortcut;
}

// ============================================================
// NOTIFICATION SHORTCUT HELPERS
// ============================================================

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function parsePositiveReportId(
  value: unknown,
): number | null {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" &&
          /^[1-9]\d*$/.test(value)
        ? Number(value)
        : NaN;

  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : null;
}

/**
 * Extracts the exact My Map Reports record ID from
 * notification router state.
 *
 * relatedEntityId is the report ID, not the reported
 * route/stop/terminal ID.
 */
function getNotificationMapReportId(
  state: unknown,
): number | null {
  if (!isRecord(state)) {
    return null;
  }

  const routerState = state as RouterNotificationState;
  const shortcut = routerState.notificationShortcut;

  if (!shortcut || !isRecord(shortcut)) {
    return null;
  }

  if (
    typeof shortcut.relatedEntityType !== "string" ||
    shortcut.relatedEntityType.trim().toLowerCase() !== "map_report"
  ) {
    return null;
  }

  const directId = parsePositiveReportId(
    shortcut.relatedEntityId,
  );

  if (directId !== null) {
    return directId;
  }

  if (!isRecord(shortcut.metadata)) {
    return null;
  }

  return parsePositiveReportId(
    shortcut.metadata.map_report_id,
  );
}

// ============================================================
// DISPLAY HELPERS
// ============================================================

function formatReason(reason: string): string {
  return reason
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatDate(value: string | null): string {
  if (!value) return "Not available";

  const date = new Date(value);

  return Number.isFinite(date.getTime())
    ? date.toLocaleString()
    : value;
}

function targetTypeLabel(
  type: MyMapReport["targetType"],
): string {
  switch (type) {
    case "terminal":
      return "Terminal";

    case "stop":
      return "Stop";

    case "route":
      return "Route";
  }
}

function statusDescription(
  status: MyMapReportStatus,
): string {
  switch (status) {
    case "Pending":
      return "Your report is waiting for review.";

    case "Reviewed":
      return "Your report has been reviewed.";

    case "Dismissed":
      return "Your report has been dismissed.";
  }
}

function statusClasses(
  status: MyMapReportStatus,
): string {
  switch (status) {
    case "Pending":
      return "border-amber-200 bg-amber-50 text-amber-800";

    case "Reviewed":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";

    case "Dismissed":
      return "border-slate-200 bg-slate-100 text-slate-700";
  }
}

// ============================================================
// STATUS ICON
// ============================================================

function StatusIcon({
  status,
}: {
  status: MyMapReportStatus;
}) {
  if (status === "Reviewed") {
    return (
      <CheckCircle2
        aria-hidden="true"
        className="h-4 w-4"
      />
    );
  }

  if (status === "Dismissed") {
    return (
      <XCircle
        aria-hidden="true"
        className="h-4 w-4"
      />
    );
  }

  return (
    <Clock3
      aria-hidden="true"
      className="h-4 w-4"
    />
  );
}

// ============================================================
// REPORT SUMMARY CARD
// ============================================================

function ReportSummaryCard({
  label,
  count,
  description,
}: {
  label: string;
  count: number;
  description: string;
}) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>

      <p className="mt-2 text-3xl font-bold tabular-nums text-[#102E4D]">
        {count}
      </p>

      <p className="mt-1 text-xs text-slate-500">
        {description}
      </p>
    </article>
  );
}

// ============================================================
// MAP REPORT CARD
// ============================================================

function MapReportCard({
  report,
  isHighlighted = false,
}: {
  report: MyMapReport;
  isHighlighted?: boolean;
}) {
  return (
    <article
      id={`map-report-${report.id}`}
      aria-label={`Map Report ${report.id}: ${report.targetName}`}
      className={`scroll-mt-28 rounded-2xl border p-5 transition-all duration-300 sm:p-6 ${
        isHighlighted
          ? "border-[#6355F5] bg-[#FBFAFF] shadow-md ring-2 ring-[#6355F5]/20"
          : "border-slate-200 bg-white shadow-sm"
      }`}
    >
      {isHighlighted && (
        <div className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-[#EEEDFF] px-3 py-1.5 text-[11px] font-semibold text-[#6355F5]">
          <CheckCircle2
            aria-hidden="true"
            className="h-3.5 w-3.5"
          />

          Opened from notification
        </div>
      )}

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#17466D]">
              <MapPin
                aria-hidden="true"
                className="h-3 w-3"
              />

              {targetTypeLabel(report.targetType)}
            </span>

            <span className="text-xs font-medium text-slate-400">
              Report #{report.id}
            </span>
          </div>

          <h2 className="mt-3 break-words text-lg font-bold text-[#102E4D]">
            {report.targetName}
          </h2>

          <p className="mt-1 text-sm text-slate-600">
            {formatReason(report.reason)}
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-3 py-1.5 text-xs font-semibold ${statusClasses(report.status)}`}
        >
          <StatusIcon status={report.status} />

          {report.status}
        </span>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Submitted
          </p>

          <p className="mt-1 text-slate-700">
            {formatDate(report.createdAt)}
          </p>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Last review
          </p>

          <p className="mt-1 text-slate-700">
            {report.reviewedAt
              ? formatDate(report.reviewedAt)
              : "Awaiting review"}
          </p>
        </div>
      </div>

      {report.description && (
        <div className="mt-4 rounded-xl bg-slate-50 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Your details
          </p>

          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-slate-700">
            {report.description}
          </p>
        </div>
      )}

      {report.contextRouteId !== null && (
        <p className="mt-3 text-xs text-slate-500">
          Reported in the context of Route #{report.contextRouteId}
        </p>
      )}

      <p className="mt-4 flex items-center gap-2 text-xs text-slate-500">
        <StatusIcon status={report.status} />

        {statusDescription(report.status)}
      </p>
    </article>
  );
}

// ============================================================
// PAGE
// ============================================================

export default function MyMapReports({
  currentUserId,
}: MyMapReportsProps) {
  // ==========================================================
  // ROUTER
  // ==========================================================

  const location = useLocation();
  const navigate = useNavigate();

  // ==========================================================
  // STATE
  // ==========================================================

  const [reports, setReports] = useState<MyMapReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<ReportFilter>("All");

  const [highlightedReportId, setHighlightedReportId] =
    useState<number | null>(null);

  const [notificationNotice, setNotificationNotice] =
    useState<string | null>(null);

  const scrolledReportIdRef = useRef<number | null>(null);

  // ==========================================================
  // NOTIFICATION SHORTCUT
  // ==========================================================

  const notificationMapReportId = getNotificationMapReportId(
    location.state,
  );

  /**
   * Consume the notification shortcut once.
   *
   * Clear search and status filters so the target report
   * cannot be hidden by the user's previous page filters.
   */
  useEffect(() => {
    if (notificationMapReportId === null) {
      return;
    }

    setSearchTerm("");
    setStatusFilter("All");
    setHighlightedReportId(notificationMapReportId);
    setNotificationNotice(null);

    // Remove consumed router state so refreshing or revisiting
    // this history entry does not repeatedly trigger the shortcut.
    navigate(
      `${location.pathname}${location.search}${location.hash}`,
      {
        replace: true,
        state: null,
      },
    );
  }, [
    notificationMapReportId,
    location.pathname,
    location.search,
    location.hash,
    navigate,
  ]);

  // ==========================================================
  // LOAD REPORTS
  // ==========================================================

  useEffect(() => {
    let active = true;

    setIsLoading(true);
    setErrorMessage(null);

    void getMyMapReports(currentUserId)
      .then((data) => {
        if (!active) return;

        setReports(data);
      })
      .catch((error: unknown) => {
        if (!active) return;

        setReports([]);

        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load your Map Reports.",
        );
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [currentUserId, retryVersion]);

  // ==========================================================
  // VERIFY NOTIFICATION TARGET
  // ==========================================================

  useEffect(() => {
    if (
      isLoading ||
      errorMessage ||
      highlightedReportId === null
    ) {
      return;
    }

    const targetReport = reports.find(
      (report) => report.id === highlightedReportId,
    );

    if (!targetReport) {
      setNotificationNotice(
        `Map Report #${highlightedReportId} is not available in your report history. It may have been removed or may no longer be accessible.`,
      );

      return;
    }

    setNotificationNotice(null);
  }, [
    isLoading,
    errorMessage,
    reports,
    highlightedReportId,
  ]);

  // ==========================================================
  // COUNTS
  // ==========================================================

  const counts = useMemo(() => {
    return {
      total: reports.length,

      pending: reports.filter(
        (report) => report.status === "Pending",
      ).length,

      reviewed: reports.filter(
        (report) => report.status === "Reviewed",
      ).length,

      dismissed: reports.filter(
        (report) => report.status === "Dismissed",
      ).length,
    };
  }, [reports]);

  // ==========================================================
  // FILTERED REPORTS
  // ==========================================================

  const filteredReports = useMemo(() => {
    const search = searchTerm.trim().toLowerCase();

    return reports.filter((report) => {
      const matchesStatus =
        statusFilter === "All" ||
        report.status === statusFilter;

      const matchesSearch = [
        String(report.id),
        report.targetName,
        targetTypeLabel(report.targetType),
        report.reason,
        formatReason(report.reason),
        report.description ?? "",
      ].some((value) =>
        value.toLowerCase().includes(search),
      );

      return matchesStatus && matchesSearch;
    });
  }, [
    reports,
    searchTerm,
    statusFilter,
  ]);

  // ==========================================================
  // SCROLL TO NOTIFICATION TARGET
  // ==========================================================

  useEffect(() => {
    if (highlightedReportId === null) {
      return;
    }

    if (
      scrolledReportIdRef.current === highlightedReportId
    ) {
      return;
    }

    const reportIsVisible = filteredReports.some(
      (report) => report.id === highlightedReportId,
    );

    if (!reportIsVisible) {
      return;
    }

    const targetElement = document.getElementById(
      `map-report-${highlightedReportId}`,
    );

    if (!targetElement) {
      return;
    }

    targetElement.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });

    scrolledReportIdRef.current = highlightedReportId;
  }, [
    highlightedReportId,
    filteredReports,
  ]);

  // ==========================================================
  // RETRY
  // ==========================================================

  const retryLoadingReports = (): void => {
    setReports([]);
    setErrorMessage(null);
    setIsLoading(true);

    setRetryVersion((version) => version + 1);
  };

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <div className="min-h-screen bg-[#F4F8FC] text-slate-800">
      {/* ======================================================
          HEADER
      ====================================================== */}

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex min-h-[76px] max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            to="/home"
            className="inline-flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold text-[#17466D] transition hover:bg-blue-50"
          >
            <ArrowLeft
              aria-hidden="true"
              className="h-4 w-4"
            />

            Back to QRoute
          </Link>

          <Link
            to="/profile"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-[#17466D] hover:text-[#17466D]"
          >
            My Account
          </Link>
        </div>
      </header>

      {/* ======================================================
          MAIN
      ====================================================== */}

      <main className="mx-auto max-w-[1200px] px-4 py-7 sm:px-6 sm:py-10">
        {/* PAGE TITLE */}

        <section className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#17466D]">
              <FileText
                aria-hidden="true"
                className="h-3.5 w-3.5"
              />

              Passenger report history
            </div>

            <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#102E4D] sm:text-3xl">
              My Map Reports
            </h1>

            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Track the map reports you have submitted and see their latest review status.
            </p>
          </div>

          <button
            type="button"
            onClick={retryLoadingReports}
            disabled={isLoading}
            className="inline-flex items-center justify-center gap-2 self-start rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:border-[#17466D] hover:text-[#17466D] disabled:cursor-not-allowed disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw
              aria-hidden="true"
              className={`h-4 w-4 ${
                isLoading ? "animate-spin" : ""
              }`}
            />

            Refresh
          </button>
        </section>

        {/* PRIVACY INFORMATION */}

        <div className="mb-6 rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-sm leading-6 text-blue-900">
          Your report history is private to your signed-in account. The database returns only reports associated with your authenticated user ID.
        </div>

        {/* NOTIFICATION SHORTCUT NOTICE */}

        {notificationNotice && (
          <div
            role="status"
            className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900"
          >
            {notificationNotice}
          </div>
        )}

        {/* REPORT TOTALS */}

        <section
          aria-label="Report totals"
          className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          <ReportSummaryCard
            label="Total reports"
            count={counts.total}
            description="All your map reports"
          />

          <ReportSummaryCard
            label="Pending"
            count={counts.pending}
            description="Waiting for review"
          />

          <ReportSummaryCard
            label="Reviewed"
            count={counts.reviewed}
            description="Reviewed by the team"
          />

          <ReportSummaryCard
            label="Dismissed"
            count={counts.dismissed}
            description="Closed reports"
          />
        </section>

        {/* ====================================================
            REPORT LIST
        ==================================================== */}

        <section aria-label="Your Map Reports">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold text-[#102E4D]">
                Submitted reports
              </h2>

              <p className="mt-1 text-xs text-slate-500">
                {filteredReports.length} of {reports.length}{" "}
                {reports.length === 1 ? "report" : "reports"}
              </p>
            </div>

            {/* SEARCH AND FILTER */}

            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="flex h-11 min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 sm:w-[280px]">
                <Search
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-slate-400"
                />

                <input
                  type="search"
                  value={searchTerm}
                  onChange={(event) =>
                    setSearchTerm(event.currentTarget.value)
                  }
                  placeholder="Search your reports"
                  aria-label="Search your Map Reports"
                  className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
                />
              </label>

              <select
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(
                    event.currentTarget.value as ReportFilter,
                  )
                }
                aria-label="Filter reports by status"
                className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#17466D] sm:min-w-[160px]"
              >
                <option value="All">All statuses</option>
                <option value="Pending">Pending</option>
                <option value="Reviewed">Reviewed</option>
                <option value="Dismissed">Dismissed</option>
              </select>
            </div>
          </div>

          {/* ERROR */}

          {errorMessage ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
              <p
                role="alert"
                className="text-sm font-medium text-red-800"
              >
                {errorMessage}
              </p>

              <button
                type="button"
                onClick={retryLoadingReports}
                disabled={isLoading}
                className="mt-4 rounded-lg bg-[#102E4D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Try again
              </button>
            </div>
          ) : isLoading ? (
            /* LOADING */

            <div
              role="status"
              className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500"
            >
              Loading your Map Reports...
            </div>
          ) : filteredReports.length === 0 ? (
            /* EMPTY */

            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                <FileText
                  aria-hidden="true"
                  className="h-5 w-5"
                />
              </div>

              <h3 className="mt-4 font-semibold text-slate-800">
                {reports.length === 0
                  ? "You have not submitted any map reports yet"
                  : "No matching reports"}
              </h3>

              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
                {reports.length === 0
                  ? "When you report a route, stop, or terminal from the map, its status and submission details will appear here."
                  : "Try another search term or choose a different status filter."}
              </p>

              {reports.length === 0 && (
                <Link
                  to="/home"
                  className="mt-5 inline-flex rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#17466D]"
                >
                  Return to the map
                </Link>
              )}
            </div>
          ) : (
            /* REPORT CARDS */

            <div className="space-y-4">
              {filteredReports.map((report) => (
                <MapReportCard
                  key={report.id}
                  report={report}
                  isHighlighted={
                    report.id === highlightedReportId
                  }
                />
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
