import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "map-images";
const SIGNED_URL_LIFETIME = 10 * 60;
const SIGNED_URL_BATCH_SIZE = 100;
const IMAGE_QUEUE_PAGE_SIZE = 250;

export type AdminMapImageStatus = "pending" | "approved" | "rejected";

export type AdminMapImageLocationType = "terminal" | "stop";

export interface AdminMapImage {
  id: number;
  terminalId: number | null;
  stopId: number | null;
  caption: string | null;
  createdBy: string | null;
  createdAt: string;
  isApproved: boolean;
  moderationStatus: AdminMapImageStatus;
  moderationNote: string | null;
  moderatedBy: string | null;
  moderatedAt: string | null;
  isBanned: boolean;
  isDeleted: boolean;
  proposalId: number | null;
  proposalStopOrder: number | null;
  /** Short-lived signed URL from the private map-images bucket. */
  imageUrl: string | null;
}

export type AdminPhotoProposalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "conflicted"
  | "withdrawn"
  | "unknown";

export type AdminPhotoGroupStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "conflicted"
  | "withdrawn"
  | "unknown";

export interface AdminRouteChangeProposalPhotoQueueItem {
  image: AdminMapImage;
  proposal: {
    id: number;
    routeId: number;
    contributorId: string | null;
    contributorDisplayName: string;
    contributorRemarks: string | null;
    proposalType: string;
    proposedName: string | null;
    status: AdminPhotoProposalStatus;
    moderationNote: string | null;
    createdAt: string;
    appliedAt: string | null;
  };
  route: {
    id: number;
    name: string;
    isActive: boolean;
    isApproved: boolean;
    isBanned: boolean;
    isDeleted: boolean;
    moderationStatus: string | null;
  };
  group: {
    id: number;
    status: AdminPhotoGroupStatus;
    applicationProposalId: number | null;
    latestProposalId: number | null;
    memberCount: number;
    memberStatus: AdminPhotoProposalStatus;
  } | null;
  target: {
    locationType: AdminMapImageLocationType | null;
    locationId: number | null;
    locationName: string | null;
    proposedStopOrder: number;
  };
  canApprove: boolean;
  approvalBlockReason: string | null;
}

interface AdminMapImageDbRow {
  id: number;
  terminal_id: number | null;
  stop_id: number | null;
  storage_path: string;
  caption: string | null;
  created_by: string | null;
  created_at: string;
  is_approved: boolean;
  moderation_status: AdminMapImageStatus;
  moderation_note: string | null;
  moderated_by: string | null;
  moderated_at: string | null;
  is_banned: boolean;
  is_deleted: boolean;
  route_change_proposal_id: number | null;
  route_change_proposal_stop_order: number | null;
}

interface ProposalDbRow {
  id: number;
  route_id: number;
  contributor_id: string | null;
  contributor_display_name: string;
  contributor_remarks: string | null;
  proposal_type: string;
  proposed_name: string | null;
  status: string;
  moderation_note: string | null;
  created_at: string;
  applied_at: string | null;
}

interface RouteDbRow {
  id: number;
  name: string;
  is_active: boolean | null;
  is_approved: boolean | null;
  is_banned: boolean | null;
  is_deleted: boolean | null;
  moderation_status: string | null;
}

interface GroupMemberDbRow {
  group_id: number;
  proposal_id: number;
}

interface GroupDbRow {
  id: number;
  route_id: number;
  group_type: "structural" | "photo_only" | string;
  status: string;
  application_proposal_id: number | null;
  latest_proposal_id: number | null;
}

interface GroupPointDbRow {
  group_id: number;
  proposal_id: number;
  proposal_stop_order: number;
  canonical_terminal_id: number | null;
  canonical_stop_id: number | null;
}

interface LocationDbRow {
  id: number;
  name: string;
  is_active: boolean | null;
  is_approved: boolean | null;
  is_banned: boolean | null;
  is_deleted: boolean | null;
  deleted_at: string | null;
  moderation_status: string | null;
}

const IMAGE_SELECT = [
  "id",
  "terminal_id",
  "stop_id",
  "storage_path",
  "caption",
  "created_by",
  "created_at",
  "is_approved",
  "moderation_status",
  "moderation_note",
  "moderated_by",
  "moderated_at",
  "is_banned",
  "is_deleted",
  "route_change_proposal_id",
  "route_change_proposal_stop_order",
].join(",");

function isPositiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

function toSafeInteger(value: unknown): number | null {
  const numberValue = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(numberValue) && numberValue > 0
    ? numberValue
    : null;
}

function toNullableSafeInteger(value: unknown): number | null {
  return value === null || value === undefined ? null : toSafeInteger(value);
}

function toNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function toBoolean(value: unknown): boolean {
  return value === true;
}

function normalizeProposalStatus(value: unknown): AdminPhotoProposalStatus {
  return value === "pending" ||
    value === "approved" ||
    value === "rejected" ||
    value === "conflicted" ||
    value === "withdrawn"
    ? value
    : "unknown";
}

function normalizeGroupStatus(value: unknown): AdminPhotoGroupStatus {
  return value === "pending" ||
    value === "approved" ||
    value === "rejected" ||
    value === "conflicted" ||
    value === "withdrawn"
    ? value
    : "unknown";
}

function assertQuerySucceeded(
  error: { message: string } | null,
  fallback: string,
): void {
  if (error) {
    throw new Error(error.message || fallback);
  }
}

/**
 * Narrow query interface for the grouping tables and route/location metadata.
 * The project may not yet have generated Supabase types for the newer grouping
 * tables, so their use is isolated behind this local, read-only adapter.
 */
interface LookupQueryResult {
  data: unknown[] | null;
  error: { message: string } | null;
}

interface LookupQuery extends PromiseLike<LookupQueryResult> {
  select(columns: string): LookupQuery;
  in(column: string, values: number[]): LookupQuery;
}

interface LookupClient {
  from(table: string): LookupQuery;
}

async function readLookupRows<T>(
  query: LookupQuery,
  fallback: string,
): Promise<T[]> {
  const result = await query;
  assertQuerySucceeded(result.error, fallback);
  return (result.data ?? []) as T[];
}

/**
 * Generates short-lived signed URLs for private image objects.
 * The caller must provide an authenticated administrator's Supabase client.
 */
async function attachSignedUrls(
  client: SupabaseClient,
  rows: AdminMapImageDbRow[],
): Promise<AdminMapImage[]> {
  if (rows.length === 0) return [];

  const paths = rows.map((row) => row.storage_path);
  const signedUrlByPath = new Map<string, string>();

  // Keep each Storage signing request to a manageable batch size so a large
  // persistent queue does not fail because of one oversized URL request.
  for (let offset = 0; offset < paths.length; offset += SIGNED_URL_BATCH_SIZE) {
    const batchPaths = paths.slice(offset, offset + SIGNED_URL_BATCH_SIZE);
    const { data: signedData, error: signedError } = await client.storage
      .from(BUCKET)
      .createSignedUrls(batchPaths, SIGNED_URL_LIFETIME);

    if (signedError) {
      throw new Error(
        `Unable to retrieve map image previews: ${signedError.message}`,
      );
    }

    for (const item of signedData ?? []) {
      if (
        typeof item.path === "string" &&
        typeof item.signedUrl === "string"
      ) {
        signedUrlByPath.set(item.path, item.signedUrl);
      }
    }
  }

  return rows.map((row) => ({
    id: row.id,
    terminalId: row.terminal_id,
    stopId: row.stop_id,
    caption: row.caption,
    createdBy: row.created_by,
    createdAt: row.created_at,
    isApproved: row.is_approved,
    moderationStatus: row.moderation_status,
    moderationNote: row.moderation_note,
    moderatedBy: row.moderated_by,
    moderatedAt: row.moderated_at,
    isBanned: row.is_banned,
    isDeleted: row.is_deleted,
    proposalId: row.route_change_proposal_id,
    proposalStopOrder: row.route_change_proposal_stop_order,
    imageUrl: signedUrlByPath.get(row.storage_path) ?? null,
  }));
}

/**
 * Retrieves photographs directly attached to an existing terminal or stop.
 * Proposal-associated photographs are deliberately excluded.
 */
export async function getAdminMapImagesForLocation(
  client: SupabaseClient,
  locationType: AdminMapImageLocationType,
  locationId: number,
): Promise<AdminMapImage[]> {
  if (!isPositiveInteger(locationId)) {
    throw new Error("A valid location ID is required.");
  }
  if (locationType !== "terminal" && locationType !== "stop") {
    throw new Error("A valid location type is required.");
  }

  const column = locationType === "terminal" ? "terminal_id" : "stop_id";
  const { data, error } = await client
    .from("map_images")
    .select(IMAGE_SELECT)
    .eq(column, locationId)
    .is("route_change_proposal_id", null)
    .eq("is_deleted", false)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as AdminMapImageDbRow[];
  return attachSignedUrls(client, rows);
}

/**
 * Retrieves every non-deleted photograph belonging to one route-change
 * proposal. Proposal point order is preserved for the proposal review dialog.
 */
export async function getAdminMapImagesForProposal(
  client: SupabaseClient,
  proposalId: number,
): Promise<AdminMapImage[]> {
  if (!isPositiveInteger(proposalId)) {
    throw new Error("A valid route-change proposal ID is required.");
  }

  const { data, error } = await client
    .from("map_images")
    .select(IMAGE_SELECT)
    .eq("route_change_proposal_id", proposalId)
    .eq("is_deleted", false)
    .order("route_change_proposal_stop_order", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as AdminMapImageDbRow[];
  return attachSignedUrls(client, rows);
}

/**
 * Persistent queue for individually pending route-change proposal photographs.
 *
 * This deliberately does not filter by parent proposal/group status: pending
 * photographs must remain discoverable after the parent decision. Grouped
 * photographs are resolved through the reviewer-readable canonical point
 * mapping tables. The internal SECURITY DEFINER image-target helper is not
 * called here because Phase 2 intentionally revoked its direct EXECUTE grant.
 *
 * `canApprove` is a UI preflight only. moderate_map_image() remains the final
 * authority and rechecks the image, proposal/group, route, and location inside
 * its transaction.
 */
export async function getAdminRouteChangeProposalPhotoQueue(
  client: SupabaseClient,
): Promise<AdminRouteChangeProposalPhotoQueueItem[]> {
  const pendingRows: AdminMapImageDbRow[] = [];

  for (let offset = 0; ; offset += IMAGE_QUEUE_PAGE_SIZE) {
    const { data, error } = await client
      .from("map_images")
      .select(IMAGE_SELECT)
      .eq("moderation_status", "pending")
      .eq("is_approved", false)
      .eq("is_deleted", false)
      .eq("is_banned", false)
      .not("route_change_proposal_id", "is", null)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + IMAGE_QUEUE_PAGE_SIZE - 1);

    if (error) throw new Error(error.message);

    const batch = (data ?? []) as unknown as AdminMapImageDbRow[];
    pendingRows.push(...batch);
    if (batch.length < IMAGE_QUEUE_PAGE_SIZE) break;
  }

  if (pendingRows.length === 0) return [];

  const proposalIds = [
    ...new Set(
      pendingRows
        .map((row) => toSafeInteger(row.route_change_proposal_id))
        .filter((id): id is number => id !== null),
    ),
  ];

  if (proposalIds.length === 0) return [];

  const lookupClient = client as unknown as LookupClient;

  const proposalRows = await readLookupRows<ProposalDbRow>(
    lookupClient
      .from("route_change_proposals")
      .select(
        "id,route_id,contributor_id,contributor_display_name,contributor_remarks,proposal_type,proposed_name,status,moderation_note,created_at,applied_at",
      )
      .in("id", proposalIds),
    "Unable to load route-change proposal context for pending photographs.",
  );

  const proposalById = new Map<number, ProposalDbRow>();
  for (const proposal of proposalRows) {
    const id = toSafeInteger(proposal.id);
    const routeId = toSafeInteger(proposal.route_id);
    if (id === null || routeId === null) continue;
    proposalById.set(id, {
      ...proposal,
      id,
      route_id: routeId,
      contributor_id: toNullableString(proposal.contributor_id),
      contributor_display_name:
        typeof proposal.contributor_display_name === "string"
          ? proposal.contributor_display_name
          : "Unknown contributor",
      contributor_remarks: toNullableString(proposal.contributor_remarks),
      proposal_type:
        typeof proposal.proposal_type === "string"
          ? proposal.proposal_type
          : "unknown",
      proposed_name: toNullableString(proposal.proposed_name),
      status: typeof proposal.status === "string" ? proposal.status : "unknown",
      moderation_note: toNullableString(proposal.moderation_note),
      created_at:
        typeof proposal.created_at === "string" ? proposal.created_at : "",
      applied_at: toNullableString(proposal.applied_at),
    });
  }

  const validProposalIds = [...proposalById.keys()];
  if (validProposalIds.length === 0) return [];

  const routeIds = [
    ...new Set(
      [...proposalById.values()].map((proposal) => proposal.route_id),
    ),
  ];

  const routeRows = await readLookupRows<RouteDbRow>(
    lookupClient
      .from("routes")
      .select(
        "id,name,is_active,is_approved,is_banned,is_deleted,moderation_status",
      )
      .in("id", routeIds),
    "Unable to load route status for pending proposal photographs.",
  );

  const routeById = new Map<number, RouteDbRow>();
  for (const route of routeRows) {
    const id = toSafeInteger(route.id);
    if (id === null) continue;
    routeById.set(id, {
      ...route,
      id,
      name: typeof route.name === "string" ? route.name : `Route #${id}`,
      is_active: route.is_active === true,
      is_approved: route.is_approved === true,
      is_banned: route.is_banned === true,
      is_deleted: route.is_deleted === true,
      moderation_status: toNullableString(route.moderation_status),
    });
  }

  const membershipRows = await readLookupRows<GroupMemberDbRow>(
    lookupClient
      .from("route_change_proposal_group_members")
      .select("group_id,proposal_id")
      .in("proposal_id", validProposalIds),
    "Unable to load route-change proposal group membership for pending photographs.",
  );

  const groupIdByProposalId = new Map<number, number>();
  const memberCountByGroupId = new Map<number, number>();
  for (const member of membershipRows) {
    const proposalId = toSafeInteger(member.proposal_id);
    const groupId = toSafeInteger(member.group_id);
    if (proposalId === null || groupId === null) continue;
    groupIdByProposalId.set(proposalId, groupId);
    memberCountByGroupId.set(
      groupId,
      (memberCountByGroupId.get(groupId) ?? 0) + 1,
    );
  }

  const groupIds = [...new Set(groupIdByProposalId.values())];
  const groupById = new Map<number, GroupDbRow>();
  const groupPointByProposalAndOrder = new Map<string, GroupPointDbRow>();

  // The first membership query only discovers groups touched by pending
  // photographs. Fetch every member of those groups so memberCount is exact,
  // including contributors who did not submit a photograph.
  if (groupIds.length > 0) {
    const allGroupMembershipRows = await readLookupRows<GroupMemberDbRow>(
      lookupClient
        .from("route_change_proposal_group_members")
        .select("group_id,proposal_id")
        .in("group_id", groupIds),
      "Unable to load complete route-change proposal group membership.",
    );
    memberCountByGroupId.clear();
    for (const member of allGroupMembershipRows) {
      const groupId = toSafeInteger(member.group_id);
      if (groupId === null) continue;
      memberCountByGroupId.set(
        groupId,
        (memberCountByGroupId.get(groupId) ?? 0) + 1,
      );
    }

    const [groupRows, groupPointRows] = await Promise.all([
      readLookupRows<GroupDbRow>(
        lookupClient
          .from("route_change_proposal_groups")
          .select(
            "id,route_id,group_type,status,application_proposal_id,latest_proposal_id",
          )
          .in("id", groupIds),
        "Unable to load grouped proposal status for pending photographs.",
      ),
      readLookupRows<GroupPointDbRow>(
        lookupClient
          .from("route_change_proposal_group_points")
          .select(
            "group_id,proposal_id,proposal_stop_order,canonical_terminal_id,canonical_stop_id",
          )
          .in("proposal_id", validProposalIds),
        "Unable to load canonical grouped route locations for pending photographs.",
      ),
    ]);

    for (const group of groupRows) {
      const id = toSafeInteger(group.id);
      const routeId = toSafeInteger(group.route_id);
      if (id === null || routeId === null) continue;
      groupById.set(id, {
        ...group,
        id,
        route_id: routeId,
        group_type:
          group.group_type === "photo_only" ? "photo_only" : "structural",
        status: typeof group.status === "string" ? group.status : "unknown",
        application_proposal_id: toNullableSafeInteger(
          group.application_proposal_id,
        ),
        latest_proposal_id: toNullableSafeInteger(group.latest_proposal_id),
      });
    }

    for (const point of groupPointRows) {
      const proposalId = toSafeInteger(point.proposal_id);
      const pointOrder = toSafeInteger(point.proposal_stop_order);
      const groupId = toSafeInteger(point.group_id);
      if (proposalId === null || pointOrder === null || groupId === null) {
        continue;
      }
      groupPointByProposalAndOrder.set(`${proposalId}:${pointOrder}`, {
        ...point,
        group_id: groupId,
        proposal_id: proposalId,
        proposal_stop_order: pointOrder,
        canonical_terminal_id: toNullableSafeInteger(
          point.canonical_terminal_id,
        ),
        canonical_stop_id: toNullableSafeInteger(point.canonical_stop_id),
      });
    }
  }

  const targetByImageId = new Map<
    number,
    { locationType: AdminMapImageLocationType | null; locationId: number | null }
  >();
  const terminalIds = new Set<number>();
  const stopIds = new Set<number>();

  for (const image of pendingRows) {
    const proposalId = toSafeInteger(image.route_change_proposal_id);
    const pointOrder = toSafeInteger(
      image.route_change_proposal_stop_order,
    );
    if (proposalId === null || pointOrder === null) continue;

    const membershipGroupId = groupIdByProposalId.get(proposalId);
    const membershipGroup = membershipGroupId !== undefined
      ? groupById.get(membershipGroupId)
      : undefined;
    const isPhotoOnly = membershipGroup?.group_type === "photo_only";
    const groupId = !isPhotoOnly && membershipGroupId !== undefined &&
        (memberCountByGroupId.get(membershipGroupId) ?? 0) > 1
      ? membershipGroupId
      : null;
    const groupPoint = groupId !== null
      ? groupPointByProposalAndOrder.get(`${proposalId}:${pointOrder}`)
      : undefined;

    // Structural groups must use their canonical target. Photo-only groups
    // preserve the unchanged existing route sequence, so each image's own
    // exact stop/terminal association is already the canonical target.
    const locationType: AdminMapImageLocationType | null = groupId
      ? groupPoint?.canonical_terminal_id !== null &&
        groupPoint?.canonical_terminal_id !== undefined
        ? "terminal"
        : groupPoint?.canonical_stop_id !== null &&
            groupPoint?.canonical_stop_id !== undefined
          ? "stop"
          : null
      : image.terminal_id !== null
        ? "terminal"
        : image.stop_id !== null
          ? "stop"
          : null;

    const locationId = groupId
      ? groupPoint?.canonical_terminal_id ?? groupPoint?.canonical_stop_id ?? null
      : image.terminal_id ?? image.stop_id ?? null;

    targetByImageId.set(image.id, { locationType, locationId });
    if (locationType === "terminal" && locationId !== null) {
      terminalIds.add(locationId);
    } else if (locationType === "stop" && locationId !== null) {
      stopIds.add(locationId);
    }
  }

  const [terminalRows, stopRows] = await Promise.all([
    terminalIds.size > 0
      ? readLookupRows<LocationDbRow>(
          lookupClient
            .from("terminals")
            .select(
              "id,name,is_active,is_approved,is_banned,is_deleted,deleted_at,moderation_status",
            )
            .in("id", [...terminalIds]),
          "Unable to load canonical terminal status for pending photographs.",
        )
      : Promise.resolve([] as LocationDbRow[]),
    stopIds.size > 0
      ? readLookupRows<LocationDbRow>(
          lookupClient
            .from("stops")
            .select(
              "id,name,is_active,is_approved,is_banned,is_deleted,deleted_at,moderation_status",
            )
            .in("id", [...stopIds]),
          "Unable to load canonical stop status for pending photographs.",
        )
      : Promise.resolve([] as LocationDbRow[]),
  ]);

  const terminalById = new Map<number, LocationDbRow>();
  const stopById = new Map<number, LocationDbRow>();
  for (const row of terminalRows) {
    const id = toSafeInteger(row.id);
    if (id !== null) terminalById.set(id, row);
  }
  for (const row of stopRows) {
    const id = toSafeInteger(row.id);
    if (id !== null) stopById.set(id, row);
  }

  const signedImages = await attachSignedUrls(client, pendingRows);
  const signedImageById = new Map(signedImages.map((image) => [image.id, image]));

  const queue: AdminRouteChangeProposalPhotoQueueItem[] = [];

  for (const row of pendingRows) {
    const image = signedImageById.get(row.id);
    const proposalId = toSafeInteger(row.route_change_proposal_id);
    const pointOrder = toSafeInteger(row.route_change_proposal_stop_order);
    if (!image || proposalId === null || pointOrder === null) continue;

    const proposal = proposalById.get(proposalId);
    if (!proposal) continue;

    const membershipGroupId = groupIdByProposalId.get(proposalId);
    const membershipGroup = membershipGroupId !== undefined
      ? groupById.get(membershipGroupId)
      : undefined;
    const isPhotoOnly = membershipGroup?.group_type === "photo_only";
    const groupId = !isPhotoOnly && membershipGroupId !== undefined &&
        (memberCountByGroupId.get(membershipGroupId) ?? 0) > 1
      ? membershipGroupId
      : null;
    const groupRow = groupId === null ? undefined : groupById.get(groupId);
    const routeRow = routeById.get(proposal.route_id);
    const target = targetByImageId.get(image.id) ?? {
      locationType: null,
      locationId: null,
    };
    const targetRow =
      target.locationType === "terminal" && target.locationId !== null
        ? terminalById.get(target.locationId)
        : target.locationType === "stop" && target.locationId !== null
          ? stopById.get(target.locationId)
          : undefined;

    const normalizedProposalStatus = normalizeProposalStatus(proposal.status);
    const normalizedGroupStatus = groupRow
      ? normalizeGroupStatus(groupRow.status)
      : null;

    let approvalBlockReason: string | null = null;
    if (!isPhotoOnly && normalizedProposalStatus === "pending") {
      approvalBlockReason = groupId !== null
        ? "Waiting for the grouped route-change decision."
        : "Waiting for the route-change proposal decision.";
    } else if (!isPhotoOnly && normalizedProposalStatus !== "approved") {
      approvalBlockReason =
        "The parent route-change proposal was not approved.";
    } else if (!isPhotoOnly && groupId !== null && !groupRow) {
      approvalBlockReason =
        "The grouped proposal status could not be verified.";
    } else if (!isPhotoOnly && groupId !== null && normalizedGroupStatus !== "approved") {
      approvalBlockReason = normalizedGroupStatus === "pending"
        ? "Waiting for the grouped route-change decision."
        : "The grouped route-change proposal was not approved.";
    } else if (!routeRow) {
      approvalBlockReason = "The parent route could not be found.";
    } else if (
      routeRow.is_approved !== true ||
      routeRow.moderation_status !== "approved" ||
      routeRow.is_active !== true ||
      routeRow.is_banned === true ||
      routeRow.is_deleted === true
    ) {
      approvalBlockReason =
        "The parent route is not currently approved and active.";
    } else if (target.locationId === null || target.locationType === null) {
      approvalBlockReason =
        "The canonical proposed location could not be resolved.";
    } else if (!targetRow) {
      approvalBlockReason =
        "The canonical proposed location no longer exists.";
    } else if (
      targetRow.is_approved !== true ||
      targetRow.moderation_status !== "approved" ||
      targetRow.is_active !== true ||
      targetRow.is_banned === true ||
      targetRow.is_deleted === true ||
      targetRow.deleted_at !== null
    ) {
      approvalBlockReason =
        "The canonical location is not currently approved and active.";
    }

    const route: RouteDbRow = routeRow ?? {
      id: proposal.route_id,
      name: `Route #${proposal.route_id}`,
      is_active: false,
      is_approved: false,
      is_banned: false,
      is_deleted: false,
      moderation_status: null,
    };

    queue.push({
      image,
      proposal: {
        id: proposal.id,
        routeId: proposal.route_id,
        contributorId: proposal.contributor_id,
        contributorDisplayName: proposal.contributor_display_name,
        contributorRemarks: proposal.contributor_remarks,
        proposalType: proposal.proposal_type,
        proposedName: proposal.proposed_name,
        status: normalizedProposalStatus,
        moderationNote: proposal.moderation_note,
        createdAt: proposal.created_at,
        appliedAt: proposal.applied_at,
      },
      route: {
        id: route.id,
        name: route.name,
        isActive: toBoolean(route.is_active),
        isApproved: toBoolean(route.is_approved),
        isBanned: toBoolean(route.is_banned),
        isDeleted: toBoolean(route.is_deleted),
        moderationStatus: toNullableString(route.moderation_status),
      },
      group: groupId === null
        ? null
        : {
            id: groupId,
            status: groupRow
              ? normalizedGroupStatus ?? "unknown"
              : "unknown",
            applicationProposalId: groupRow
              ? toNullableSafeInteger(groupRow.application_proposal_id)
              : null,
            latestProposalId: groupRow
              ? toNullableSafeInteger(groupRow.latest_proposal_id)
              : null,
            memberCount: memberCountByGroupId.get(groupId) ?? 0,
            memberStatus: normalizedProposalStatus,
          },
      target: {
        locationType: target.locationType,
        locationId: target.locationId,
        locationName:
          targetRow && typeof targetRow.name === "string"
            ? targetRow.name
            : null,
        proposedStopOrder: pointOrder,
      },
      canApprove: approvalBlockReason === null,
      approvalBlockReason,
    });
  }

  return queue;
}
