import { supabase } from "@/lib/supabase";

export type MyMapReportTargetType = "terminal" | "stop" | "route";
export type MyMapReportStatus = "Pending" | "Reviewed" | "Dismissed";

export interface MyMapReport {
  id: number;
  targetType: MyMapReportTargetType;
  targetId: number;
  targetName: string;
  reason: string;
  description: string | null;
  status: MyMapReportStatus;
  contextRouteId: number | null;
  createdAt: string;
  reviewedAt: string | null;
}

type GetMyMapReportsRpcResponse = {
  data: unknown;
  error: { message: string } | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePositiveId(value: unknown, label: string): number {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && /^[1-9]\d*$/.test(value)
        ? Number(value)
        : NaN;

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`My Map Reports returned an invalid ${label}.`);
  }

  return parsed;
}

function parseNullableId(value: unknown, label: string): number | null {
  return value === null ? null : parsePositiveId(value, label);
}

function parseNullableString(value: unknown, label: string): string | null {
  if (value === null) return null;

  if (typeof value !== "string") {
    throw new Error(`My Map Reports returned an invalid ${label}.`);
  }

  return value;
}

function parseDate(value: unknown, label: string): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new Error(`My Map Reports returned an invalid ${label}.`);
  }

  return value;
}

function parseNullableDate(value: unknown, label: string): string | null {
  return value === null ? null : parseDate(value, label);
}

function parseStatus(value: unknown): MyMapReportStatus {
  if (value !== "Pending" && value !== "Reviewed" && value !== "Dismissed") {
    throw new Error("My Map Reports returned an unsupported report status.");
  }

  return value;
}

function parseTargetType(value: unknown): MyMapReportTargetType {
  if (value !== "terminal" && value !== "stop" && value !== "route") {
    throw new Error("My Map Reports returned an unsupported target type.");
  }

  return value;
}

function parseMyMapReport(value: unknown, index: number): MyMapReport {
  if (!isRecord(value)) {
    throw new Error(`My Map Reports record ${index + 1} is invalid.`);
  }

  const terminalId = parseNullableId(value.terminal_id, "terminal ID");
  const stopId = parseNullableId(value.stop_id, "stop ID");
  const routeId = parseNullableId(value.route_id, "route ID");
  const targets: Array<{
    type: MyMapReportTargetType;
    id: number;
  }> = [];

  if (terminalId !== null) targets.push({ type: "terminal", id: terminalId });
  if (stopId !== null) targets.push({ type: "stop", id: stopId });
  if (routeId !== null) targets.push({ type: "route", id: routeId });

  if (targets.length !== 1) {
    throw new Error(`My Map Reports record ${index + 1} has an invalid target.`);
  }

  const target = targets[0];
  if (!target) {
    throw new Error(`My Map Reports record ${index + 1} has no target.`);
  }

  const targetSnapshot = value.target_snapshot;
  if (!isRecord(targetSnapshot)) {
    throw new Error(`My Map Reports record ${index + 1} has an invalid target snapshot.`);
  }

  const snapshotType = parseTargetType(targetSnapshot.target_type);
  if (snapshotType !== target.type) {
    throw new Error(`My Map Reports record ${index + 1} has mismatched target details.`);
  }

  const snapshotId = parsePositiveId(targetSnapshot.id, "snapshot target ID");
  if (snapshotId !== target.id) {
    throw new Error(`My Map Reports record ${index + 1} has mismatched target IDs.`);
  }

  const targetName =
    typeof targetSnapshot.name === "string" && targetSnapshot.name.trim()
      ? targetSnapshot.name.trim()
      : `${target.type === "terminal" ? "Terminal" : target.type === "stop" ? "Stop" : "Route"} #${target.id}`;

  if (typeof value.reason !== "string" || !value.reason.trim()) {
    throw new Error(`My Map Reports record ${index + 1} has an invalid reason.`);
  }

  return {
    id: parsePositiveId(value.id, "report ID"),
    targetType: target.type,
    targetId: target.id,
    targetName,
    reason: value.reason,
    description: parseNullableString(value.description, "description"),
    status: parseStatus(value.status),
    contextRouteId: parseNullableId(value.context_route_id, "context route ID"),
    createdAt: parseDate(value.created_at, "submission date"),
    reviewedAt: parseNullableDate(value.reviewed_at, "review date"),
  };
}

/**
 * Retrieves only the signed-in user's Map Reports.
 *
 * The database function takes no user ID argument. It derives the owner from
 * auth.uid(), so the browser cannot request another user's report history.
 */
export async function getMyMapReports(
  expectedUserId: string,
): Promise<MyMapReport[]> {
  if (!expectedUserId.trim()) {
    throw new Error("Sign in to view your Map Reports.");
  }

  // Keep the RPC method attached to its Supabase client. The client method
  // uses its receiver internally and must not be invoked as a detached function.
  const callRpc = supabase.rpc.bind(supabase) as unknown as (
    functionName: "get_my_map_reports",
  ) => PromiseLike<GetMyMapReportsRpcResponse>;

  const { data, error } = await callRpc("get_my_map_reports");

  if (error) {
    throw new Error(error.message || "Unable to load your Map Reports.");
  }

  if (!Array.isArray(data)) {
    throw new Error("The Map Reports response could not be read.");
  }

  return data.map((row, index) => parseMyMapReport(row, index));
}
