import type { SupabaseClient } from "@supabase/supabase-js";

import type { AdminRouteUpdateInput } from "../adminValidation.ts";

import { AdminInputError, AdminNotFoundError } from "./errors.ts";

import {
  getSingleRelatedRecord,
  isNullableDatabaseString,
  isNullableFiniteNumber,
  isPlainRecord,
} from "./helpers.ts";

import type {
  AdminRouteChangeProposalPointRecord,
  AdminRouteChangeProposalRecord,
  AdminRouteChangeProposalType,
  AdminRouteManagementData,
  AdminRouteRecord,
  AdminTransitPointRecord,
  AdminTransportTypeRecord,
  AdminRouteChangeProposalGroupSummary,
} from "./types.ts";

/**
 * Derive nested route-stop types from the existing route contract.
 * These are helper types, not independent database record types.
 */
type AdminRouteStopRecord =
  AdminRouteRecord["route_stops"][number];

type AdminRoutePointRecord =
  NonNullable<AdminRouteStopRecord["terminals"]>;

type AdminTransitModerationStatus =
  NonNullable<AdminRoutePointRecord["moderation_status"]>;

const proposalTypes = [
  "insert_point",
  "extend_route",
  "combined",
  "remove_points",
] as const satisfies readonly AdminRouteChangeProposalType[];

function isProposalType(
  value: unknown,
): value is AdminRouteChangeProposalType {
  return (
    typeof value === "string" &&
    proposalTypes.some((proposalType) => proposalType === value)
  );
}

function requireString(
  value: unknown,
  fieldLabel: string,
): string {
  if (typeof value !== "string") {
    throw new Error(`${fieldLabel} must be a string.`);
  }

  return value;
}

function requireTimestamp(
  value: unknown,
  fieldLabel: string,
): string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    !Number.isFinite(Date.parse(value))
  ) {
    throw new Error(`${fieldLabel} must be a valid timestamp.`);
  }

  return value;
}

function requireFiniteNumber(
  value: unknown,
  fieldLabel: string,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`${fieldLabel} must be a finite number.`);
  }

  return value;
}

function requireSafeInteger(
  value: unknown,
  fieldLabel: string,
): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`${fieldLabel} must be a safe integer.`);
  }

  return value;
}

function requireNullableString(
  value: unknown,
  fieldLabel: string,
): string | null {
  if (!isNullableDatabaseString(value)) {
    throw new Error(`${fieldLabel} must be a string or null.`);
  }

  return value;
}

function requireNullableFiniteNumber(
  value: unknown,
  fieldLabel: string,
): number | null {
  if (!isNullableFiniteNumber(value)) {
    throw new Error(`${fieldLabel} must be a finite number or null.`);
  }

  return value;
}

function requireNullableSafeInteger(
  value: unknown,
  fieldLabel: string,
): number | null {
  if (value === null) return null;

  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(`${fieldLabel} must be a safe integer or null.`);
  }

  return value;
}

function requireNullableBoolean(
  value: unknown,
  fieldLabel: string,
): boolean | null {
  if (value === null) return null;

  if (typeof value !== "boolean") {
    throw new Error(`${fieldLabel} must be a boolean or null.`);
  }

  return value;
}

function requireModerationStatus(
  value: unknown,
  fieldLabel: string,
): AdminTransitModerationStatus {
  if (
    value !== "pending" &&
    value !== "approved" &&
    value !== "rejected"
  ) {
    throw new Error(`${fieldLabel} contains an invalid moderation status.`);
  }

  return value;
}

function parseTransportTypeRelation(
  value: unknown,
  fieldLabel: string,
): { name: string; color: string } | null {
  const related = getSingleRelatedRecord(value, fieldLabel);

  if (!related) return null;

  return {
    name: requireString(related.name, `${fieldLabel}.name`),
    color: requireString(related.color, `${fieldLabel}.color`),
  };
}

function parseTransportTypeRecord(
  value: unknown,
): AdminTransportTypeRecord {
  if (!isPlainRecord(value)) {
    throw new Error("Transport type query returned an invalid record.");
  }

  return {
    id: requireSafeInteger(value.id, "Transport type id"),
    created_at: requireTimestamp(value.created_at, "Transport type created_at"),
    name: requireString(value.name, "Transport type name"),
    color: requireString(value.color, "Transport type color"),
  };
}

function parseRoutePointRecord(
  value: unknown,
  fieldLabel: string,
): AdminRoutePointRecord {
  if (!isPlainRecord(value)) {
    throw new Error(`${fieldLabel} returned an invalid point.`);
  }

  return {
    id: requireSafeInteger(value.id, `${fieldLabel}.id`),
    name: requireString(value.name, `${fieldLabel}.name`),
    latitude: requireFiniteNumber(value.latitude, `${fieldLabel}.latitude`),
    longitude: requireFiniteNumber(value.longitude, `${fieldLabel}.longitude`),
    is_approved:
      typeof value.is_approved === "boolean"
        ? value.is_approved
        : (() => {
            throw new Error(`${fieldLabel}.is_approved must be a boolean.`);
          })(),
    moderation_status: requireModerationStatus(
      value.moderation_status,
      `${fieldLabel}.moderation_status`,
    ),
  };
}

function parseAdminTransitPoint(
  value: unknown,
  fieldLabel: string,
): AdminTransitPointRecord {
  if (!isPlainRecord(value)) {
    throw new Error(`${fieldLabel} returned an invalid transit point.`);
  }

  const point: AdminTransitPointRecord = {
    id: requireSafeInteger(value.id, `${fieldLabel}.id`),
    created_at: requireTimestamp(value.created_at, `${fieldLabel}.created_at`),
    name: requireString(value.name, `${fieldLabel}.name`),
    latitude: requireFiniteNumber(value.latitude, `${fieldLabel}.latitude`),
    longitude: requireFiniteNumber(value.longitude, `${fieldLabel}.longitude`),
    transport_type_id: requireNullableSafeInteger(
      value.transport_type_id,
      `${fieldLabel}.transport_type_id`,
    ),
    is_active: requireNullableBoolean(value.is_active, `${fieldLabel}.is_active`),
    is_approved: requireNullableBoolean(
      value.is_approved,
      `${fieldLabel}.is_approved`,
    ),
    is_banned: requireNullableBoolean(value.is_banned, `${fieldLabel}.is_banned`),
    is_deleted: requireNullableBoolean(value.is_deleted, `${fieldLabel}.is_deleted`),
    moderation_status: requireModerationStatus(
      value.moderation_status,
      `${fieldLabel}.moderation_status`,
    ),
    moderation_note: requireNullableString(
      value.moderation_note,
      `${fieldLabel}.moderation_note`,
    ),
    transport_types: parseTransportTypeRelation(
      value.transport_types,
      `${fieldLabel}.transport_types`,
    ),
  };

  if ("description" in value) {
    point.description = requireNullableString(
      value.description,
      `${fieldLabel}.description`,
    );
  }

  if ("stop_type" in value) {
    const stopType = value.stop_type;

    if (
      stopType !== null &&
      stopType !== "road_stop" &&
      stopType !== "train_station"
    ) {
      throw new Error(`${fieldLabel}.stop_type is invalid.`);
    }

    point.stop_type = stopType;
  }

  return point;
}

function parseAdminRouteStop(value: unknown): AdminRouteStopRecord {
  if (!isPlainRecord(value)) {
    throw new Error("Admin route query returned an invalid route stop.");
  }

  const terminalRelation = getSingleRelatedRecord(
    value.terminals,
    "Route stop terminal relation",
  );

  const stopRelation = getSingleRelatedRecord(
    value.stops,
    "Route stop stop relation",
  );

  let terminal: AdminRoutePointRecord | null = null;
  let stop: AdminRouteStopRecord["stops"] = null;

  if (terminalRelation) {
    terminal = parseRoutePointRecord(
      terminalRelation,
      "Route stop terminal",
    );
  }

  if (stopRelation) {
    const parsedPoint = parseRoutePointRecord(
      stopRelation,
      "Route stop stop",
    );

    const stopType = stopRelation.stop_type;

    if (
      stopType !== "road_stop" &&
      stopType !== "train_station"
    ) {
      throw new Error("Route stop stop_type is invalid.");
    }

    stop = {
      ...parsedPoint,
      description: requireNullableString(
        stopRelation.description,
        "Route stop description",
      ),
      stop_type: stopType,
    };
  }

  return {
    id: requireSafeInteger(value.id, "Route stop id"),
    route_id: requireSafeInteger(value.route_id, "Route stop route_id"),
    stop_order: requireSafeInteger(value.stop_order, "Route stop stop_order"),
    terminal_id: requireNullableSafeInteger(
      value.terminal_id,
      "Route stop terminal_id",
    ),
    stop_id: requireNullableSafeInteger(value.stop_id, "Route stop stop_id"),
    terminals: terminal,
    stops: stop,
  };
}

function parseAdminRouteRecord(value: unknown): AdminRouteRecord {
  if (!isPlainRecord(value)) {
    throw new Error("Admin route query returned an invalid route record.");
  }

  if (!Array.isArray(value.route_stops)) {
    throw new Error("Admin route query returned invalid stop data.");
  }

  const variantRelation = getSingleRelatedRecord(
    value.transport_variants,
    "Route transport variant relation",
  );

  let transportVariant: AdminRouteRecord["transport_variants"] = null;

  if (variantRelation) {
    const fareModel = variantRelation.fare_model;

    if (fareModel !== "distance" && fareModel !== "matrix") {
      throw new Error("Route transport variant has an invalid fare model.");
    }

    transportVariant = {
      id: requireSafeInteger(variantRelation.id, "Route variant id"),
      code: requireString(variantRelation.code, "Route variant code"),
      name: requireString(variantRelation.name, "Route variant name"),
      fare_model: fareModel,
    };
  }

  return {
    id: requireSafeInteger(value.id, "Route id"),
    created_at: requireTimestamp(value.created_at, "Route created_at"),
    name: requireString(value.name, "Route name"),
    transport_type_id: requireSafeInteger(
      value.transport_type_id,
      "Route transport_type_id",
    ),
    is_active:
      typeof value.is_active === "boolean"
        ? value.is_active
        : (() => {
            throw new Error("Route is_active must be a boolean.");
          })(),
    is_approved:
      typeof value.is_approved === "boolean"
        ? value.is_approved
        : (() => {
            throw new Error("Route is_approved must be a boolean.");
          })(),
    is_banned:
      typeof value.is_banned === "boolean"
        ? value.is_banned
        : (() => {
            throw new Error("Route is_banned must be a boolean.");
          })(),
    is_deleted:
      typeof value.is_deleted === "boolean"
        ? value.is_deleted
        : (() => {
            throw new Error("Route is_deleted must be a boolean.");
          })(),
    moderation_status: requireModerationStatus(
      value.moderation_status,
      "Route moderation_status",
    ),
    moderation_note: requireNullableString(
      value.moderation_note,
      "Route moderation_note",
    ),
    transport_types: parseTransportTypeRelation(
      value.transport_types,
      "Route transport_types",
    ),
    transport_variants: transportVariant,
    route_stops: value.route_stops.map(parseAdminRouteStop).sort(
      (left, right) => left.stop_order - right.stop_order,
    ),
  };
}

export async function getAdminRoutes(
  client: SupabaseClient,
): Promise<AdminRouteRecord[]> {
  const { data, error } = await client
    .from("routes")
    .select(
      `
      id,
      created_at,
      name,
      transport_type_id,
      is_active,
      is_approved,
      is_banned,
      is_deleted,
      moderation_status,
      moderation_note,
      transport_types ( name, color ),
      transport_variants ( id, code, name, fare_model ),
      route_stops (
        id,
        route_id,
        stop_order,
        terminal_id,
        stop_id,
        terminals ( id, name, latitude, longitude, is_approved, moderation_status ),
        stops ( id, name, description, stop_type, latitude, longitude, is_approved, moderation_status )
      )
    `,
    )
    .order("created_at", { ascending: false })
<<<<<<< HEAD
    .order("id", { ascending: false })
=======
>>>>>>> 1a60dfd1c321ef1d8515d6a3f1d0fda6b68579c5
    .order("stop_order", {
      ascending: true,
      referencedTable: "route_stops",
    });

  if (error) throw error;

  const rawRows: unknown = data;

  if (!Array.isArray(rawRows)) {
    throw new Error("Admin route query returned incomplete database results.");
  }

  return rawRows.map((row: unknown) => parseAdminRouteRecord(row));
}

function parseProposalPoint(
  value: unknown,
  proposalId: number,
): AdminRouteChangeProposalPointRecord {
  if (!isPlainRecord(value)) {
    throw new Error("Route-change proposal returned an invalid location.");
  }

  const point: AdminRouteChangeProposalPointRecord = {
    proposal_id: requireSafeInteger(value.proposal_id, "Proposal point proposal_id"),
    stop_order: requireSafeInteger(value.stop_order, "Proposal point stop_order"),
    proposed_stop_order: requireSafeInteger(
      value.proposed_stop_order,
      "Proposal point proposed_stop_order",
    ),
    terminal_id: requireNullableSafeInteger(
      value.terminal_id,
      "Proposal point terminal_id",
    ),
    stop_id: requireNullableSafeInteger(value.stop_id, "Proposal point stop_id"),
    is_new_point:
      typeof value.is_new_point === "boolean"
        ? value.is_new_point
        : (() => {
            throw new Error("Proposal point is_new_point must be a boolean.");
          })(),
    is_removed_from_route:
      typeof value.is_removed_from_route === "boolean"
        ? value.is_removed_from_route
        : (() => {
            throw new Error(
              "Proposal point is_removed_from_route must be a boolean.",
            );
          })(),
    replaces_stop_order: requireNullableSafeInteger(
      value.replaces_stop_order,
      "Proposal point replaces_stop_order",
    ),
    original_name: requireNullableString(
      value.original_name,
      "Proposal point original_name",
    ),
    original_latitude: requireNullableFiniteNumber(
      value.original_latitude,
      "Proposal point original_latitude",
    ),
    original_longitude: requireNullableFiniteNumber(
      value.original_longitude,
      "Proposal point original_longitude",
    ),
    proposed_name: requireNullableString(
      value.proposed_name,
      "Proposal point proposed_name",
    ),
    proposed_latitude: requireNullableFiniteNumber(
      value.proposed_latitude,
      "Proposal point proposed_latitude",
    ),
    proposed_longitude: requireNullableFiniteNumber(
      value.proposed_longitude,
      "Proposal point proposed_longitude",
    ),
    terminals: null,
    stops: null,
  };

  const hasExactlyOneLocation =
    (point.terminal_id === null) !== (point.stop_id === null);

  if (
    point.proposal_id !== proposalId ||
    point.stop_order < 1 ||
    point.proposed_stop_order < 0 ||
    !hasExactlyOneLocation ||
    (point.terminal_id !== null && point.terminal_id < 1) ||
    (point.stop_id !== null && point.stop_id < 1) ||
    (point.is_removed_from_route && point.proposed_stop_order !== 0) ||
    (!point.is_removed_from_route && point.proposed_stop_order < 1) ||
    (point.replaces_stop_order !== null && point.replaces_stop_order < 1)
  ) {
    throw new Error("Route-change proposal returned an invalid proposed location.");
  }

  const terminalRelation = getSingleRelatedRecord(
    value.terminals,
    "Proposal point terminal relation",
  );

  const stopRelation = getSingleRelatedRecord(
    value.stops,
    "Proposal point stop relation",
  );

  point.terminals = terminalRelation
    ? parseAdminTransitPoint(terminalRelation, "Proposal terminal")
    : null;

  point.stops = stopRelation
    ? parseAdminTransitPoint(stopRelation, "Proposal stop")
    : null;

  return point;
}

function parsePendingRouteChangeProposal(
  value: unknown,
): AdminRouteChangeProposalRecord {
  if (!isPlainRecord(value)) {
    throw new Error("Route-change proposal query returned an invalid proposal.");
  }

  const proposalType = value.proposal_type;

  if (!isProposalType(proposalType)) {
    throw new Error("Route-change proposal has an invalid proposal type.");
  }

  if (value.status !== "pending") {
    throw new Error("Route-change proposal query returned a non-pending proposal.");
  }

  if (!isPlainRecord(value.base_route_snapshot)) {
    throw new Error("Route-change proposal has an invalid base route snapshot.");
  }

  if (!Array.isArray(value.route_change_proposal_points)) {
    throw new Error("Route-change proposal has invalid proposed locations.");
  }

  const proposalId = requireSafeInteger(value.id, "Proposal id");

  const points = value.route_change_proposal_points.map((point: unknown) =>
    parseProposalPoint(point, proposalId),
  );

  const proposal: AdminRouteChangeProposalRecord = {
    id: proposalId,
    route_id: requireSafeInteger(value.route_id, "Proposal route_id"),
    contributor_id: requireNullableString(
      value.contributor_id,
      "Proposal contributor_id",
    ),
    contributor_display_name: requireString(
      value.contributor_display_name,
      "Proposal contributor_display_name",
    ),
    contributor_remarks: requireNullableString(
      value.contributor_remarks,
      "Proposal contributor_remarks",
    ),
    proposal_type: proposalType,
    proposed_name: requireNullableString(value.proposed_name, "Proposal proposed_name"),
    base_route_snapshot: value.base_route_snapshot,
    status: "pending",
    moderation_note: requireNullableString(
      value.moderation_note,
      "Proposal moderation_note",
    ),
    moderated_by: requireNullableString(value.moderated_by, "Proposal moderated_by"),
    moderator_display_name: requireNullableString(
      value.moderator_display_name,
      "Proposal moderator_display_name",
    ),
    moderated_at: requireNullableString(value.moderated_at, "Proposal moderated_at"),
    applied_at: requireNullableString(value.applied_at, "Proposal applied_at"),
    created_at: requireTimestamp(value.created_at, "Proposal created_at"),
    updated_at: requireTimestamp(value.updated_at, "Proposal updated_at"),
    route_change_proposal_points: points,
    proposal_group: null,
  };

  if (proposal.id < 1 || proposal.route_id < 1) {
    throw new Error("Route-change proposal returned an invalid identifier.");
  }

  const activeOrders: number[] = [];

  let removedPointCount = 0;
  let newPointCount = 0;

  for (const point of points) {
    if (point.is_removed_from_route) {
      removedPointCount += 1;
    } else {
      activeOrders.push(point.proposed_stop_order);
    }

    if (point.is_new_point) {
      newPointCount += 1;
    }
  }

  if (
    proposal.proposal_type === "remove_points" &&
    (removedPointCount < 1 || newPointCount !== 0)
  ) {
    throw new Error(
      "A removal-only proposal must contain at least one removed original location and no newly created locations.",
    );
  }

  // The submission RPC guarantees a contiguous active route sequence.
  activeOrders.sort((left, right) => left - right);

  if (activeOrders.length < 2) {
    throw new Error(
      "Route-change proposal query returned fewer than two active locations.",
    );
  }

  for (let index = 0; index < activeOrders.length; index += 1) {
    if (activeOrders[index] !== index + 1) {
      throw new Error(
        "Route-change proposal query returned a non-contiguous proposed sequence.",
      );
    }
  }

  proposal.route_change_proposal_points = [...points].sort((left, right) => {
    if (left.is_removed_from_route !== right.is_removed_from_route) {
      return left.is_removed_from_route ? 1 : -1;
    }

    if (left.is_removed_from_route && right.is_removed_from_route) {
      return left.stop_order - right.stop_order;
    }

    return left.proposed_stop_order - right.proposed_stop_order;
  });

  return proposal;
}

async function getPendingRouteChangeProposals(
  client: SupabaseClient,
): Promise<AdminRouteChangeProposalRecord[]> {
  const { data, error } = await client
    .from("route_change_proposals")
    .select(
      `
      id,
      route_id,
      contributor_id,
      contributor_display_name,
      contributor_remarks,
      proposal_type,
      proposed_name,
      base_route_snapshot,
      status,
      moderation_note,
      moderated_by,
      moderator_display_name,
      moderated_at,
      applied_at,
      created_at,
      updated_at,
      route_change_proposal_points (
        proposal_id,
        stop_order,
        proposed_stop_order,
        terminal_id,
        stop_id,
        is_new_point,
        is_removed_from_route,
        replaces_stop_order,
        original_name,
        original_latitude,
        original_longitude,
        proposed_name,
        proposed_latitude,
        proposed_longitude,
        terminals (
          id,
          created_at,
          name,
          latitude,
          longitude,
          transport_type_id,
          is_active,
          is_approved,
          is_banned,
          is_deleted,
          moderation_status,
          moderation_note,
          transport_types ( name, color )
        ),
        stops (
          id,
          created_at,
          name,
          description,
          stop_type,
          latitude,
          longitude,
          transport_type_id,
          is_active,
          is_approved,
          is_banned,
          is_deleted,
          moderation_status,
          moderation_note,
          transport_types ( name, color )
        )
      )
    `,
    )
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error) throw error;

  const rawRows: unknown = data;

  if (!Array.isArray(rawRows)) {
    throw new Error("Route-change proposal query returned incomplete results.");
  }

  return rawRows.map((row: unknown) => parsePendingRouteChangeProposal(row));
}

interface PendingProposalGroupRow {
  id: number;
  route_id: number;
  application_proposal_id: number;
  latest_proposal_id: number;
  status: "pending";
}

interface ProposalGroupMembershipRow {
  group_id: number;
  proposal_id: number;
}

interface ApprovedProposalGroupPointRow {
  submitted_stop_id: number | null;
  submitted_terminal_id: number | null;
  canonical_stop_id: number | null;
  canonical_terminal_id: number | null;
}

function parsePendingProposalGroupRow(value: unknown): PendingProposalGroupRow {
  if (!isPlainRecord(value) || value.status !== "pending") {
    throw new Error("Route Management returned an invalid proposal group.");
  }

  const row: PendingProposalGroupRow = {
    id: requireSafeInteger(value.id, "Proposal group id"),
    route_id: requireSafeInteger(value.route_id, "Proposal group route_id"),
    application_proposal_id: requireSafeInteger(
      value.application_proposal_id,
      "Proposal group application_proposal_id",
    ),
    latest_proposal_id: requireSafeInteger(
      value.latest_proposal_id,
      "Proposal group latest_proposal_id",
    ),
    status: "pending",
  };

  if (
    row.id < 1 ||
    row.route_id < 1 ||
    row.application_proposal_id < 1 ||
    row.latest_proposal_id < 1
  ) {
    throw new Error("Route Management returned a proposal group with invalid identifiers.");
  }

  return row;
}

function parseProposalGroupMembership(value: unknown): ProposalGroupMembershipRow {
  if (!isPlainRecord(value)) {
    throw new Error("Route Management returned an invalid proposal-group membership.");
  }

  const row: ProposalGroupMembershipRow = {
    group_id: requireSafeInteger(value.group_id, "Proposal-group membership group_id"),
    proposal_id: requireSafeInteger(value.proposal_id, "Proposal-group membership proposal_id"),
  };

  if (row.group_id < 1 || row.proposal_id < 1) {
    throw new Error("Route Management returned a proposal-group membership with invalid identifiers.");
  }

  return row;
}

function parseApprovedProposalGroupPoint(
  value: unknown,
): ApprovedProposalGroupPointRow {
  if (!isPlainRecord(value)) {
    throw new Error("Route Management returned an invalid canonical proposal-group location.");
  }

  const row: ApprovedProposalGroupPointRow = {
    submitted_stop_id: requireNullableSafeInteger(
      value.submitted_stop_id,
      "Proposal-group point submitted_stop_id",
    ),
    submitted_terminal_id: requireNullableSafeInteger(
      value.submitted_terminal_id,
      "Proposal-group point submitted_terminal_id",
    ),
    canonical_stop_id: requireNullableSafeInteger(
      value.canonical_stop_id,
      "Proposal-group point canonical_stop_id",
    ),
    canonical_terminal_id: requireNullableSafeInteger(
      value.canonical_terminal_id,
      "Proposal-group point canonical_terminal_id",
    ),
  };

  for (const [field, id] of Object.entries(row)) {
    if (id !== null && id < 1) {
      throw new Error(`Proposal-group point ${field} must be a positive identifier or null.`);
    }
  }

  const hasExactlyOneSubmittedLocation =
    (row.submitted_stop_id === null) !==
    (row.submitted_terminal_id === null);
  const hasExactlyOneCanonicalLocation =
    (row.canonical_stop_id === null) !==
    (row.canonical_terminal_id === null);

  if (!hasExactlyOneSubmittedLocation || !hasExactlyOneCanonicalLocation) {
    throw new Error(
      "Proposal-group point must contain exactly one submitted and one canonical location.",
    );
  }

  if (
    (row.submitted_stop_id !== null) !==
    (row.canonical_stop_id !== null)
  ) {
    throw new Error(
      "Proposal-group point submitted and canonical location types do not match.",
    );
  }

  return row;
}

/**
 * Retrieves the complete Route Management data set.
 *
 * Pending proposal-owned locations and duplicate, non-canonical rows retained
 * after grouped approval are excluded from standalone lists. The approved
 * canonical group location remains a normal managed record.
 */
export async function getAdminRouteManagementData(
  client: SupabaseClient,
): Promise<AdminRouteManagementData> {
  const [
    routes,
    stopsResult,
    terminalsResult,
    typesResult,
    routeChangeProposals,
    groupsResult,
    approvedGroupsResult,
  ] = await Promise.all([
    getAdminRoutes(client),

    client
      .from("stops")
      .select(
        "id, created_at, name, description, stop_type, latitude, longitude, transport_type_id, is_active, is_approved, is_banned, is_deleted, moderation_status, moderation_note, transport_types(name, color)",
      )
      .order("created_at", { ascending: false }),

    client
      .from("terminals")
      .select(
        "id, created_at, name, latitude, longitude, transport_type_id, is_active, is_approved, is_banned, is_deleted, moderation_status, moderation_note, transport_types(name, color)",
      )
      .order("created_at", { ascending: false }),

    client
      .from("transport_types")
      .select("id, created_at, name, color")
      .order("created_at", { ascending: false }),

    getPendingRouteChangeProposals(client),

    client
      .from("route_change_proposal_groups")
      .select("id, route_id, application_proposal_id, latest_proposal_id, status")
      .eq("status", "pending")
      .order("created_at", { ascending: true }),

    // Approved groups are loaded separately so only duplicate, non-canonical
    // generated rows are excluded from standalone location management.
    client
      .from("route_change_proposal_groups")
      .select("id")
      .eq("status", "approved"),
  ]);

  if (stopsResult.error) throw stopsResult.error;
  if (terminalsResult.error) throw terminalsResult.error;
  if (typesResult.error) throw typesResult.error;
  if (groupsResult.error) throw groupsResult.error;
  if (approvedGroupsResult.error) throw approvedGroupsResult.error;

  if (
    !Array.isArray(stopsResult.data) ||
    !Array.isArray(terminalsResult.data) ||
    !Array.isArray(typesResult.data) ||
    !Array.isArray(groupsResult.data) ||
    !Array.isArray(approvedGroupsResult.data)
  ) {
    throw new Error("Route Management returned incomplete database results.");
  }

  const stops = (stopsResult.data as unknown[]).map((row) =>
    parseAdminTransitPoint(row, "Stop"),
  );

  const terminals = (terminalsResult.data as unknown[]).map((row) =>
    parseAdminTransitPoint(row, "Terminal"),
  );

  const transportTypes = (typesResult.data as unknown[]).map((row) =>
    parseTransportTypeRecord(row),
  );

  // ----------------------------------------------------------
  // Attach full contributor summaries to pending structural groups.
  // ----------------------------------------------------------

  const pendingGroups = (groupsResult.data as unknown[]).map(
    parsePendingProposalGroupRow,
  );

  const pendingGroupIds = pendingGroups.map((group) => group.id);
  let groupMemberRows: ProposalGroupMembershipRow[] = [];

  if (pendingGroupIds.length > 0) {
    const { data, error } = await client
      .from("route_change_proposal_group_members")
      .select("group_id, proposal_id")
      .in("group_id", pendingGroupIds);

    if (error) throw error;
    if (!Array.isArray(data)) {
      throw new Error("Route Management returned incomplete proposal-group membership.");
    }

    groupMemberRows = (data as unknown[]).map(parseProposalGroupMembership);
  }

  const proposalById = new Map(
    routeChangeProposals.map((proposal) => [proposal.id, proposal]),
  );

  const groupById = new Map<number, AdminRouteChangeProposalGroupSummary>();
  const groupByProposalId = new Map<number, AdminRouteChangeProposalGroupSummary>();

  for (const group of pendingGroups) {
    if (groupById.has(group.id)) {
      throw new Error("Route Management returned a duplicate proposal group.");
    }

    groupById.set(group.id, {
      id: group.id,
      route_id: group.route_id,
      application_proposal_id: group.application_proposal_id,
      latest_proposal_id: group.latest_proposal_id,
      status: "pending",
      member_count: 0,
      members: [],
    });
  }

  const seenMembershipKeys = new Set<string>();

  for (const membership of groupMemberRows) {
    const membershipKey = `${membership.group_id}:${membership.proposal_id}`;
    if (seenMembershipKeys.has(membershipKey)) {
      throw new Error("Route Management returned duplicate proposal-group membership.");
    }
    seenMembershipKeys.add(membershipKey);

    const group = groupById.get(membership.group_id);
    const proposal = proposalById.get(membership.proposal_id);

    if (!group || !proposal || proposal.route_id !== group.route_id) {
      throw new Error("Route Management returned inconsistent proposal-group membership.");
    }

    const existingGroup = groupByProposalId.get(proposal.id);
    if (existingGroup && existingGroup.id !== group.id) {
      throw new Error("A route-change proposal belongs to more than one pending group.");
    }

    group.members.push({
      proposal_id: proposal.id,
      contributor_display_name: proposal.contributor_display_name,
      contributor_remarks: proposal.contributor_remarks,
      created_at: proposal.created_at,
    });

    groupByProposalId.set(proposal.id, group);
  }

  for (const group of groupById.values()) {
    group.members.sort((left, right) => {
      const timeDifference =
        Date.parse(left.created_at) - Date.parse(right.created_at);
      return timeDifference || left.proposal_id - right.proposal_id;
    });

    group.member_count = group.members.length;

    if (group.member_count === 0) {
      throw new Error("Route Management returned a proposal group without members.");
    }

    // Phase 1 creates a placeholder group row for every structural proposal.
    // A single-member placeholder remains on the existing individual review
    // path until a different contributor submits a matching proposal.
    if (group.member_count === 1) {
      for (const member of group.members) {
        if (groupByProposalId.get(member.proposal_id)?.id === group.id) {
          groupByProposalId.delete(member.proposal_id);
        }
      }

      groupById.delete(group.id);
      continue;
    }

    if (
      !group.members.some(
        (member) => member.proposal_id === group.application_proposal_id,
      ) ||
      !group.members.some(
        (member) => member.proposal_id === group.latest_proposal_id,
      )
    ) {
      throw new Error("Route Management returned an incomplete structural proposal group.");
    }
  }

  const enrichedRouteChangeProposals = routeChangeProposals.map((proposal) => ({
    ...proposal,
    proposal_group: groupByProposalId.get(proposal.id) ?? null,
  }));

  // ----------------------------------------------------------
  // Collect every pending proposal-owned new location ID.
  // ----------------------------------------------------------

  const proposalOwnedStopIds = new Set<number>();
  const proposalOwnedTerminalIds = new Set<number>();

  // Pending proposal-owned locations stay out of standalone moderation.
  // Their review belongs to the individual or grouped proposal.
  for (const proposal of routeChangeProposals) {
    for (const point of proposal.route_change_proposal_points) {
      if (!point.is_new_point) continue;
      if (point.stop_id !== null) proposalOwnedStopIds.add(point.stop_id);
      if (point.terminal_id !== null) proposalOwnedTerminalIds.add(point.terminal_id);
    }
  }

  // ----------------------------------------------------------
  // Exclude approved-group duplicate rows but retain each canonical row.
  // ----------------------------------------------------------

  const approvedGroupIds = (approvedGroupsResult.data as unknown[]).map((value) => {
    if (!isPlainRecord(value)) {
      throw new Error("Route Management returned an invalid approved proposal group.");
    }

    const id = requireSafeInteger(value.id, "Approved proposal group id");
    if (id < 1) {
      throw new Error("Route Management returned an approved group with an invalid identifier.");
    }

    return id;
  });

  if (approvedGroupIds.length > 0) {
    const { data, error } = await client
      .from("route_change_proposal_group_points")
      .select(
        "submitted_stop_id, submitted_terminal_id, canonical_stop_id, canonical_terminal_id",
      )
      .in("group_id", approvedGroupIds);

    if (error) throw error;
    if (!Array.isArray(data)) {
      throw new Error("Route Management returned incomplete canonical proposal-group locations.");
    }

    const approvedGroupPoints = (data as unknown[]).map(
      parseApprovedProposalGroupPoint,
    );

    for (const point of approvedGroupPoints) {
      if (
        point.submitted_stop_id !== null &&
        point.submitted_stop_id !== point.canonical_stop_id
      ) {
        proposalOwnedStopIds.add(point.submitted_stop_id);
      }

      if (
        point.submitted_terminal_id !== null &&
        point.submitted_terminal_id !== point.canonical_terminal_id
      ) {
        proposalOwnedTerminalIds.add(point.submitted_terminal_id);
      }
    }
  }

  // Keep pending proposal-owned rows and approved-group duplicates out of
  // standalone management. The approved canonical location itself remains
  // available through the normal stop/terminal management list.
  const standaloneStops = stops.filter(
    (stop) => !proposalOwnedStopIds.has(stop.id),
  );

  const standaloneTerminals = terminals.filter(
    (terminal) => !proposalOwnedTerminalIds.has(terminal.id),
  );

  return {
    routes,
    stops: standaloneStops,
    terminals: standaloneTerminals,
    transportTypes,
    routeChangeProposals: enrichedRouteChangeProposals,
  };
}

export async function updateAdminRoute(
  client: SupabaseClient,
  routeId: number,
  input: AdminRouteUpdateInput,
): Promise<void> {
  const updates: Record<string, unknown> = {};

  if (input.name !== undefined) updates.name = input.name;

  if (input.transportTypeId !== undefined) {
    updates.transport_type_id = input.transportTypeId;
  }

  if (input.variantId !== undefined) updates.variant_id = input.variantId;

  if (input.isActive !== undefined) updates.is_active = input.isActive;

  if (input.stops !== undefined) {
    updates.stops = input.stops.map(({ kind, id }) => ({ kind, id }));
  }

  if (input.moderationStatus !== undefined) {
    if (input.moderationStatus === "pending") {
      throw new AdminInputError(
        "A moderated route cannot be returned to pending.",
      );
    }

    updates.moderation_status = input.moderationStatus;

    updates.moderation_note =
      input.moderationStatus === "rejected"
        ? input.moderationNote ?? null
        : null;
  }

  if (Object.keys(updates).length === 0) return;

  const { error } = await client.rpc("manage_transit_record", {
    p_entity_type: "route",
    p_action: "update",
    p_entity_id: routeId,
    p_payload: updates,
  });

  if (error?.code === "P0002") {
    throw new AdminNotFoundError("Route not found.");
  }

  if (error) throw error;
}

export async function deleteAdminRoute(
  client: SupabaseClient,
  routeId: number,
): Promise<void> {
  const { error } = await client.rpc("manage_transit_record", {
    p_entity_type: "route",
    p_action: "archive",
    p_entity_id: routeId,
    p_payload: {},
  });

  if (error?.code === "P0002") {
    throw new AdminNotFoundError("Route not found.");
  }

  if (error) throw error;
}
