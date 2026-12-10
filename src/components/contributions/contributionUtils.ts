
import type {
  ExistingPoint,
  PointKind,
} from "@/lib/contributions";

import type { PhotoPreview } from "@/components/contributions/PhotoUploadGrid";

import type {
  Coordinates,
  PhotoItem,
  RoutePoint,
} from "@/components/contributions/contributionTypes";

interface NotificationShortcut {
  relatedEntityType?: unknown;
  relatedEntityId?: unknown;
  metadata?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function parsePositiveProposalId(value: unknown): number | null {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[1-9]\d*$/.test(value)
        ? Number(value)
        : NaN;

  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : null;
}

/**
 * Extracts only route-change proposal notifications.
 *
 * Uses relatedEntityId first and metadata proposal IDs as a fallback.
 */
export function parseRouteChangeProposalNotification(
  state: unknown
): number | null {
  if (!isRecord(state)) {
    return null;
  }

  const rawShortcut = state.notificationShortcut;

  if (!isRecord(rawShortcut)) {
    return null;
  }

  const shortcut = rawShortcut as NotificationShortcut;

  if (
    typeof shortcut.relatedEntityType !== "string" ||
    shortcut.relatedEntityType.trim().toLowerCase() !==
      "route_change_proposal"
  ) {
    return null;
  }

  const metadata = isRecord(shortcut.metadata)
    ? shortcut.metadata
    : null;

  return (
    parsePositiveProposalId(shortcut.relatedEntityId) ??
    parsePositiveProposalId(metadata?.proposal_id) ??
    parsePositiveProposalId(metadata?.proposalId)
  );
}

/**
 * Recognizes the one-time Route Management navigation instruction.
 */
export function hasContributionModalRequest(
  state: unknown
): boolean {
  return (
    isRecord(state) &&
    state.openContributionModal === true
  );
}

export function toPhotoPreviews(
  photos: readonly PhotoItem[]
): PhotoPreview[] {
  return photos.map((photo) => ({
    previewUrl: photo.previewUrl,
    fileName: photo.file.name,
  }));
}

export function safeColor(color: string | undefined): string {
  return color && /^#[0-9a-fA-F]{3,8}$/.test(color)
    ? color
    : "#12395A";
}

export function existingPointTypeLabel(
  point: ExistingPoint
): string {
  if (point.kind === "terminal") {
    return "Terminal";
  }

  return point.stopType === "train_station"
    ? "Station"
    : "Stop";
}

export function routePointTypeLabel(
  point: RoutePoint
): string {
  if (point.kind === "terminal") {
    return "Terminal";
  }

  return point.stopType === "train_station"
    ? "Station"
    : "Stop";
}

export function getPointStopNumber(
  points: readonly { kind: PointKind }[],
  index: number
): number | null {
  if (points[index]?.kind !== "stop") {
    return null;
  }

  return points
    .slice(0, index + 1)
    .filter((point) => point.kind === "stop")
    .length;
}

export function getCoordinates(
  points: readonly {
    latitude: number;
    longitude: number;
  }[]
): Coordinates[] {
  return points.map(({ latitude, longitude }) => [
    latitude,
    longitude,
  ]);
}

export function toRoutePoint(
  point: ExistingPoint
): RoutePoint {
  return {
    key: `${point.kind}:${point.id}`,
    kind: point.kind,
    existingId: point.id,
    name: point.name,
    description: "",
    stopType:
      point.stopType === "train_station"
        ? "train_station"
        : "road_stop",
    latitude: point.latitude,
    longitude: point.longitude,
    photos: [],
  };
}
