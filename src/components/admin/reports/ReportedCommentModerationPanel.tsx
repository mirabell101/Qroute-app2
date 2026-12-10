import {
  AlertTriangle,
  CheckCircle2,
  LoaderCircle,
  MessageSquare,
  Trash2,
} from "lucide-react";

interface ReportedCommentState {
  reportId: number;
  commentId: string;
  postId: string;
  authorId: string;
  isDeleted: boolean;
}

interface ReportedCommentModerationPanelProps {
  reportId: number;
  commentId: string | null;
  state: ReportedCommentState | null;
  isLoading: boolean;
  isModerating: boolean;
  showDeleteConfirmation: boolean;
  adminNote: string;
  onAdminNoteChange: (value: string) => void;
  onShowDeleteConfirmation: (show: boolean) => void;
  onDelete: (adminNote: string) => void;
}

const ADMIN_NOTE_MAX_LENGTH = 2000;

export default function ReportedCommentModerationPanel({
  reportId,
  commentId,
  state,
  isLoading,
  isModerating,
  showDeleteConfirmation,
  adminNote,
  onAdminNoteChange,
  onShowDeleteConfirmation,
  onDelete,
}: ReportedCommentModerationPanelProps) {
  const hasMatchingState =
    state !== null &&
    state.reportId === reportId &&
    state.commentId === commentId;

  const isDeleted = hasMatchingState && state.isDeleted;

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#12395A]">
          <MessageSquare size={19} />
        </div>

        <div className="min-w-0 flex-1">
          <h4 className="font-semibold text-[#102E4D]">
            Comment moderation
          </h4>

          <p className="mt-1 text-sm leading-5 text-slate-600">
            A reported comment can be soft-deleted from the Community.
            The comment record and its report history are retained.
          </p>
        </div>
      </div>

      {!commentId ? (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700"
        >
          This report does not contain a valid comment ID. Comment
          moderation is unavailable.
        </div>
      ) : isLoading ? (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-600"
        >
          <LoaderCircle size={16} className="animate-spin" />
          Loading the comment's moderation state…
        </div>
      ) : !hasMatchingState ? (
        <div
          role="status"
          className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800"
        >
          The comment's current moderation state is not available.
          Refresh the report details before attempting moderation.
        </div>
      ) : isDeleted ? (
        <div className="mt-4 rounded-lg border border-green-200 bg-green-50 p-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-green-800">
            <CheckCircle2 size={17} />
            Comment soft-deleted
          </div>

          <p className="mt-2 text-sm leading-5 text-green-800">
            This comment is no longer publicly viewable. Its author
            and authorized moderators may still see it where the
            parent post's visibility rules permit.
          </p>

          <p className="mt-2 text-xs leading-5 text-green-700">
            The original comment record and associated reports are
            preserved. Comment restoration is not available in
            Reports Management.
          </p>
        </div>
      ) : (
        <>
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
              <AlertTriangle size={17} />
              Comment is publicly available
            </div>

            <p className="mt-1 text-sm leading-5 text-amber-800">
              Deleting this comment will remove it from public
              comment lists. The original author will retain access
              where the parent post's visibility rules permit.
            </p>
          </div>

          {!showDeleteConfirmation ? (
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                disabled={isModerating}
                onClick={() => onShowDeleteConfirmation(true)}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 size={16} />
                Delete Comment
              </button>
            </div>
          ) : (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4">
              <h5 className="font-semibold text-red-900">
                Confirm comment deletion
              </h5>

              <p className="mt-1 text-sm leading-5 text-red-800">
                This action soft-deletes the reported comment. It
                does not delete the parent post, remove the comment
                record, or change the report's status.
              </p>

              <label className="mt-4 block text-sm font-medium text-red-900">
                Administrator note
                <textarea
                  value={adminNote}
                  onChange={(event) =>
                    onAdminNoteChange(event.target.value)
                  }
                  maxLength={ADMIN_NOTE_MAX_LENGTH}
                  rows={4}
                  disabled={isModerating}
                  placeholder="Explain why this reported comment is being deleted…"
                  className="mt-1 w-full resize-y rounded-lg border border-red-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 disabled:bg-slate-50"
                />
              </label>

              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="text-xs text-red-700">
                  A note is required.
                </p>

                <p className="text-xs text-red-700">
                  {adminNote.length}/{ADMIN_NOTE_MAX_LENGTH}
                </p>
              </div>

              <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={isModerating}
                  onClick={() => {
                    onAdminNoteChange("");
                    onShowDeleteConfirmation(false);
                  }}
                  className="rounded-lg border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-800 transition hover:bg-red-100 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  disabled={
                    isModerating ||
                    !adminNote.trim() ||
                    adminNote.trim().length > ADMIN_NOTE_MAX_LENGTH
                  }
                  onClick={() => onDelete(adminNote)}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isModerating ? (
                    <>
                      <LoaderCircle size={16} className="animate-spin" />
                      Deleting…
                    </>
                  ) : (
                    <>
                      <Trash2 size={16} />
                      Confirm Delete Comment
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {hasMatchingState && (
        <p className="mt-3 text-[11px] text-slate-400">
          Comment ID: {state.commentId}
          {" · "}
          Parent post ID: {state.postId}
        </p>
      )}
    </section>
  );
}