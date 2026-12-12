import { useEffect, useMemo, useState } from "react";
import { Ban, Check, Clock3, Image as ImageIcon, RefreshCw } from "lucide-react";

import {
  getAdminRouteChangeProposalPhotoQueue,
  moderateAdminMapImage,
  type AdminRouteChangeProposalPhotoQueueItem,
} from "@/lib/adminApi";
import { formatProposalDate } from "../helpers";

interface RouteChangeProposalPhotoReviewProps {
  userId: string | null;
  canModerate: boolean;
  /** When true, this is a photo-only review: no parent proposal decision is required. */
  photoOnly?: boolean;
  /** All original proposal IDs represented by the currently opened review group. */
  proposalIds: number[];
  /** Changes whenever parent Route Management data is refreshed. */
  refreshKey: unknown;
  /** Refresh the parent pending-contribution list after a photo-only decision. */
  onPhotoModerated?: () => void;
}

function locationLabel(item: AdminRouteChangeProposalPhotoQueueItem): string {
  if (!item.target.locationType || item.target.locationId === null) {
    return "Canonical location unavailable";
  }

  const kind = item.target.locationType === "terminal" ? "Terminal" : "Stop";
  return item.target.locationName?.trim() || `${kind} #${item.target.locationId}`;
}

function statusLabel(status: string): string {
  return status.replace(/_/g, " ");
}

export function RouteChangeProposalPhotoReview({
  userId,
  canModerate,
  photoOnly = false,
  proposalIds,
  refreshKey,
  onPhotoModerated,
}: RouteChangeProposalPhotoReviewProps) {
  const [items, setItems] = useState<AdminRouteChangeProposalPhotoQueueItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [mutatingImageId, setMutatingImageId] = useState<number | null>(null);

  const proposalIdKey = [...new Set(proposalIds)]
    .sort((left, right) => left - right)
    .join(",");
  const proposalIdSet = useMemo(
    () => new Set(proposalIdKey ? proposalIdKey.split(",").map(Number) : []),
    [proposalIdKey],
  );

  useEffect(() => {
    let isCurrent = true;

    if (!userId || !canModerate || proposalIdSet.size === 0) {
      setItems([]);
      setIsLoading(false);
      setIsRefreshing(false);
      setErrorMessage(null);
      return () => {
        isCurrent = false;
      };
    }

    setErrorMessage(null);
    if (items.length === 0) setIsLoading(true);
    else setIsRefreshing(true);

    void getAdminRouteChangeProposalPhotoQueue(userId)
      .then((queue) => {
        if (isCurrent) {
          setItems(
            queue.filter((item) => proposalIdSet.has(item.proposal.id)),
          );
        }
      })
      .catch((error: unknown) => {
        if (isCurrent) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unable to load pending route-change photographs.",
          );
        }
      })
      .finally(() => {
        if (isCurrent) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      });

    return () => {
      isCurrent = false;
    };
    // items are intentionally excluded: refreshes are driven by the group,
    // parent data, or a completed image decision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, canModerate, proposalIdSet, refreshVersion, refreshKey]);

  const groupedItems = useMemo(() => {
    const groups = new Map<number, AdminRouteChangeProposalPhotoQueueItem[]>();

    for (const item of items) {
      const current = groups.get(item.proposal.id) ?? [];
      current.push(item);
      groups.set(item.proposal.id, current);
    }

    return [...groups.entries()]
      .map(([proposalId, photos]) => ({
        proposalId,
        proposal: photos[0]!.proposal,
        photos: [...photos].sort((left, right) => {
          const orderDifference =
            left.target.proposedStopOrder - right.target.proposedStopOrder;
          return orderDifference || left.image.id - right.image.id;
        }),
      }))
      .sort((left, right) => {
        const dateDifference =
          Date.parse(right.proposal.createdAt) - Date.parse(left.proposal.createdAt);
        return dateDifference || right.proposalId - left.proposalId;
      });
  }, [items]);

  const handleModeration = async (
    item: AdminRouteChangeProposalPhotoQueueItem,
    action: "approve" | "reject",
  ) => {
    if (!userId || !canModerate || mutatingImageId !== null) return;
    if (action === "approve" && !item.canApprove) return;

    let moderationNote: string | undefined;
    if (action === "reject") {
      const enteredNote = window.prompt(
        "Enter the reason this photograph is being rejected (required, 500 characters maximum):",
        "",
      );
      if (enteredNote === null) return;

      moderationNote = enteredNote.trim();
      if (!moderationNote) {
        setErrorMessage("A rejection reason is required. The photograph was not rejected.");
        return;
      }
      if (moderationNote.length > 500) {
        setErrorMessage("Photo rejection reasons must be 500 characters or fewer.");
        return;
      }
    }

    setMutatingImageId(item.image.id);
    setErrorMessage(null);

    try {
      await moderateAdminMapImage(
        userId,
        item.image.id,
        action,
        moderationNote,
      );
      setItems((current) =>
        current.filter((candidate) => candidate.image.id !== item.image.id),
      );
      setRefreshVersion((version) => version + 1);
      onPhotoModerated?.();
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to moderate this photograph.",
      );
    } finally {
      setMutatingImageId(null);
    }
  };

  if (!canModerate || !userId || proposalIdSet.size === 0) return null;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-slate-900">
              {photoOnly ? "Photographs for review" : "Pending photographs in this review"}
            </h3>
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
              {items.length} pending {items.length === 1 ? "photo" : "photos"}
            </span>
          </div>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-500">
            {photoOnly
              ? "Approve or reject each submitted photograph directly. A rejection requires a reason."
              : "All photographs from the proposal submission(s) in this review are shown here. Each image is approved or rejected separately; a rejection requires a reason."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setRefreshVersion((version) => version + 1)}
          disabled={isLoading || isRefreshing || mutatingImageId !== null}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RefreshCw size={14} className={isRefreshing ? "animate-spin" : ""} />
          Refresh photos
        </button>
      </div>

      {errorMessage && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {errorMessage}
        </p>
      )}

      {isLoading ? (
        <p role="status" className="mt-5 rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
          Loading photographs for these submissions...
        </p>
      ) : groupedItems.length > 0 ? (
        <div className="mt-5 space-y-5">
          {groupedItems.map((group) => (
            <section
              key={group.proposalId}
              className={photoOnly ? "space-y-4" : "rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4"}
            >
              {!photoOnly && (
                <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Proposal #{group.proposalId}
                    </h4>
                    <p className="mt-1 text-xs text-slate-600">
                      Submitted by {group.proposal.contributorDisplayName} · {formatProposalDate(group.proposal.createdAt)}
                    </p>
                  </div>
                  <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                    {group.photos.length} {group.photos.length === 1 ? "photo" : "photos"}
                  </span>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {group.photos.map((item) => {
                  const isMutating = mutatingImageId === item.image.id;
                  const routeEligible =
                    item.route.isApproved &&
                    item.route.moderationStatus === "approved" &&
                    item.route.isActive &&
                    !item.route.isBanned &&
                    !item.route.isDeleted;

                  return (
                    <article
                      key={item.image.id}
                      className="overflow-hidden rounded-xl border border-slate-200 bg-white"
                    >
                      <div className="aspect-[4/3] bg-slate-100">
                        {item.image.imageUrl ? (
                          <img
                            src={item.image.imageUrl}
                            alt={item.image.caption?.trim() || `Submitted map photograph ${item.image.id}`}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-slate-500">
                            <ImageIcon size={24} />
                            Secure preview unavailable
                          </div>
                        )}
                      </div>

                      <div className="space-y-3 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-500">
                            Image #{item.image.id}
                          </span>
                          <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                            Pending photo review
                          </span>
                        </div>

                        {photoOnly ? (
                          <p className="text-xs font-semibold text-slate-600">
                            Point #{item.target.proposedStopOrder} · {locationLabel(item)}
                          </p>
                        ) : (
                          <div className="rounded-lg bg-slate-50 px-3 py-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              Proposed route location · point #{item.target.proposedStopOrder}
                            </p>
                            <p className="mt-1 text-sm font-semibold text-slate-800">
                              {locationLabel(item)}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                              <span>Proposal: {statusLabel(item.proposal.status)}</span>
                              <span>Route: {routeEligible ? "Approved and active" : "Not eligible"}</span>
                            </div>
                          </div>
                        )}

                        {item.image.caption?.trim() ? (
                          <p className="whitespace-pre-wrap break-words text-sm text-slate-700">
                            {item.image.caption}
                          </p>
                        ) : (
                          <p className="text-xs italic text-slate-400">No caption provided</p>
                        )}

                        <p className="text-[11px] text-slate-400">
                          Photograph submitted {formatProposalDate(item.image.createdAt)}
                        </p>

                        {!photoOnly && item.approvalBlockReason && (
                          <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                            <Clock3 size={14} className="mt-0.5 shrink-0" />
                            {item.approvalBlockReason}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            disabled={!item.canApprove || isMutating || mutatingImageId !== null}
                            onClick={() => void handleModeration(item, "approve")}
                            title={photoOnly ? "Approve this photograph" : item.approvalBlockReason ?? "Approve this photograph individually"}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            <Check size={13} /> Approve photo
                          </button>
                          <button
                            type="button"
                            disabled={isMutating || mutatingImageId !== null}
                            onClick={() => void handleModeration(item, "reject")}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Ban size={13} /> Reject photo
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">
          <ImageIcon size={24} className="mx-auto text-slate-400" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            No pending photographs for these submissions
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Each photograph may already have been approved or rejected, or no photographs were attached.
          </p>
        </div>
      )}
    </section>
  );
}
