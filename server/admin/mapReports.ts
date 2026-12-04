import type { SupabaseClient } from "@supabase/supabase-js";

import {
  isNullableDatabaseString,
  isPlainRecord,
  isValidDateString,
} from "./helpers.ts";

export type AdminMapReportStatus =
  | "Pending"
  | "Reviewed"
  | "Dismissed";

export type AdminMapReportTargetType =
  | "terminal"
  | "stop"
  | "route";

export interface AdminMapReportRecord {
  id: number;
  reporterId: string | null;
  reporterDisplayName: string | null;

  targetType: AdminMapReportTargetType;
  targetId: number;

  terminalId: number | null;
  stopId: number | null;
  routeId: number | null;
  contextRouteId: number | null;

  reason: string;
  description: string | null;
  targetSnapshot: Record<string, unknown>;

  status: AdminMapReportStatus;

  reviewedBy: string | null;
  reviewedAt: string | null;
  adminNote: string | null;

  createdAt: string;
  updatedAt: string;
}

function parseNullableId(
  value: unknown,
  fieldLabel: string,
): number | null {
  if (value === null) return null;

  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[1-9]\d*$/.test(value)
        ? Number(value)
        : NaN;

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(
      `Admin map reports returned an invalid ${fieldLabel}.`,
    );
  }

  return parsed;
}

function parseRequiredId(
  value: unknown,
  fieldLabel: string,
): number {
  const parsed = parseNullableId(value, fieldLabel);

  if (parsed === null) {
    throw new Error(
      `Admin map reports returned a missing ${fieldLabel}.`,
    );
  }

  return parsed;
}

const PROFILE_LOOKUP_BATCH_SIZE = 500;

export async function getAdminMapReports(
  client: SupabaseClient,
): Promise<AdminMapReportRecord[]> {
  const { data, error } = await client
    .from("map_reports")
    .select(
      [
        "id",
        "reporter_id",
        "terminal_id",
        "stop_id",
        "route_id",
        "context_route_id",
        "reason",
        "description",
        "target_snapshot",
        "status",
        "reviewed_by",
        "reviewed_at",
        "admin_note",
        "created_at",
        "updated_at",
      ].join(", "),
    )
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });

  if (error) throw error;

  const rawRows: unknown = data;

  if (!Array.isArray(rawRows)) {
    throw new Error(
      "Admin map reports returned an invalid database result.",
    );
  }

  // Validate reporter IDs before using them in the profile lookup.
  // Null reporter IDs are allowed and are displayed as Unavailable.
  const reporterIds = new Set<string>();

  for (const rawRow of rawRows) {
    if (!isPlainRecord(rawRow)) {
      throw new Error(
        "Admin map reports returned an invalid record.",
      );
    }

    if (!isNullableDatabaseString(rawRow.reporter_id)) {
      throw new Error(
        "Admin map reports returned an invalid reporter ID.",
      );
    }

    if (rawRow.reporter_id) {
      reporterIds.add(rawRow.reporter_id);
    }
  }

  // Resolve reporter display names from profiles without retrieving usernames.
  const displayNamesByReporterId = new Map<string, string | null>();
  const uniqueReporterIds = [...reporterIds];

  for (
    let start = 0;
    start < uniqueReporterIds.length;
    start += PROFILE_LOOKUP_BATCH_SIZE
  ) {
    const batch = uniqueReporterIds.slice(
      start,
      start + PROFILE_LOOKUP_BATCH_SIZE,
    );

    const { data: profiles, error: profileError } = await client
      .from("profiles")
      .select("id, display_name")
      .in("id", batch);

    if (profileError) throw profileError;

    const rawProfiles: unknown = profiles;

    if (!Array.isArray(rawProfiles)) {
      throw new Error(
        "Admin map reports returned an invalid profile lookup result.",
      );
    }

    for (const rawProfile of rawProfiles) {
      if (
        !isPlainRecord(rawProfile) ||
        typeof rawProfile.id !== "string" ||
        !isNullableDatabaseString(rawProfile.display_name)
      ) {
        throw new Error(
          "Admin map reports returned an invalid reporter profile.",
        );
      }

      displayNamesByReporterId.set(
        rawProfile.id,
        rawProfile.display_name?.trim() || null,
      );
    }
  }

  return rawRows.map((rawRow: unknown) => {
    if (!isPlainRecord(rawRow)) {
      // The rows were validated above; keep this guard for safe narrowing.
      throw new Error(
        "Admin map reports returned an invalid record.",
      );
    }

    const id = parseRequiredId(rawRow.id, "report id");

    const terminalId = parseNullableId(
      rawRow.terminal_id,
      "terminal id",
    );

    const stopId = parseNullableId(
      rawRow.stop_id,
      "stop id",
    );

    const routeId = parseNullableId(
      rawRow.route_id,
      "route id",
    );

    const contextRouteId = parseNullableId(
      rawRow.context_route_id,
      "context route id",
    );

    let targetType: AdminMapReportTargetType;
    let targetId: number;

    if (
      terminalId !== null &&
      stopId === null &&
      routeId === null
    ) {
      targetType = "terminal";
      targetId = terminalId;
    } else if (
      terminalId === null &&
      stopId !== null &&
      routeId === null
    ) {
      targetType = "stop";
      targetId = stopId;
    } else if (
      terminalId === null &&
      stopId === null &&
      routeId !== null
    ) {
      targetType = "route";
      targetId = routeId;
    } else {
      throw new Error(
        `Map report #${id} has an invalid target combination.`,
      );
    }

    if (
      !isNullableDatabaseString(rawRow.reporter_id) ||
      !isNullableDatabaseString(rawRow.description) ||
      !isNullableDatabaseString(rawRow.reviewed_by) ||
      !isNullableDatabaseString(rawRow.reviewed_at) ||
      !isNullableDatabaseString(rawRow.admin_note) ||
      typeof rawRow.reason !== "string" ||
      !isPlainRecord(rawRow.target_snapshot) ||
      (
        rawRow.status !== "Pending" &&
        rawRow.status !== "Reviewed" &&
        rawRow.status !== "Dismissed"
      ) ||
      typeof rawRow.created_at !== "string" ||
      !isValidDateString(rawRow.created_at) ||
      typeof rawRow.updated_at !== "string" ||
      !isValidDateString(rawRow.updated_at) ||
      (
        rawRow.reviewed_at !== null &&
        !isValidDateString(rawRow.reviewed_at)
      )
    ) {
      throw new Error(
        `Admin map report #${id} contains invalid data.`,
      );
    }

    const reporterId = rawRow.reporter_id;

    return {
      id,
      reporterId,
      reporterDisplayName: reporterId
        ? displayNamesByReporterId.get(reporterId) ?? null
        : null,

      targetType,
      targetId,

      terminalId,
      stopId,
      routeId,
      contextRouteId,

      reason: rawRow.reason,
      description: rawRow.description,
      targetSnapshot: rawRow.target_snapshot,

      status: rawRow.status,

      reviewedBy: rawRow.reviewed_by,
      reviewedAt: rawRow.reviewed_at,
      adminNote: rawRow.admin_note,

      createdAt: rawRow.created_at,
      updatedAt: rawRow.updated_at,
    };
  });
}
