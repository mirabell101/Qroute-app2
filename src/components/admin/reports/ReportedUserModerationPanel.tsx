import type { AdminUserRestrictionPayload } from "@/lib/admin/types";

interface ReportedUserModerationPanelProps {
  reportedUserId: string | null;
  action: AdminUserRestrictionPayload["action"];
  duration: string;
  reason: string;
  isApplying: boolean;
  onActionChange: (value: AdminUserRestrictionPayload["action"]) => void;
  onDurationChange: (value: string) => void;
  onReasonChange: (value: string) => void;
  onApply: () => void;
}

export default function ReportedUserModerationPanel({
  reportedUserId,
  action,
  duration,
  reason,
  isApplying,
  onActionChange,
  onDurationChange,
  onReasonChange,
  onApply,
}: ReportedUserModerationPanelProps) {
  const requiresReason =
    action === "mute" ||
    action === "ban_temporary" ||
    action === "ban_permanent";

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <div>
        <h4 className="font-semibold text-[#102E4D]">User moderation</h4>
        <p className="mt-1 text-xs leading-5 text-slate-500">
          Uses the same restriction system as User Management. Applying a restriction does not change this report&apos;s status.
        </p>
      </div>

      {!reportedUserId ? (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
          The report does not contain a valid reported-user ID, so no restriction can be applied from this record.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          <div>
            <label
              htmlFor="reported-user-action"
              className="mb-1.5 block text-xs font-semibold text-slate-600"
            >
              Moderation action
            </label>
            <select
              id="reported-user-action"
              value={action}
              onChange={(event) =>
                onActionChange(
                  event.target.value as AdminUserRestrictionPayload["action"],
                )
              }
              disabled={isApplying}
              className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
            >
              <option value="mute">Mute user</option>
              <option value="unmute">Remove mute</option>
              <option value="ban_temporary">Temporary ban</option>
              <option value="ban_permanent">Permanent ban</option>
              <option value="unban">Remove ban</option>
            </select>
          </div>

          {(action === "mute" || action === "ban_temporary") && (
            <div>
              <label
                htmlFor="reported-user-duration"
                className="mb-1.5 block text-xs font-semibold text-slate-600"
              >
                {action === "mute" ? "Mute duration" : "Temporary ban duration"}
              </label>
              <select
                id="reported-user-duration"
                value={
                  duration === "indefinite" && action === "ban_temporary"
                    ? "86400"
                    : duration
                }
                onChange={(event) => onDurationChange(event.target.value)}
                disabled={isApplying}
                className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
              >
                {action === "mute" && (
                  <option value="indefinite">Indefinite</option>
                )}
                <option value="3600">1 hour</option>
                <option value="86400">24 hours</option>
                <option value="604800">7 days</option>
                <option value="2592000">30 days</option>
              </select>
            </div>
          )}

          {requiresReason && (
            <div>
              <label
                htmlFor="reported-user-reason"
                className="mb-1.5 block text-xs font-semibold text-slate-600"
              >
                Moderation reason <span className="text-red-600">*</span>
              </label>
              <textarea
                id="reported-user-reason"
                value={reason}
                onChange={(event) => onReasonChange(event.target.value)}
                maxLength={1000}
                rows={3}
                disabled={isApplying}
                placeholder="Explain why this restriction is being applied."
                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
              />
              <p className="mt-1 text-right text-[11px] text-slate-400">
                {reason.length}/1000 characters
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={onApply}
            disabled={isApplying || (requiresReason && !reason.trim())}
            className="inline-flex items-center justify-center rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isApplying ? "Applying..." : "Apply user action"}
          </button>
        </div>
      )}
    </section>
  );
}
