import type { SupabaseClient } from "@supabase/supabase-js";

import {
  isNullableDatabaseString,
  isPlainRecord,
  isValidDateString,
} from "./helpers.ts";

export type AdminMapReportStatus = "Pending" | "Reviewed" | "Dismissed";

export type AdminMapReportTargetType = "terminal" | "stop" | "route";

export type AdminMapReportTargetAction = "archive" | "reinstate";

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

export interface AdminMapReportTargetActionHistoryRecord {
  actionId: string;
  action: AdminMapReportTargetAction;
  adminUserId: string;
  adminDisplayName: string;
  adminNote: string;
  performedAt: string;
  notificationRecipientCount: number;
}

export interface AdminMapReportTargetManagementState {
  reportId: number;
  reportStatus: AdminMapReportStatus;
  targetType: AdminMapReportTargetType;
  targetId: number;
  targetName: string | null;
  targetExists: boolean;
  isArchived: boolean | null;
  availableAction: AdminMapReportTargetAction | null;
  canConfirm: boolean;
  actionHistory: AdminMapReportTargetActionHistoryRecord[];
}

export interface AdminMapReportTargetActionResult {
  actionId: string;
  reportId: number;
  targetType: AdminMapReportTargetType;
  targetId: number;
  action: AdminMapReportTargetAction;
  performedAt: string;
  notificationRecipientCount: number;
  canConfirm: true;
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
    throw new Error(`Admin map reports returned an invalid ${fieldLabel}.`);
  }

  return parsed;
}

function parseRequiredId(value: unknown, fieldLabel: string): number {
  const parsed = parseNullableId(value, fieldLabel);

  if (parsed === null) {
    throw new Error(`Admin map reports returned a missing ${fieldLabel}.`);
  }

  return parsed;
}

function parseRequiredUuid(value: unknown, fieldLabel: string): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new Error(`Admin map reports returned an invalid ${fieldLabel}.`);
  }

  return value;
}

function parseTargetType(value: unknown): AdminMapReportTargetType {
  if (value !== "terminal" && value !== "stop" && value !== "route") {
    throw new Error("Admin map reports returned an invalid target type.");
  }

  return value;
}

function parseReportStatus(value: unknown): AdminMapReportStatus {
  if (value !== "Pending" && value !== "Reviewed" && value !== "Dismissed") {
    throw new Error("Admin map reports returned an invalid report status.");
  }

  return value;
}

function parseTargetAction(value: unknown): AdminMapReportTargetAction {
  if (value !== "archive" && value !== "reinstate") {
    throw new Error("Admin map reports returned an invalid target action.");
  }

  return value;
}

function parseActionHistory(value: unknown): AdminMapReportTargetActionHistoryRecord[] {
  if (!Array.isArray(value)) {
    throw new Error("Admin map reports returned invalid target action history.");
  }

  return value.map((rawItem, index) => {
    if (!isPlainRecord(rawItem)) {
      throw new Error(`Map report action history item ${index + 1} is invalid.`);
    }

    const actionId = parseRequiredUuid(rawItem.actionId, "target action ID");
    const action = parseTargetAction(rawItem.action);
    const adminUserId = parseRequiredUuid(rawItem.adminUserId, "administrator ID");

    if (
      typeof rawItem.adminDisplayName !== "string" ||
      !rawItem.adminDisplayName.trim() ||
      typeof rawItem.adminNote !== "string" ||
      !rawItem.adminNote.trim() ||
      rawItem.adminNote.length > 2000 ||
      typeof rawItem.performedAt !== "string" ||
      !isValidDateString(rawItem.performedAt) ||
      !Number.isSafeInteger(rawItem.notificationRecipientCount) ||
      (rawItem.notificationRecipientCount as number) < 0
    ) {
      throw new Error(`Map report action history item ${index + 1} contains invalid data.`);
    }

    return {
      actionId,
      action,
      adminUserId,
      adminDisplayName: rawItem.adminDisplayName.trim(),
      adminNote: rawItem.adminNote,
      performedAt: rawItem.performedAt,
      notificationRecipientCount: rawItem.notificationRecipientCount as number,
    };
  });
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
    throw new Error("Admin map reports returned an invalid database result.");
  }

  // Validate reporter IDs before using them in the profile lookup.
  // Null reporter IDs are allowed and are displayed as Unavailable.
  const reporterIds = new Set<string>();

  for (const rawRow of rawRows) {
    if (!isPlainRecord(rawRow)) {
      throw new Error("Admin map reports returned an invalid record.");
    }

    if (!isNullableDatabaseString(rawRow.reporter_id)) {
      throw new Error("Admin map reports returned an invalid reporter ID.");
    }

    if (rawRow.reporter_id) reporterIds.add(rawRow.reporter_id);
  }

  // Resolve reporter display names from profiles without retrieving usernames.
  const displayNamesByReporterId = new Map<string, string | null>();
  const uniqueReporterIds = [...reporterIds];

  for (
    let start = 0;
    start < uniqueReporterIds.length;
    start += PROFILE_LOOKUP_BATCH_SIZE
  ) {
    const batch = uniqueReporterIds.slice(start, start + PROFILE_LOOKUP_BATCH_SIZE);

    const { data: profiles, error: profileError } = await client
      .from("profiles")
      .select("id, display_name")
      .in("id", batch);

    if (profileError) throw profileError;

    const rawProfiles: unknown = profiles;

    if (!Array.isArray(rawProfiles)) {
      throw new Error("Admin map reports returned an invalid profile lookup result.");
    }

    for (const rawProfile of rawProfiles) {
      if (
        !isPlainRecord(rawProfile) ||
        typeof rawProfile.id !== "string" ||
        !isNullableDatabaseString(rawProfile.display_name)
      ) {
        throw new Error("Admin map reports returned an invalid reporter profile.");
      }

      displayNamesByReporterId.set(
        rawProfile.id,
        rawProfile.display_name?.trim() || null,
      );
    }
  }

  return rawRows.map((rawRow: unknown) => {
    if (!isPlainRecord(rawRow)) {
      throw new Error("Admin map reports returned an invalid record.");
    }

    const id = parseRequiredId(rawRow.id, "report id");
    const terminalId = parseNullableId(rawRow.terminal_id, "terminal id");
    const stopId = parseNullableId(rawRow.stop_id, "stop id");
    const routeId = parseNullableId(rawRow.route_id, "route id");
    const contextRouteId = parseNullableId(rawRow.context_route_id, "context route id");

    let targetType: AdminMapReportTargetType;
    let targetId: number;

    if (terminalId !== null && stopId === null && routeId === null) {
      targetType = "terminal";
      targetId = terminalId;
    } else if (terminalId === null && stopId !== null && routeId === null) {
      targetType = "stop";
      targetId = stopId;
    } else if (terminalId === null && stopId === null && routeId !== null) {
      targetType = "route";
      targetId = routeId;
    } else {
      throw new Error(`Map report #${id} has an invalid target combination.`);
    }

    if (
      !isNullableDatabaseString(rawRow.reporter_id) ||
      !isNullableDatabaseString(rawRow.description) ||
      !isNullableDatabaseString(rawRow.reviewed_by) ||
      !isNullableDatabaseString(rawRow.reviewed_at) ||
      !isNullableDatabaseString(rawRow.admin_note) ||
      typeof rawRow.reason !== "string" ||
      !isPlainRecord(rawRow.target_snapshot) ||
      (rawRow.status !== "Pending" && rawRow.status !== "Reviewed" && rawRow.status !== "Dismissed") ||
      typeof rawRow.created_at !== "string" ||
      !isValidDateString(rawRow.created_at) ||
      typeof rawRow.updated_at !== "string" ||
      !isValidDateString(rawRow.updated_at) ||
      (rawRow.reviewed_at !== null && !isValidDateString(rawRow.reviewed_at))
    ) {
      throw new Error(`Admin map report #${id} contains invalid data.`);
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

/**
 * Loads current target lifecycle state and action history for one exact report.
 * This must use the authenticated administrator client because the RPC relies
 * on auth.uid() and its database-side administrator check.
 */
export async function getAdminMapReportTargetManagementState(
  client: SupabaseClient,
  reportId: number,
): Promise<AdminMapReportTargetManagementState> {
  if (!Number.isSafeInteger(reportId) || reportId < 1) {
    throw new Error("Invalid map report ID.");
  }

  const { data, error } = await client.rpc(
    "admin_get_map_report_target_management_state",
    { p_report_id: reportId },
  );

  if (error) throw error;

  if (!isPlainRecord(data)) {
    throw new Error("Map report target-management RPC returned an invalid response.");
  }

  const reportIdValue = parseRequiredId(data.reportId, "target-management report ID");
  const reportStatus = parseReportStatus(data.reportStatus);
  const targetType = parseTargetType(data.targetType);
  const targetId = parseRequiredId(data.targetId, "target ID");
  const actionHistory = parseActionHistory(data.actionHistory);

  if (
    reportIdValue !== reportId ||
    (data.targetName !== null && typeof data.targetName !== "string") ||
    typeof data.targetExists !== "boolean" ||
    (data.isArchived !== null && typeof data.isArchived !== "boolean") ||
    (data.availableAction !== null && data.availableAction !== "archive" && data.availableAction !== "reinstate") ||
    typeof data.canConfirm !== "boolean"
  ) {
    throw new Error("Map report target-management RPC returned inconsistent state.");
  }

  const targetName =
    typeof data.targetName === "string" ? data.targetName.trim() || null : null;
  const targetExists = data.targetExists;
  const isArchived = data.isArchived as boolean | null;
  const availableAction = data.availableAction as AdminMapReportTargetAction | null;
  const canConfirm = data.canConfirm;

  if (
    (!targetExists && isArchived !== null) ||
    (targetExists && typeof isArchived !== "boolean") ||
    (availableAction === "archive" && (!targetExists || isArchived !== false)) ||
    (availableAction === "reinstate" && (!targetExists || isArchived !== true)) ||
    (reportStatus !== "Pending" && availableAction !== null) ||
    canConfirm !== (reportStatus === "Pending" && actionHistory.length > 0)
  ) {
    throw new Error("Map report target-management RPC returned an impossible state combination.");
  }

  return {
    reportId: reportIdValue,
    reportStatus,
    targetType,
    targetId,
    targetName,
    targetExists,
    isArchived,
    availableAction,
    canConfirm,
    actionHistory,
  };
}

/**
 * Executes Archive/Re-instate for one exact pending Map Report. The RPC is
 * transactional and writes the action ledger, audit event, and notifications.
 */
export async function applyAdminMapReportTargetAction(
  client: SupabaseClient,
  reportId: number,
  action: AdminMapReportTargetAction,
  adminNote: string,
): Promise<AdminMapReportTargetActionResult> {
  if (!Number.isSafeInteger(reportId) || reportId < 1) {
    throw new Error("Invalid map report ID.");
  }

  if (action !== "archive" && action !== "reinstate") {
    throw new Error("Invalid map report target action.");
  }

  const normalizedAdminNote = adminNote.trim();
  if (!normalizedAdminNote || normalizedAdminNote.length > 2000) {
    throw new Error("A nonblank administrator note of no more than 2000 characters is required.");
  }

  const { data, error } = await client.rpc(
    "admin_apply_map_report_target_action",
    {
      p_report_id: reportId,
      p_action: action,
      p_admin_note: normalizedAdminNote,
    },
  );

  if (error) throw error;

  if (!isPlainRecord(data)) {
    throw new Error("Map report target-action RPC returned an invalid response.");
  }

  const result: AdminMapReportTargetActionResult = {
    actionId: parseRequiredUuid(data.actionId, "target action ID"),
    reportId: parseRequiredId(data.reportId, "target-action report ID"),
    targetType: parseTargetType(data.targetType),
    targetId: parseRequiredId(data.targetId, "target action ID"),
    action: parseTargetAction(data.action),
    performedAt:
      typeof data.performedAt === "string" && isValidDateString(data.performedAt)
        ? data.performedAt
        : (() => {
          throw new Error("Map report target-action RPC returned an invalid timestamp.");
        })(),
    notificationRecipientCount:
      Number.isSafeInteger(data.notificationRecipientCount) &&
        (data.notificationRecipientCount as number) >= 0
        ? (data.notificationRecipientCount as number)
        : (() => {
          throw new Error("Map report target-action RPC returned an invalid notification count.");
        })(),
    canConfirm: true,
  };

  if (
    data.canConfirm !== true ||
    result.reportId !== reportId ||
    result.action !== action
  ) {
    throw new Error("Map report target-action RPC returned an inconsistent result.");
  }

  return result;
}
