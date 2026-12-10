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

  onSetVisibility: (
    isHidden: boolean,
    adminNote: string,
  ) => void;
  onShowDeleteConfirmation: (show: boolean) => void;
  onDelete: (adminNote: string) => void;
  onRestoreDeleted: (adminNote: string) => void;
}

const ADMIN_NOTE_MAX_LENGTH = 2000;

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

  const trimmedNote = adminNote.trim();
  const isNoteValid =
    trimmedNote.length > 0 &&
    trimmedNote.length <= ADMIN_NOTE_MAX_LENGTH;

  const actionsDisabled =
    isModerating || isLoading || !isNoteValid;

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h4 className="font-semibold text-[#102E4D]">
            Post moderation
          </h4>
          <p className="mt-1 text-xs text-slate-500">
            These actions affect the reported post, not the report's review
            status.
          </p>
        </div>

        {isLoading ? (
          <span className="text-xs text-slate-500">
            Loading post state...
          </span>
        ) : isDeleted ? (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            Soft-deleted
          </span>
        ) : hasCurrentState ? (
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
              state!.isHidden
                ? "bg-amber-50 text-amber-800"
                : "bg-green-50 text-green-700"
            }`}
          >
            {state!.isHidden ? "Hidden" : "Visible"}
          </span>
        ) : null}
      </div>

      {!postId && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          This report does not contain a usable post ID, so the reported
          post cannot be moderated from this record.
        </p>
      )}

      {postId && (
        <>
          <div className="mt-4">
            <label
              htmlFor="reported-post-admin-note"
              className="block text-sm font-semibold text-slate-800"
            >
              Administrator note{" "}
              <span className="text-red-600">*</span>
            </label>

            <p className="mt-1 text-xs leading-5 text-slate-500">
              Explain why you are taking this moderation action. This note
              will be saved with the moderation audit record.
            </p>

            <textarea
              id="reported-post-admin-note"
              value={adminNote}
              onChange={(event) => onAdminNoteChange(event.target.value)}
              maxLength={ADMIN_NOTE_MAX_LENGTH}
              rows={3}
              disabled={isModerating}
              placeholder="Enter the reason for this moderation action..."
              className="mt-2 w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#19476D] focus:ring-2 focus:ring-[#19476D]/10 disabled:cursor-not-allowed disabled:bg-slate-50"
            />

            <div className="mt-1 flex items-center justify-between gap-3">
              <p
                className={`text-xs ${
                  !isNoteValid
                    ? "text-amber-700"
                    : "text-slate-500"
                }`}
              >
                {trimmedNote.length === 0
                  ? "A note is required before you can moderate this post."
                  : "The note will be trimmed before it is saved."}
              </p>

              <span
                className={`shrink-0 text-xs tabular-nums ${
                  adminNote.length >= ADMIN_NOTE_MAX_LENGTH
                    ? "text-amber-700"
                    : "text-slate-400"
                }`}
              >
                {adminNote.length}/{ADMIN_NOTE_MAX_LENGTH}
              </span>
            </div>
          </div>

          {!isDeleted ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={
                  isModerating ||
                  isLoading ||
                  !hasCurrentState ||
                  Boolean(state?.isHidden) ||
                  !isNoteValid
                }
                onClick={() => onSetVisibility(true, trimmedNote)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <EyeOff size={15} />
                Hide post
              </button>

              <button
                type="button"
                disabled={
                  isModerating ||
                  isLoading ||
                  !hasCurrentState ||
                  !state?.isHidden ||
                  !isNoteValid
                }
                onClick={() => onSetVisibility(false, trimmedNote)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3.5 py-2 text-sm font-semibold text-green-800 transition hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Eye size={15} />
                Restore visibility
              </button>

              {!showDeleteConfirmation ? (
                <button
                  type="button"
                  disabled={
                    isModerating ||
                    isLoading ||
                    !hasCurrentState ||
                    !isNoteValid
                  }
                  onClick={() => onShowDeleteConfirmation(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 size={15} />
                  Soft-delete post
                </button>
              ) : (
                <div className="w-full rounded-lg border border-red-200 bg-red-50 p-3">
                  <p className="text-sm font-semibold text-red-800">
                    Soft-delete this post?
                  </p>

                  <p className="mt-1 text-xs leading-5 text-red-700">
                    The post will be removed from the public Community feed,
                    but its record, comments, votes, reports, and photos
                    will be preserved. An administrator can reinstate it
                    later. This will not automatically mark the report
                    Reviewed.
                  </p>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={actionsDisabled || !hasCurrentState}
                      onClick={() => onDelete(trimmedNote)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 size={15} />
                      {isModerating
                        ? "Deleting..."
                        : "Confirm soft-delete"}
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
          ) : (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-sm leading-5 text-slate-600">
                This post is soft-deleted. It is excluded from the public
                Community feed, but its existing data and photos are
                retained.
              </p>

              <button
                type="button"
                disabled={actionsDisabled}
                onClick={() => onRestoreDeleted(trimmedNote)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3.5 py-2 text-sm font-semibold text-green-800 transition hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw size={15} />
                {isModerating
                  ? "Reinstating..."
                  : "Reinstate deleted post"}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}