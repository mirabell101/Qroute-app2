import { Eye, EyeOff } from "lucide-react";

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
  onSetVisibility: (isHidden: boolean) => void;
  onShowDeleteConfirmation: (show: boolean) => void;
  onDelete: () => void;
}

export default function ReportedPostModerationPanel({
  reportId,
  postId,
  state,
  isDeleted,
  isLoading,
  isModerating,
  showDeleteConfirmation,
  onSetVisibility,
  onShowDeleteConfirmation,
  onDelete,
}: ReportedPostModerationPanelProps) {
  const hasCurrentState = Boolean(
    state && state.reportId === reportId && state.postId === postId,
  );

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
            Permanently deleted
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
          This report does not contain a usable post ID, so the reported post cannot be moderated from this record.
        </p>
      )}

      {postId && !isDeleted && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            disabled={
              isModerating ||
              isLoading ||
              !hasCurrentState ||
              Boolean(state?.isHidden)
            }
            onClick={() => onSetVisibility(true)}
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
              !state?.isHidden
            }
            onClick={() => onSetVisibility(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-green-200 bg-green-50 px-3.5 py-2 text-sm font-semibold text-green-800 transition hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Eye size={15} />
            Restore post
          </button>

          {!showDeleteConfirmation ? (
            <button
              type="button"
              disabled={isModerating || isLoading || !hasCurrentState}
              onClick={() => onShowDeleteConfirmation(true)}
              className="rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Permanently delete post
            </button>
          ) : (
            <div className="w-full rounded-lg border border-red-200 bg-red-50 p-3">
              <p className="text-sm font-semibold text-red-800">
                Permanently delete this post?
              </p>
              <p className="mt-1 text-xs leading-5 text-red-700">
                This cannot be undone. The report will not automatically be marked Reviewed.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isModerating}
                  onClick={onDelete}
                  className="rounded-lg bg-red-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  {isModerating ? "Deleting..." : "Confirm permanent deletion"}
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
    </section>
  );
}
