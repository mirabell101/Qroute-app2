import { Eye, EyeOff, RotateCcw, Trash2 } from "lucide-react";

interface ReportedPostModerationState {
  reportId: number;
  postId: string;
  isHidden: boolean;
}

interface ReportedPostModerationPanelProps {
  reportId: number;
  postId: string | null;
  state: ReportedPostModerationState | null;
  isDeleted: boolean;
  isLoading: boolean;
  isModerating: boolean;
  showDeleteConfirmation: boolean;
  adminNote: string;
  onAdminNoteChange: (value: string) => void;
  onSetVisibility: (isHidden: boolean) => void;
  onShowDeleteConfirmation: (show: boolean) => void;
  onDelete: () => void;
  onRestoreDeleted: () => void;
}

export default function ReportedPostModerationPanel({
  reportId,
  postId,
  state,
  isDeleted,
  isLoading,
  isModerating,
  showDeleteConfirmation,
  adminNote,
  onAdminNoteChange,
  onSetVisibility,
  onShowDeleteConfirmation,
  onDelete,
  onRestoreDeleted,
}: ReportedPostModerationPanelProps) {
  const hasCurrentState = Boolean(
    state && state.reportId === reportId && state.postId === postId,
  );
  const hasAdminNote = Boolean(adminNote.trim());

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h4 className="font-semibold text-[#102E4D]">Post moderation</h4>
          <p className="mt-1 text-xs text-slate-500">
            These actions affect the reported post, not the report&apos;s review status.
          </p>
        </div>
        {isLoading ? (
          <span className="text-xs text-slate-500">Loading post state...</span>
        ) : isDeleted ? (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            Soft-deleted
          </span>
        ) : hasCurrentState ? (
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
              state!.isHidden ? "bg-amber-50 text-amber-800" : "bg-green-50 text-green-700"
            }`}
          >
            {state!.isHidden ? "Hidden" : "Visible"}
          </span>
        ) : null}
      </div>

      {!postId && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          This report does not contain a usable post ID, so the reported post cannot be moderated from this record.
        </p>
      )}

      {postId && (
        <div className="mt-4 space-y-3">
          <div>
            <label htmlFor="reported-post-admin-note" className="mb-1.5 block text-xs font-semibold text-slate-600">
              Administrator note <span className="text-red-600">*</span>
            </label>
            <textarea
              id="reported-post-admin-note"
              value={adminNote}
              onChange={(event) => onAdminNoteChange(event.target.value)}
              maxLength={2000}
              rows={3}
              disabled={isModerating}
              placeholder="Explain the reason for this post moderation action."
              className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
            />
            <p className="mt-1 text-right text-[11px] text-slate-400">{adminNote.length}/2000 characters</p>
          </div>

          {isDeleted ? (
            <button
              type="button"
              disabled={isModerating || isLoading || !hasAdminNote}
              onClick={onRestoreDeleted}
              className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3.5 py-2 text-sm font-semibold text-green-800 transition hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw size={15} />
              {isModerating ? "Reinstating..." : "Reinstate deleted post"}
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isModerating || isLoading || !hasCurrentState || Boolean(state?.isHidden) || !hasAdminNote}
                onClick={() => onSetVisibility(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <EyeOff size={15} /> Hide post
              </button>
              <button
                type="button"
                disabled={isModerating || isLoading || !hasCurrentState || !state?.isHidden || !hasAdminNote}
                onClick={() => onSetVisibility(false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3.5 py-2 text-sm font-semibold text-green-800 transition hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Eye size={15} /> Restore hidden post
              </button>
              {!showDeleteConfirmation ? (
                <button
                  type="button"
                  disabled={isModerating || isLoading || !hasCurrentState || !hasAdminNote}
                  onClick={() => onShowDeleteConfirmation(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 size={15} /> Soft-delete post
                </button>
              ) : (
                <div className="w-full rounded-lg border border-red-200 bg-red-50 p-3">
                  <p className="text-sm font-semibold text-red-800">Soft-delete this post?</p>
                  <p className="mt-1 text-xs leading-5 text-red-700">
                    The post and its related records will be retained. You can reinstate it later. The report will not automatically be marked Reviewed.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isModerating || !hasAdminNote}
                      onClick={onDelete}
                      className="rounded-lg bg-red-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                    >
                      {isModerating ? "Deleting..." : "Confirm soft deletion"}
                    </button>
                    <button
                      type="button"
                      disabled={isModerating}
                      onClick={() => onShowDeleteConfirmation(false)}
                      className="rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
