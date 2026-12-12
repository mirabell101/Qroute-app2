import type { SupabaseClient } from "@supabase/supabase-js";

import {
  isNullableDatabaseString,
  isPlainRecord,
  isValidDateString,
} from "./helpers.ts";

import type {
  AdminMapReportRecord,
  AdminMapReportStatus,
  AdminMapReportTargetAction,
  AdminMapReportTargetType,
} from "./mapReports.ts";

export interface AdminMapReportExportActionHistoryRecord {
  actionId: string;
  mapReportId: number;
  targetType: AdminMapReportTargetType;
  targetId: number;
  action: AdminMapReportTargetAction;
  adminUserId: string;
  adminDisplayName: string;
  adminNote: string;
  performedAt: string;
  notificationRecipientCount: number;
}

const MAP_REPORT_RPC_PAGE_SIZE = 100;
const PROFILE_LOOKUP_BATCH_SIZE = 500;

interface RpcResponse {
  data: unknown;
  error: unknown | null;
}

type MapReportRpcClient = {
  rpc: (
    functionName: string,
    args: Record<string, unknown>,
  ) => Promise<RpcResponse>;
};

function getRpcClient(client: SupabaseClient): MapReportRpcClient {
  // These RPCs may not yet exist in the generated Supabase Database type.
  // Runtime requests still use the supplied authenticated access-token client.
  return client as unknown as MapReportRpcClient;
}

function parseNullableId(value: unknown, fieldLabel: string): number | null {
  if (value === null) return null;

  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[1-9]\d*$/.test(value)
        ? Number(value)
        : NaN;

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`Map report export returned an invalid ${fieldLabel}.`);
  }

  return parsed;
}

function parseRequiredId(value: unknown, fieldLabel: string): number {
  const parsed = parseNullableId(value, fieldLabel);

  if (parsed === null) {
    throw new Error(`Map report export returned a missing ${fieldLabel}.`);
  }

  return parsed;
}

function parseRequiredUuid(value: unknown, fieldLabel: string): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new Error(`Map report export returned an invalid ${fieldLabel}.`);
  }

  return value;
}

function parseTargetType(value: unknown): AdminMapReportTargetType {
  if (value !== "terminal" && value !== "stop" && value !== "route") {
    throw new Error("Map report export returned an invalid target type.");
  }

  return value;
}

function parseReportStatus(value: unknown): AdminMapReportStatus {
  if (value !== "Pending" && value !== "Reviewed" && value !== "Dismissed") {
    throw new Error("Map report export returned an invalid report status.");
  }

  return value;
}

function parseTargetAction(value: unknown): AdminMapReportTargetAction {
  if (value !== "archive" && value !== "reinstate") {
    throw new Error("Map report export returned an invalid target action.");
  }

  return value;
}

async function fetchAllMapReportRpcRows(
  client: SupabaseClient,
): Promise<unknown[]> {
  const rpcClient = getRpcClient(client);
  const rows: unknown[] = [];

  for (let offset = 0; ; offset += MAP_REPORT_RPC_PAGE_SIZE) {
    const { data, error } = await rpcClient.rpc("admin_list_map_reports", {
      p_status: null,
      p_limit: MAP_REPORT_RPC_PAGE_SIZE,
      p_offset: offset,
    });

    if (error) throw error;

    if (!Array.isArray(data)) {
      throw new Error("Map report export RPC returned an invalid page.");
    }

    rows.push(...data);

    if (data.length < MAP_REPORT_RPC_PAGE_SIZE) break;

    if (offset > Number.MAX_SAFE_INTEGER - MAP_REPORT_RPC_PAGE_SIZE) {
      throw new Error("Map report export exceeded the supported pagination range.");
    }
  }

  return rows;
}

async function parseMapReportRows(
  client: SupabaseClient,
  rawRows: unknown[],
): Promise<AdminMapReportRecord[]> {
  const reporterIds = new Set<string>();

  for (const rawRow of rawRows) {
    if (!isPlainRecord(rawRow)) {
      throw new Error("Map report export contains an invalid report record.");
    }

    if (!isNullableDatabaseString(rawRow.reporter_id)) {
      throw new Error("Map report export contains an invalid reporter ID.");
    }

    if (rawRow.reporter_id) reporterIds.add(rawRow.reporter_id);
  }

  // Resolve only display_name. Usernames are intentionally not selected.
  const displayNamesByReporterId = new Map<string, string | null>();
  const uniqueReporterIds = [...reporterIds];

  for (
    let start = 0;
    start < uniqueReporterIds.length;
    start += PROFILE_LOOKUP_BATCH_SIZE
  ) {
    const batch = uniqueReporterIds.slice(start, start + PROFILE_LOOKUP_BATCH_SIZE);
    const { data, error } = await client
      .from("profiles")
      .select("id, display_name")
      .in("id", batch);

    if (error) throw error;

    if (!Array.isArray(data)) {
      throw new Error("Map report export returned an invalid profile lookup result.");
    }

    for (const rawProfile of data) {
      if (
        !isPlainRecord(rawProfile) ||
        typeof rawProfile.id !== "string" ||
        !isNullableDatabaseString(rawProfile.display_name)
      ) {
        throw new Error("Map report export returned an invalid reporter profile.");
      }

      displayNamesByReporterId.set(
        rawProfile.id,
        rawProfile.display_name?.trim() || null,
      );
    }
  }

  return rawRows.map((rawRow: unknown) => {
    if (!isPlainRecord(rawRow)) {
      throw new Error("Map report export contains an invalid report record.");
    }

    const id = parseRequiredId(rawRow.id, "report ID");
    const terminalId = parseNullableId(rawRow.terminal_id, "terminal ID");
    const stopId = parseNullableId(rawRow.stop_id, "stop ID");
    const routeId = parseNullableId(rawRow.route_id, "route ID");
    const contextRouteId = parseNullableId(rawRow.context_route_id, "context route ID");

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
      typeof rawRow.created_at !== "string" ||
      !isValidDateString(rawRow.created_at) ||
      typeof rawRow.updated_at !== "string" ||
      !isValidDateString(rawRow.updated_at) ||
      (rawRow.reviewed_at !== null && !isValidDateString(rawRow.reviewed_at))
    ) {
      throw new Error(`Map report #${id} contains invalid data.`);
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
      status: parseReportStatus(rawRow.status),
      reviewedBy: rawRow.reviewed_by,
      reviewedAt: rawRow.reviewed_at,
      adminNote: rawRow.admin_note,
      createdAt: rawRow.created_at,
      updatedAt: rawRow.updated_at,
    };
  });
}

/**
 * Loads every Map Report through the existing administrator-validated RPC.
 * Must receive the verified administrator's access-token Supabase client,
 * because admin_list_map_reports checks auth.uid() inside PostgreSQL.
 */
export async function getAdminMapReportsForExport(
  client: SupabaseClient,
): Promise<AdminMapReportRecord[]> {
  const rawRows = await fetchAllMapReportRpcRows(client);
  return parseMapReportRows(client, rawRows);
}

/**
 * Loads the private Archive/Re-instate action ledger through its dedicated
 * read-only administrator RPC. The private schema/table is never queried
 * directly by this application service.
 */
export async function getAdminMapReportActionHistoryForExport(
  client: SupabaseClient,
): Promise<AdminMapReportExportActionHistoryRecord[]> {
  const rpcClient = getRpcClient(client);
  const results: AdminMapReportExportActionHistoryRecord[] = [];

  for (let offset = 0; ; offset += MAP_REPORT_RPC_PAGE_SIZE) {
    const { data, error } = await rpcClient.rpc(
      "admin_list_map_report_action_history",
      {
        p_limit: MAP_REPORT_RPC_PAGE_SIZE,
        p_offset: offset,
      },
    );

    if (error) throw error;

    if (!Array.isArray(data)) {
      throw new Error("Map report action-history RPC returned an invalid page.");
    }

    for (const rawRow of data) {
      if (!isPlainRecord(rawRow)) {
        throw new Error("Map report action-history RPC returned an invalid record.");
      }

      const actionId = parseRequiredUuid(rawRow.action_id, "action ID");
      const mapReportId = parseRequiredId(rawRow.map_report_id, "Map Report ID");
      const targetType = parseTargetType(rawRow.target_type);
      const targetId = parseRequiredId(rawRow.target_id, "action target ID");
      const action = parseTargetAction(rawRow.action);
      const adminUserId = parseRequiredUuid(rawRow.admin_user_id, "administrator ID");

      if (
        typeof rawRow.admin_display_name_snapshot !== "string" ||
        !rawRow.admin_display_name_snapshot.trim() ||
        typeof rawRow.admin_note !== "string" ||
        !rawRow.admin_note.trim() ||
        rawRow.admin_note.length > 2000 ||
        typeof rawRow.performed_at !== "string" ||
        !isValidDateString(rawRow.performed_at) ||
        !Number.isSafeInteger(rawRow.notification_recipient_count) ||
        (rawRow.notification_recipient_count as number) < 0
      ) {
        throw new Error(`Map report action ${actionId} contains invalid data.`);
      }

      results.push({
        actionId,
        mapReportId,
        targetType,
        targetId,
        action,
        adminUserId,
        adminDisplayName: rawRow.admin_display_name_snapshot.trim(),
        adminNote: rawRow.admin_note,
        performedAt: rawRow.performed_at,
        notificationRecipientCount: rawRow.notification_recipient_count as number,
      });
    }

    if (data.length < MAP_REPORT_RPC_PAGE_SIZE) break;

    if (offset > Number.MAX_SAFE_INTEGER - MAP_REPORT_RPC_PAGE_SIZE) {
      throw new Error("Map report action-history export exceeded the supported pagination range.");
    }
  }

  return results;
}
