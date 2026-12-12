import type { Dispatch, SetStateAction } from "react";
import {
  archiveRouteManagementRecord,
  reinstateArchivedRoute,
  reconcileRestoredRouteArchive,
  reinstateStandaloneLocation,
  moderateAdminMapImage,
  moderateRouteChangeProposal,
  moderateRouteChangeProposalGroup,
  moderateRouteManagementRecord,
  type AdminMapImage,
  type AdminRouteChangeProposalRecord,
  type AdminRouteManagementData,
  type RouteManagementEntityType,
} from "@/lib/adminApi";
import type { ManagementRow } from "../types";

type UserRole = "admin" | "moderator" | null;
type ProposalDecisionStatus = "approved" | "rejected" | "conflicted" | null;

interface UseRouteManagementActionsOptions {
  userId: string | null;
  role: UserRole;
  isAdmin: boolean;
  data: AdminRouteManagementData;
  isMutating: boolean;
  setIsMutating: Dispatch<SetStateAction<boolean>>;
  setErrorMessage: Dispatch<SetStateAction<string | null>>;
  setReviewImagesError: Dispatch<SetStateAction<string | null>>;
  setSelectedRow: Dispatch<SetStateAction<ManagementRow | null>>;
  setSelectedProposal: Dispatch<
    SetStateAction<AdminRouteChangeProposalRecord | null>
  >;
  setProposalDecisionStatus: Dispatch<SetStateAction<ProposalDecisionStatus>>;
  setImageRefreshVersion: Dispatch<SetStateAction<number>>;
  refreshData: () => void;
}

export function useRouteManagementActions({
  userId,
  role,
  isAdmin,
  data,
  isMutating,
  setIsMutating,
  setErrorMessage,
  setReviewImagesError,
  setSelectedRow,
  setSelectedProposal,
  setProposalDecisionStatus,
  setImageRefreshVersion,
  refreshData,
}: UseRouteManagementActionsOptions) {
  const handleMapImageModeration = async (
    image: AdminMapImage,
    action: "approve" | "reject",
  ) => {
    if (!userId || !isAdmin || isMutating) return;

    let moderationNote: string | undefined;
    if (action === "reject") {
      const enteredNote = window.prompt(
        "Enter the reason this photograph was not approved (required, 500 characters maximum):",
        "",
      );
      if (enteredNote === null) return;

      moderationNote = enteredNote.trim();
      if (!moderationNote) {
        setReviewImagesError("A reason is required when rejecting a photograph.");
        return;
      }
      if (moderationNote.length > 500) {
        setReviewImagesError("Photo rejection reasons must be 500 characters or fewer.");
        return;
      }
    }

    setIsMutating(true);
    setReviewImagesError(null);
    try {
      await moderateAdminMapImage(userId, image.id, action, moderationNote);
      setImageRefreshVersion((version) => version + 1);
    } catch (error: unknown) {
      setReviewImagesError(
        error instanceof Error
          ? error.message
          : "Unable to moderate this photograph.",
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleModeration = async (
    row: ManagementRow,
    action: "approve" | "reject",
  ) => {
    if (
      !userId ||
      row.entityType === "transport_type" ||
      row.moderationStatus !== "pending"
    ) {
      return;
    }

    const moderationNote = action === "reject"
      ? window.prompt("Optional rejection note (500 characters maximum):", "") ?? null
      : undefined;

    if (moderationNote === null) return;
    if (moderationNote !== undefined && moderationNote.length > 500) {
      setErrorMessage("Rejection notes must be 500 characters or fewer.");
      return;
    }

    setIsMutating(true);
    setErrorMessage(null);
    try {
      await moderateRouteManagementRecord(
        userId,
        row.entityType as RouteManagementEntityType,
        row.id,
        action,
        moderationNote,
      );
      setSelectedRow(null);
      refreshData();
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to update moderation status.",
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleRouteChangeProposalModeration = async (
    proposal: AdminRouteChangeProposalRecord,
    action: "approve" | "reject",
  ) => {
    if (!userId || !role || isMutating || proposal.status !== "pending") return;

    const proposalGroup =
      proposal.proposal_group && proposal.proposal_group.member_count > 1
        ? proposal.proposal_group
        : null;
    const applicationProposal = proposalGroup
      ? data.routeChangeProposals.find(
          (member) => member.id === proposalGroup.application_proposal_id,
        ) ?? proposal
      : proposal;

    if (
      action === "approve" &&
      applicationProposal.route_change_proposal_points.length < 2
    ) {
      window.alert("This proposal does not contain enough route points to approve.");
      return;
    }
    if (
      action === "approve" &&
      !data.routes.some((route) => route.id === applicationProposal.route_id)
    ) {
      window.alert("The target route could not be loaded. The proposal cannot be approved from this page.");
      return;
    }

    if (action === "approve") {
      const confirmation = proposalGroup
        ? [
            `Approve grouped route-change proposal #${proposalGroup.id}?`,
            "",
            `This group contains ${proposalGroup.member_count} structurally matching contributor submissions:`,
            ...proposalGroup.members.map(
              (member) =>
                `• Proposal #${member.proposal_id} — ${member.contributor_display_name}`,
            ),
            "",
            `The shared route change from application candidate #${proposalGroup.application_proposal_id} will be applied once to existing route #${proposalGroup.route_id}.`,
            "All member proposals will receive the same moderation decision. Their original records, remarks, timestamps, and photographs remain separate.",
          ].join("\n")
        : `Approve this route change proposal?\n\nThe existing route (ID ${proposal.route_id}) will be updated. Its route identity will remain the same.`;

      if (!window.confirm(confirmation)) return;
    }

    const moderationNote = action === "reject"
      ? window.prompt(
          proposalGroup
            ? `Optional rejection note for all ${proposalGroup.member_count} grouped submissions (500 characters maximum):`
            : "Optional rejection note (500 characters maximum):",
          "",
        ) ?? null
      : undefined;
    if (moderationNote === null) return;
    if (moderationNote !== undefined && moderationNote.length > 500) {
      window.alert("Rejection notes must be 500 characters or fewer.");
      return;
    }

    setIsMutating(true);
    setErrorMessage(null);
    try {
      const result = proposalGroup
        ? await moderateRouteChangeProposalGroup(
            userId,
            proposalGroup.id,
            action,
            moderationNote,
          )
        : await moderateRouteChangeProposal(
            userId,
            proposal.id,
            action,
            moderationNote,
          );

      if (result.status === "conflicted") {
        window.alert(
          proposalGroup
            ? `Grouped route change #${proposalGroup.id} could not be applied because the route or one of its underlying records changed after the submissions were made.\n\nNo route changes were applied. The group has been marked as conflicted.`
            : "This proposal could not be applied because the route or one of its underlying records changed after the proposal was submitted.\n\nNo route changes were applied. The proposal has been marked as conflicted.",
        );
      } else if (result.status === "approved") {
        window.alert(
          proposalGroup
            ? `The grouped route change was approved and applied once. All ${proposalGroup.member_count} contributor submissions share this decision. Their photographs remain separately pending individual review.`
            : "The route change proposal was approved and applied successfully.",
        );
      } else if (result.status === "rejected") {
        window.alert(
          proposalGroup
            ? `The grouped route change was rejected. All ${proposalGroup.member_count} contributor submissions share this decision. Their photographs remain separately reviewable.`
            : "The route change proposal was rejected.",
        );
      }

      // Keep the review dialog open. The decision state belongs to the page,
      // while the photograph queue continues to review the retained proposal IDs.
      // Updating the selected record also prevents a second decision on this proposal.
      setSelectedProposal((current) => {
        if (!current) return current;
        return {
          ...current,
          status: result.status,
        };
      });
      setProposalDecisionStatus(result.status);
      refreshData();
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : proposalGroup
            ? "Unable to moderate the grouped route-change proposal."
            : "Unable to moderate the route change proposal.",
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleMapInformationAction = async (
    row: ManagementRow,
    action: "mute" | "unmute" | "ban" | "unban",
  ) => {
    if (!userId || !role || row.entityType === "transport_type" || row.isDeleted) return;
    if (action === "ban" && !window.confirm(`Ban "${row.name}" from public map information?`)) return;

    setIsMutating(true);
    setErrorMessage(null);
    try {
      await moderateRouteManagementRecord(userId, row.entityType, row.id, action);
      refreshData();
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to update map information status.",
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleReinstateRoute = async (row: ManagementRow) => {
    const recovery = row.archiveRecovery;
    if (
      !userId ||
      !isAdmin ||
      isMutating ||
      row.entityType !== "route" ||
      !row.isDeleted ||
      !recovery?.canReinstate
    ) {
      return;
    }

    const reviewCount =
      recovery.changedLocationCount + recovery.missingLocationCount;
    const confirmation = [
      `Re-instate "${row.name}"?`,
      "",
      "The route will return to its exact pre-archive active and ban state.",
      "Only locations that still match this archive operation will be restored.",
      ...(reviewCount > 0
        ? [
            "",
            `${recovery.changedLocationCount} changed and ${recovery.missingLocationCount} missing location(s) will be left untouched for manual review.`,
          ]
        : []),
    ].join("\n");

    if (!window.confirm(confirmation)) return;

    setIsMutating(true);
    setErrorMessage(null);
    try {
      const result = await reinstateArchivedRoute(userId, row.id);
      setSelectedRow(null);
      refreshData();

      if (
        result.skippedChangedLocationCount > 0 ||
        result.missingLocationCount > 0
      ) {
        window.alert(
          `Route reinstated.\n\n` +
            `${result.restoredLocationCount} location(s) restored.\n` +
            `${result.skippedChangedLocationCount} changed location(s) left untouched.\n` +
            `${result.missingLocationCount} missing location(s) could not be restored.\n\n` +
            "Review the skipped locations manually in Route Management.",
        );
      }
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to reinstate the archived route.",
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleReconcileRouteArchive = async (row: ManagementRow) => {
    const recovery = row.archiveRecovery;
    if (
      !userId ||
      !isAdmin ||
      isMutating ||
      row.entityType !== "route" ||
      row.isDeleted ||
      !recovery?.canReconcile
    ) {
      return;
    }

    if (!window.confirm(
      `Finalize recovery history for "${row.name}"?\n\n` +
        "The route and every location in this archive operation already match their exact original full-row snapshots. " +
        "This action will only close the recovery tracking operation. It will not change the route, stops, or terminals.\n\n" +
        "You can also archive the route again directly; the next archive will capture a fresh recovery baseline.",
    )) {
      return;
    }

    setIsMutating(true);
    setErrorMessage(null);
    try {
      const result = await reconcileRestoredRouteArchive(userId, row.id);
      setSelectedRow(null);
      refreshData();
      window.alert(
        `Recovery history finalized.\n\n` +
          `${result.locationSnapshotCount} location snapshot(s) reconciled.\n` +
          "No route, stop, or terminal data was changed.",
      );
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to finalize route archive recovery.",
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleReinstateStandaloneLocation = async (row: ManagementRow) => {
    const recovery = row.standaloneArchiveRecovery;

    if (
      !userId ||
      !isAdmin ||
      isMutating ||
      (row.entityType !== "stop" && row.entityType !== "terminal") ||
      !recovery
    ) {
      return;
    }

    const canRestore = row.isDeleted && recovery.canRestore;
    const canReconcile = !row.isDeleted && recovery.canReconcile;

    if (!canRestore && !canReconcile) return;

    const linkedRouteDetails = recovery.linkedRoutes.length
      ? recovery.linkedRoutes
          .map((route) => `• ${route.name} (ID ${route.id})`)
          .join("\n")
      : "No currently linked routes were found.";

    const confirmation = canRestore
      ? [
          `Re-instate ${row.entityType} "${row.name}"?`,
          "",
          "The location will return to its exact pre-archive lifecycle state.",
          "Its visibility may be restored across every route that currently references it.",
          "",
          `Linked routes (${recovery.linkedRouteCount}):`,
          linkedRouteDetails,
          "",
          "Only lifecycle fields will be restored. Other record data will be preserved.",
        ].join("\n")
      : [
          `Finalize recovery history for ${row.entityType} "${row.name}"?`,
          "",
          "This location already matches its exact original full-row snapshot.",
          "Only the recovery tracking metadata will be finalized.",
          "The stop or terminal itself will not be modified.",
        ].join("\n");

    if (!window.confirm(confirmation)) return;

    setIsMutating(true);
    setErrorMessage(null);
    try {
      const result = await reinstateStandaloneLocation(
        userId,
        row.entityType,
        row.id,
      );
      setSelectedRow(null);
      refreshData();

      if (result.status === "reconciled") {
        window.alert(
          "Recovery history finalized.\n\n" +
            "The location already matched its original record. " +
            "No stop or terminal data was changed.",
        );
      }
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to reinstate the archived location.",
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleArchive = async (row: ManagementRow) => {
    if (
      !userId ||
      !isAdmin ||
      isMutating ||
      row.entityType === "transport_type" ||
      row.isDeleted
    ) {
      return;
    }

    const confirmation =
      row.entityType === "route"
        ? `Archive "${row.name}"? This hides it without deleting its record.`
        : [
            `Archive ${row.entityType} "${row.name}"?`,
            "",
            "This hides the location globally wherever it is linked. Its record will be retained.",
            "",
            `Currently linked routes (${row.linkedRoutes.length}):`,
            row.linkedRoutes.length
              ? row.linkedRoutes
                  .map((route) => `• ${route.name} (ID ${route.id})`)
                  .join("\n")
              : "No linked routes were found in the current Route Management data.",
            "",
          ].join("\n");

    if (!window.confirm(confirmation)) return;

    setIsMutating(true);
    setErrorMessage(null);
    try {
      await archiveRouteManagementRecord(userId, row.entityType, row.id);
      setSelectedRow(null);
      refreshData();
    } catch (error: unknown) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to archive the record.",
      );
    } finally {
      setIsMutating(false);
    }
  };

  return {
    handleMapImageModeration,
    handleModeration,
    handleRouteChangeProposalModeration,
    handleMapInformationAction,
    handleArchive,
    handleReinstateRoute,
    handleReconcileRouteArchive,
    handleReinstateStandaloneLocation,
  };
}
