import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { Flag, X } from "lucide-react";

import {
  MAP_REPORT_REASON_OPTIONS,
  MapReportSubmissionError,
  submitMapReport,
} from "./mapReports";
import type {
  MapReportDialogTarget,
  MapReportReason,
  MapReportSubmissionResult,
} from "./mapReports";

type MapReportDialogProps = {
  target: MapReportDialogTarget;
  onClose: () => void;
};

function targetTypeLabel(targetType: MapReportDialogTarget["targetType"]): string {
  switch (targetType) {
    case "terminal":
      return "Terminal";
    case "stop":
      return "Stop";
    case "route":
      return "Route";
  }
}

function statusLabel(status: string): string {
  if (status.toLowerCase() === "pending") {
    return "Pending";
  }

  return status.length > 0
    ? status.charAt(0).toUpperCase() + status.slice(1)
    : "Pending";
}

export function MapReportDialog({
  target,
  onClose,
}: MapReportDialogProps) {
  const [reason, setReason] = useState<MapReportReason | "">("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<MapReportSubmissionError | null>(null);
  const [result, setResult] =
    useState<MapReportSubmissionResult | null>(null);

  const reasonOptions = MAP_REPORT_REASON_OPTIONS[target.targetType];
  const descriptionRequired = reason === "other";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!reason || submitting || result) {
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const submission = await submitMapReport({
        ...target,
        reason,
        description,
      });

      setResult(submission);
    } catch (cause: unknown) {
      // Keep the raw failure available to developers without exposing database
      // messages, constraint names, SQL details, or server hints in the UI.
      console.error("[MapReportDialog] Map report submission failed:", cause);

      setError(
        cause instanceof MapReportSubmissionError
          ? cause
          : new MapReportSubmissionError(
              "unknown",
              "We couldn't submit your report right now. Please try again. If the problem continues, check My Map Reports before submitting again.",
            ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="map-report-dialog-title"
      className="fixed inset-0 z-[5100] flex items-center justify-center bg-black/50 p-4"
    >
      <div className="max-h-[min(90vh,680px)] w-full max-w-md overflow-y-auto rounded-xl bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="map-report-dialog-title"
              className="text-lg font-semibold text-gray-900"
            >
              Report {targetTypeLabel(target.targetType).toLowerCase()}
            </h2>
            <p className="mt-1 text-xs text-gray-500">
              Help keep QRoute map information accurate.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close report dialog"
            disabled={submitting}
            className="rounded-full p-1.5 text-gray-500 hover:bg-gray-100 disabled:opacity-50"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 rounded-lg bg-gray-50 px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">
            Report target
          </p>
          <p className="mt-1 break-words text-sm font-medium text-gray-800">
            {target.targetName}
          </p>
        </div>

        {result ? (
          <div className="mt-5" role="status" aria-live="polite">
            <div className="flex items-center gap-2 text-sm font-semibold text-green-700">
              <Flag aria-hidden="true" className="h-4 w-4" />
              Report submitted
            </div>
            <p className="mt-2 text-sm text-gray-700">
              Your report has been received and is currently{" "}
              <strong>{statusLabel(result.status)}</strong>.
            </p>
            <p className="mt-2 text-sm text-gray-700">
              Report ID: <strong>#{result.reportId}</strong>
            </p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Done
              </button>
              <Link
                to="/my-reports"
                className="rounded-lg bg-[#0f2a47] px-4 py-2 text-center text-sm font-semibold text-white hover:bg-[#183b60]"
              >
                View My Reports
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={(event) => void handleSubmit(event)}>
            <label
              htmlFor="map-report-reason"
              className="mt-4 block text-xs font-semibold text-gray-700"
            >
              What is the issue?
            </label>
            <select
              id="map-report-reason"
              value={reason}
              required
              disabled={submitting}
              onChange={(event) => {
                setReason(event.currentTarget.value as MapReportReason | "");
                setError(null);
              }}
              className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-800 outline-none focus:border-[#0f2a47] focus:ring-2 focus:ring-[#0f2a47]/10 disabled:bg-gray-100"
            >
              <option value="" disabled>
                Select a reason
              </option>
              {reasonOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <label
              htmlFor="map-report-description"
              className="mt-4 block text-xs font-semibold text-gray-700"
            >
              Additional details {descriptionRequired ? "(required)" : "(optional)"}
            </label>
            <textarea
              id="map-report-description"
              value={description}
              maxLength={2000}
              required={descriptionRequired}
              disabled={submitting}
              onChange={(event) => {
                setDescription(event.currentTarget.value);
                setError(null);
              }}
              rows={4}
              placeholder="Describe what should be corrected..."
              className="mt-1 w-full resize-y rounded-lg border border-gray-300 px-3 py-2.5 text-sm text-gray-800 outline-none placeholder:text-gray-400 focus:border-[#0f2a47] focus:ring-2 focus:ring-[#0f2a47]/10 disabled:bg-gray-100"
            />
            <p className="mt-1 text-right text-[10px] text-gray-400">
              {description.length}/2,000
            </p>

            {error && (
              <div
                role="alert"
                aria-live="assertive"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                <p>{error.message}</p>
                {error.code === "duplicate_pending" && (
                  <Link
                    to="/my-reports"
                    className="mt-2 inline-block font-semibold text-[#0f2a47] underline underline-offset-2 hover:text-[#183b60]"
                  >
                    View My Reports
                  </Link>
                )}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !reason}
                className="rounded-lg bg-[#0f2a47] px-4 py-2 text-sm font-semibold text-white hover:bg-[#183b60] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? "Submitting..." : "Submit report"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
