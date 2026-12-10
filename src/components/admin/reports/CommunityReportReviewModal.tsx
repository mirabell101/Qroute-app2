import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, X } from "lucide-react";

import AccountAvatar from "@/components/account/AccountAvatar";
import type {
  AdminReportRecord,
  AdminUserRestrictionPayload,
} from "@/lib/admin/types";
import type { ReportStatus } from "@/pages/admin/reports/reportsModel";

import CommunityPostPreview from "./CommunityPostPreview";
import ReportedPostModerationPanel from "./ReportedPostModerationPanel";
import ReportedUserModerationPanel from "./ReportedUserModerationPanel";

interface ReportedPostState {
  reportId: number;
  postId: string;
  isHidden: boolean;
}

interface CommunityReportReviewModalProps {
  report: AdminReportRecord;
  adminUserId: string | null;
  isUpdating: boolean;
  updateError: string | null;
  moderationError: string | null;
  moderationNotice: string | null;
  reportedPostState: ReportedPostState | null;
  reportedPostDeleted: boolean;
  reportedPostLoading: boolean;
  isModeratingPost: boolean;
  showDeletePostConfirmation: boolean;
  restrictionAction: AdminUserRestrictionPayload["action"];
  restrictionDuration: string;
  restrictionReason: string;
  isApplyingRestriction: boolean;

  onClose: () => void;
  onUpdateStatus: (id: number, status: ReportStatus) => void;

  onSetPostVisibility: (
    isHidden: boolean,
    adminNote: string,
  ) => void;
  onDeletePost: (adminNote: string) => void;
  onRestoreDeletedPost: (adminNote: string) => void;
  onShowDeletePostConfirmation: (show: boolean) => void;

  onApplyUserRestriction: () => void;
  onRestrictionActionChange: (
    value: AdminUserRestrictionPayload["action"],
  ) => void;
  onRestrictionDurationChange: (value: string) => void;
  onRestrictionReasonChange: (value: string) => void;
}

export default function CommunityReportReviewModal({
  report,
  adminUserId,
  isUpdating,
  updateError,
  moderationError,
  moderationNotice,
  reportedPostState,
  reportedPostDeleted,
  reportedPostLoading,
  isModeratingPost,
  showDeletePostConfirmation,
  restrictionAction,
  restrictionDuration,
  restrictionReason,
  isApplyingRestriction,
  onClose,
  onUpdateStatus,
  onSetPostVisibility,
  onDeletePost,
  onRestoreDeletedPost,
  onShowDeletePostConfirmation,
  onApplyUserRestriction,
  onRestrictionActionChange,
  onRestrictionDurationChange,
  onRestrictionReasonChange,
}: CommunityReportReviewModalProps) {
  const isPostReport = report.type === "Post";

  const [adminNote, setAdminNote] = useState("");

  // Do not carry a moderation note from one report to another.
  useEffect(() => {
    setAdminNote("");
    onShowDeletePostConfirmation(false);
  }, [report.id, report.postId, onShowDeletePostConfirmation]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 sm:p-4"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-modal-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[94vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
          <div>
            <h3
              id="report-modal-title"
              className="text-xl font-bold text-[#102E4D]"
            >
              Review Report
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              Review the details before deciding on the report.
            </p>
          </div>

          <button
            type="button"
            aria-label="Close report details"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
          >
            <X size={20} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="space-y-4">
            <div className="flex items-center gap-3 rounded-xl bg-orange-50 p-4">
              <AlertTriangle
                size={22}
                className="shrink-0 text-orange-600"
              />

              <div>
                <p className="font-semibold text-slate-800">
                  {report.reason}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Report target: {report.type}
                </p>
              </div>
            </div>

            {isPostReport ? (
              <section className="space-y-3">
                <div>
                  <h4 className="font-semibold text-[#102E4D]">
                    Reported Community Post
                  </h4>
                  <p className="mt-1 text-xs text-slate-500">
                    Preview of the reported post, including its moderation
                    status.
                  </p>
                </div>

                <CommunityPostPreview
                  postId={report.postId ?? null}
                  expectedUserId={adminUserId}
                  isHiddenOverride={
                    reportedPostState?.reportId === report.id
                      ? reportedPostState.isHidden
                      : undefined
                  }
                  isDeleted={reportedPostDeleted}
                />

                {report.reportedContent && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Reported content captured with the report
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-700">
                      {report.reportedContent}
                    </p>
                  </div>
                )}
              </section>
            ) : (
              <>
                <div>
                  <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                    Reported content
                  </p>
                  <p className="mt-1 whitespace-pre-wrap break-words font-semibold text-slate-800">
                    {report.reportedContent}
                  </p>
                </div>

                <div className="flex flex-col items-center rounded-xl bg-[#F4F8FC] px-4 py-6 text-center">
                  <AccountAvatar
                    account={{
                      email: "",
                      username: null,
                      displayName: report.reportedUser,
                      profilePhotoUrl: report.reportedUserProfilePhotoUrl,
                      googleProfilePhotoUrl:
                        report.reportedUserGoogleProfilePhotoUrl,
                    }}
                    className="h-24 w-24 bg-[#DCE9F7] text-[#102E4D]"
                    iconSize={44}
                  />

                  <p className="mt-3 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Reported User
                  </p>
                  <p className="mt-1 break-words text-base font-bold text-[#102E4D]">
                    {report.reportedUser}
                  </p>
                </div>
              </>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-xl bg-[#F4F8FC] p-4">
                <p className="text-xs text-slate-500">Date submitted</p>
                <p className="mt-1 font-semibold text-[#102E4D]">
                  {report.date}
                </p>
              </div>

              <div className="rounded-xl bg-[#F4F8FC] p-4">
                <p className="text-xs text-slate-500">Current status</p>
                <p className="mt-1 font-semibold text-[#102E4D]">
                  {report.status}
                </p>
              </div>
            </div>

            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Report details
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                {report.description?.trim() ||
                  "No additional details provided."}
              </p>
            </div>
          </div>

          {isPostReport && (
            <ReportedPostModerationPanel
              reportId={report.id}
              postId={report.postId ?? null}
              state={reportedPostState}
              isDeleted={reportedPostDeleted}
              isLoading={reportedPostLoading}
              isModerating={isModeratingPost}
              showDeleteConfirmation={showDeletePostConfirmation}
              adminNote={adminNote}
              onAdminNoteChange={setAdminNote}
              onSetVisibility={onSetPostVisibility}
              onShowDeleteConfirmation={onShowDeletePostConfirmation}
              onDelete={onDeletePost}
              onRestoreDeleted={onRestoreDeletedPost}
            />
          )}

          {report.type === "User" && (
            <ReportedUserModerationPanel
              reportedUserId={report.reportedUserId ?? null}
              action={restrictionAction}
              duration={restrictionDuration}
              reason={restrictionReason}
              isApplying={isApplyingRestriction}
              onActionChange={onRestrictionActionChange}
              onDurationChange={onRestrictionDurationChange}
              onReasonChange={onRestrictionReasonChange}
              onApply={onApplyUserRestriction}
            />
          )}

          {report.type === "Comment" && (
            <section className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <h4 className="font-semibold text-[#102E4D]">
                Comment moderation
              </h4>
              <p className="mt-1 text-sm leading-5 text-slate-600">
                Hide and delete actions are not available for comments yet.
                You can still dismiss or mark this report Reviewed
                independently.
              </p>
            </section>
          )}

          {(moderationError || moderationNotice) && (
            <div
              role={moderationError ? "alert" : "status"}
              className={`mt-4 rounded-lg px-4 py-3 text-sm ${
                moderationError
                  ? "border border-red-200 bg-red-50 text-red-800"
                  : "border border-green-200 bg-green-50 text-green-800"
              }`}
            >
              {moderationError ?? moderationNotice}
            </div>
          )}

          {updateError && (
            <p
              role="alert"
              className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {updateError}
            </p>
          )}

          {report.status === "Pending" && (
            <p className="mt-5 text-xs leading-5 text-slate-500">
              Mark Reviewed updates every pending report for this exact
              reported target. Dismiss affects only this report. Neither
              action changes the underlying post or user moderation state.
            </p>
          )}
        </div>

        <footer className="flex shrink-0 flex-col-reverse gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
          >
            Close
          </button>

          {report.status === "Pending" ? (
            <>
              <button
                type="button"
                disabled={isUpdating}
                onClick={() => onUpdateStatus(report.id, "Dismissed")}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
              >
                Dismiss
              </button>

              <button
                type="button"
                disabled={isUpdating}
                onClick={() => onUpdateStatus(report.id, "Reviewed")}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:opacity-50"
              >
                <CheckCircle2 size={16} />
                {isUpdating ? "Updating..." : "Mark Reviewed"}
              </button>
            </>
          ) : (
            <div className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-600">
              {report.status === "Reviewed" ? (
                <CheckCircle2 size={16} />
              ) : (
                <Clock size={16} />
              )}
              {report.status}
            </div>
          )}
        </footer>
      </section>
    </div>
  );
}