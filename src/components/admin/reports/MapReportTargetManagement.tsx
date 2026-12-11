import type {
  AdminMapReportRecord,
  AdminMapReportTargetManagementState,
} from "@/lib/admin/types";
import { formatMapReportDate, getMapReportTargetLabel } from "../../../pages/admin/reports/reportsModel";;

interface MapReportTargetManagementProps {
  report: AdminMapReportRecord;
  state: AdminMapReportTargetManagementState | null;
  isLoading: boolean;
  errorMessage: string | null;
  isApplyingAction: boolean;
  isUpdatingReport: boolean;
  adminNote: string;
  onRetry: () => void;
  onApplyAction: () => void;
}

export default function MapReportTargetManagement({
  report,
  state,
  isLoading,
  errorMessage,
  isApplyingAction,
  isUpdatingReport,
  adminNote,
  onRetry,
  onApplyAction,
}: MapReportTargetManagementProps) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div>
        <h4 className="font-semibold text-[#102E4D]">Target Management</h4>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Manage only the exact route, stop, or terminal associated with this report. Archive or Re-instate is applied immediately and does not change the report status.
        </p>
      </div>

      {isLoading ? (
        <p className="mt-4 text-sm text-slate-500">
          Loading current target state and action history...
        </p>
      ) : errorMessage ? (
        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p role="alert" className="text-sm text-amber-800">
            {errorMessage}
          </p>
          <button
            type="button"
            disabled={isApplyingAction || isUpdatingReport}
            onClick={onRetry}
            className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Retry target state
          </button>
        </div>
      ) : state ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#F4F8FC] p-3">
            <div className="min-w-0">
              <p className="text-xs text-slate-500">Current target</p>
              <p className="mt-1 break-words text-sm font-semibold text-[#102E4D]">
                {state.targetName || getMapReportTargetLabel(report)}
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                !state.targetExists
                  ? "bg-slate-100 text-slate-600"
                  : state.isArchived
                    ? "bg-amber-50 text-amber-800"
                    : "bg-green-50 text-green-700"
              }`}
            >
              {!state.targetExists
                ? "Missing"
                : state.isArchived
                  ? "Archived"
                  : "Active"}
            </span>
          </div>

          {report.status === "Pending" &&
          state.reportStatus === "Pending" &&
          state.availableAction === "archive" ? (
            <button
              type="button"
              disabled={isApplyingAction || isUpdatingReport || !adminNote.trim()}
              onClick={onApplyAction}
              className="inline-flex items-center justify-center rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isApplyingAction ? "Archiving..." : "Archive"}
            </button>
          ) : report.status === "Pending" &&
            state.reportStatus === "Pending" &&
            state.availableAction === "reinstate" ? (
            <button
              type="button"
              disabled={isApplyingAction || isUpdatingReport || !adminNote.trim()}
              onClick={onApplyAction}
              className="inline-flex items-center justify-center rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isApplyingAction ? "Re-instating..." : "Re-instate"}
            </button>
          ) : report.status !== "Pending" || state.reportStatus !== "Pending" ? (
            <p className="text-sm text-slate-500">
              This report is no longer pending, so target actions are unavailable.
            </p>
          ) : !state.targetExists ? (
            <p className="text-sm text-slate-500">
              No target action is available because this target record no longer exists.
            </p>
          ) : state.isArchived ? (
            <p className="text-sm text-slate-500">
              Re-instate is unavailable because the existing archive-recovery checks do not currently permit a safe restoration.
            </p>
          ) : (
            <p className="text-sm text-slate-500">
              No target action is currently available.
            </p>
          )}

          <div className="border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between gap-3">
              <h5 className="text-sm font-semibold text-[#102E4D]">
                Target action history
              </h5>
              <span className="text-xs text-slate-400">
                {state.actionHistory.length} {state.actionHistory.length === 1 ? "action" : "actions"}
              </span>
            </div>

            {state.actionHistory.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500">
                No Archive or Re-instate actions have been recorded for this report.
              </p>
            ) : (
              <ol className="mt-3 space-y-3">
                {state.actionHistory.map((historyItem) => (
                  <li
                    key={historyItem.actionId}
                    className="rounded-lg border border-slate-200 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#102E4D]">
                        {historyItem.action === "archive" ? "Archived" : "Re-instated"}
                      </p>
                      <p className="text-xs text-slate-400">
                        {formatMapReportDate(historyItem.performedAt)}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      By {historyItem.adminDisplayName}
                    </p>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-slate-600">
                      {historyItem.adminNote}
                    </p>
                    <p className="mt-2 text-[11px] text-slate-400">
                      {historyItem.notificationRecipientCount} eligible {historyItem.notificationRecipientCount === 1 ? "reporter" : "reporters"} notified
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-4 text-sm text-slate-500">
          Target state has not been loaded.
        </p>
      )}
    </section>
  );
}
