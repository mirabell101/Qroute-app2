import type {
  AdminMapImage,
  AdminMapImageModerationStatus,
  AdminRouteChangePhotoGroupStatus,
  AdminRouteChangePhotoParentStatus,
  AdminRouteChangeProposalPhotoQueueItem,
} from "../types";
import {
  isNullableImagePreviewUrl,
  isNullableString,
  isPositiveInteger,
  isValidDateString,
  isRecord,
} from "./common";

function isAdminMapImageModerationStatus(
  value: unknown,
): value is AdminMapImageModerationStatus {
  return value === "pending" || value === "approved" || value === "rejected";
}

function isAdminRouteChangePhotoParentStatus(
  value: unknown,
): value is AdminRouteChangePhotoParentStatus {
  return (
    value === "pending" ||
    value === "approved" ||
    value === "rejected" ||
    value === "conflicted" ||
    value === "withdrawn" ||
    value === "unknown"
  );
}

function isAdminRouteChangePhotoGroupStatus(
  value: unknown,
): value is AdminRouteChangePhotoGroupStatus {
  return (
    value === "pending" ||
    value === "approved" ||
    value === "rejected" ||
    value === "conflicted" ||
    value === "withdrawn" ||
    value === "unknown"
  );
}

export function isAdminMapImage(value: unknown): value is AdminMapImage {
  if (
    !isRecord(value) ||
    !isPositiveInteger(value.id) ||
    !(value.terminalId === null || isPositiveInteger(value.terminalId)) ||
    !(value.stopId === null || isPositiveInteger(value.stopId)) ||
    !isNullableString(value.caption) ||
    !isNullableString(value.createdBy) ||
    !isValidDateString(value.createdAt) ||
    typeof value.isApproved !== "boolean" ||
    !isAdminMapImageModerationStatus(value.moderationStatus) ||
    !isNullableString(value.moderationNote) ||
    !isNullableString(value.moderatedBy) ||
    !(value.moderatedAt === null || isValidDateString(value.moderatedAt)) ||
    typeof value.isBanned !== "boolean" ||
    typeof value.isDeleted !== "boolean" ||
    !(value.proposalId === null || isPositiveInteger(value.proposalId)) ||
    !(value.proposalStopOrder === null || isPositiveInteger(value.proposalStopOrder)) ||
    !isNullableImagePreviewUrl(value.imageUrl)
  ) {
    return false;
  }

  const hasTerminal = value.terminalId !== null;
  const hasStop = value.stopId !== null;
  if (hasTerminal === hasStop) return false;

  const hasProposalId = value.proposalId !== null;
  const hasProposalStopOrder = value.proposalStopOrder !== null;
  if (hasProposalId !== hasProposalStopOrder) return false;

  return true;
}

export function isAdminRouteChangeProposalPhotoQueueItem(
  value: unknown,
): value is AdminRouteChangeProposalPhotoQueueItem {
  if (
    !isRecord(value) ||
    !isAdminMapImage(value.image) ||
    value.image.proposalId === null ||
    value.image.proposalStopOrder === null ||
    !isRecord(value.proposal) ||
    !isPositiveInteger(value.proposal.id) ||
    value.proposal.id !== value.image.proposalId ||
    !isPositiveInteger(value.proposal.routeId) ||
    !(value.proposal.contributorId === null || typeof value.proposal.contributorId === "string") ||
    typeof value.proposal.contributorDisplayName !== "string" ||
    !isNullableString(value.proposal.contributorRemarks) ||
    typeof value.proposal.proposalType !== "string" ||
    !isNullableString(value.proposal.proposedName) ||
    !isAdminRouteChangePhotoParentStatus(value.proposal.status) ||
    !isNullableString(value.proposal.moderationNote) ||
    !isValidDateString(value.proposal.createdAt) ||
    !(value.proposal.appliedAt === null || isValidDateString(value.proposal.appliedAt)) ||
    !isRecord(value.route) ||
    !isPositiveInteger(value.route.id) ||
    value.route.id !== value.proposal.routeId ||
    typeof value.route.name !== "string" ||
    typeof value.route.isActive !== "boolean" ||
    typeof value.route.isApproved !== "boolean" ||
    typeof value.route.isBanned !== "boolean" ||
    typeof value.route.isDeleted !== "boolean" ||
    !isNullableString(value.route.moderationStatus) ||
    !(
      value.group === null ||
      (
        isRecord(value.group) &&
        isPositiveInteger(value.group.id) &&
        isAdminRouteChangePhotoGroupStatus(value.group.status) &&
        (value.group.applicationProposalId === null || isPositiveInteger(value.group.applicationProposalId)) &&
        (value.group.latestProposalId === null || isPositiveInteger(value.group.latestProposalId)) &&
        typeof value.group.memberCount === "number" &&
        Number.isSafeInteger(value.group.memberCount) &&
        value.group.memberCount >= 0 &&
        isAdminRouteChangePhotoParentStatus(value.group.memberStatus)
      )
    ) ||
    !isRecord(value.target) ||
    !(value.target.locationType === null || value.target.locationType === "stop" || value.target.locationType === "terminal") ||
    !(value.target.locationId === null || isPositiveInteger(value.target.locationId)) ||
    !isNullableString(value.target.locationName) ||
    !isPositiveInteger(value.target.proposedStopOrder) ||
    typeof value.canApprove !== "boolean" ||
    !isNullableString(value.approvalBlockReason) ||
    value.canApprove !== (value.approvalBlockReason === null)
  ) {
    return false;
  }

  const hasTargetType = value.target.locationType !== null;
  const hasTargetId = value.target.locationId !== null;
  if (hasTargetType !== hasTargetId) return false;

  return true;
}
