import { AlertTriangle, CheckCircle2, Clock, X } from "lucide-react";
import AdminMapReportPreview from "@/components/admin/AdminMapReportPreview";
import type {
  AdminMapReportRecord,
  AdminMapReportStatus,
  AdminMapReportTargetManagementState,
} from "@/lib/admin/types";
import {
  formatMapReportDate,
  formatMapReportReason,
  formatMapReportReporter,
  getMapReportTargetLabel,
} from "../../../pages/admin/reports/reportsModel";;
import MapReportTargetManagement from "./MapReportTargetManagement";

interface MapReportReviewModalProps {
  report: AdminMapReportRecord;
  isUpdating: boolean;
  isApplyingTargetAction: boolean;
  updateError: string | null;
  updateNotice: string | null;
  adminNote: string;
  targetManagement: AdminMapReportTargetManagementState | null;
  isTargetManagementLoading: boolean;
  targetManagementError: string | null;
  onAdminNoteChange: (value: string) => void;
  onClose: () => void;
  onRetryTargetManagement: () => void;
  onApplyTargetAction: () => void;
  onUpdateStatus: (status: Exclude<AdminMapReportStatus, "Pending">) => void;
}

export default function MapReportReviewModal({
  report,
  isUpdating,
  isApplyingTargetAction,
  updateError,
  updateNotice,
  adminNote,
  targetManagement,
  isTargetManagementLoading,
  targetManagementError,
  onAdminNoteChange,
  onClose,
  onRetryTargetManagement,
  onApplyTargetAction,
  onUpdateStatus,
}: MapReportReviewModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="map-report-modal-title"
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="map-report-modal-title" className="text-xl font-bold text-[#102E4D]">
              Map Report #{report.id}
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Review the reported map information and submission details.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Map Report details"
            disabled={isUpdating || isApplyingTargetAction}
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <div className="mt-6 space-y-5">
          <div className="flex items-start gap-3 rounded-xl bg-orange-50 p-4">
            <AlertTriangle size={22} className="mt-0.5 shrink-0 text-orange-600" />
            <div className="min-w-0">
              <p className="font-semibold text-slate-800">
                {getMapReportTargetLabel(report)}
              </p>
              <p className="mt-1 text-xs capitalize text-slate-500">
                {report.targetType} report
              </p>
              <p className="mt-2 text-sm font-medium text-orange-800">
                {formatMapReportReason(report.reason)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-[#F4F8FC] p-4">
              <p className="text-xs text-slate-500">Report ID</p>
              <p className="mt-1 font-semibold text-[#102E4D]">#{report.id}</p>
            </div>
            <div className="rounded-xl bg-[#F4F8FC] p-4">
              <p className="text-xs text-slate-500">Reporter</p>
              <p className="mt-1 font-semibold text-[#102E4D]">
                {formatMapReportReporter(report.reporterDisplayName)}
              </p>
            </div>
            <div className="rounded-xl bg-[#F4F8FC] p-4">
              <p className="text-xs text-slate-500">Date submitted</p>
              <p className="mt-1 font-semibold text-[#102E4D]">
                {formatMapReportDate(report.createdAt)}
              </p>
            </div>
            <div className="rounded-xl bg-[#F4F8FC] p-4">
              <p className="text-xs text-slate-500">Current status</p>
              <p className="mt-1 font-semibold text-[#102E4D]">{report.status}</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
              Report description
            </p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">
              {report.description?.trim() || "No additional description provided."}
            </p>
          </div>

          <AdminMapReportPreview report={report} />

          {report.status !== "Pending" && (
            <div className="rounded-xl border border-slate-200 p-4">
              <h4 className="font-semibold text-[#102E4D]">Review information</h4>
              <div className="mt-3 space-y-2 text-sm">
                <p className="break-all text-slate-600">
                  <span className="font-medium text-slate-800">Reviewed by:</span>{" "}
                  {report.reviewedBy ?? "Unavailable"}
                </p>
                <p className="text-slate-600">
                  <span className="font-medium text-slate-800">Reviewed at:</span>{" "}
                  {report.reviewedAt ? formatMapReportDate(report.reviewedAt) : "Unavailable"}
                </p>
                <p className="whitespace-pre-wrap text-slate-600">
                  <span className="font-medium text-slate-800">Administrator note:</span>{" "}
                  {report.adminNote?.trim() || "None"}
                </p>
              </div>
            </div>
          )}

          <MapReportTargetManagement
            report={report}
            state={targetManagement}
            isLoading={isTargetManagementLoading}
            errorMessage={targetManagementError}
            isApplyingAction={isApplyingTargetAction}
            isUpdatingReport={isUpdating}
            adminNote={adminNote}
            onRetry={onRetryTargetManagement}
            onApplyAction={onApplyTargetAction}
          />

          {report.status === "Pending" && (
            <div>
              <label
                htmlFor="map-report-admin-note"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
              >
                Administrator note
                <span className="ml-1 font-normal normal-case text-slate-400">
                  (Required for Archive/Re-instate or Dismiss)
                </span>
              </label>
              <textarea
                id="map-report-admin-note"
                value={adminNote}
                onChange={(event) => onAdminNoteChange(event.target.value)}
                maxLength={2000}
                rows={4}
                disabled={isUpdating || isApplyingTargetAction}
                placeholder="Explain why the reported target is being archived/re-instated, or why this report is being dismissed."
                className="mt-2 w-full resize-y rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
              />
              <p className="mt-1 text-right text-[11px] text-slate-400">
                {adminNote.length}/2000 characters
              </p>
              <p className="mt-1 text-xs leading-5 text-slate-500">
                A target action is committed immediately with this note. Closing without Confirm or Dismiss leaves the Map Report Pending; its target-action history is retained.
              </p>
            </div>
          )}

          {updateError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              {updateError}
            </p>
          )}
          {updateNotice && (
            <p role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
              {updateNotice}
            </p>
          )}

          {report.status === "Pending" && (
            <p className="text-xs leading-5 text-slate-500">
              Confirm or Dismiss changes only this Map Report. Other reports submitted about the same route, stop, or terminal remain unchanged. Confirm becomes available after a successful target action is recorded for this exact report.
            </p>
          )}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={isUpdating || isApplyingTargetAction}
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
          >
            Close
          </button>

          {report.status === "Pending" ? (
            <>
              <button
                type="button"
                disabled={isUpdating || isApplyingTargetAction || !adminNote.trim()}
                onClick={() => onUpdateStatus("Dismissed")}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isUpdating ? "Updating..." : "Dismiss"}
              </button>
              <button
                type="button"
                disabled={
                  isUpdating ||
                  isApplyingTargetAction ||
                  isTargetManagementLoading ||
                  !targetManagement?.canConfirm ||
                  targetManagement.reportId !== report.id
                }
                onClick={() => onUpdateStatus("Reviewed")}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle2 size={16} />
                {isUpdating ? "Confirming..." : "Confirm"}
              </button>
            </>
          ) : (
            <div className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-600">
              {report.status === "Reviewed" ? <CheckCircle2 size={16} /> : <Clock size={16} />}
              {report.status}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
