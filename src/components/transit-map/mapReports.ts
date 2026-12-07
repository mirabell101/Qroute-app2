import { supabase } from "@/lib/supabase";

export type MapReportTargetType = "terminal" | "stop" | "route";

export type MapReportReason =
  | "incorrect_location"
  | "incorrect_name"
  | "duplicate_terminal"
  | "inactive_terminal"
  | "accessibility_issue"
  | "duplicate_stop"
  | "incorrect_stop_type"
  | "inactive_stop"
  | "incorrect_path"
  | "incorrect_origin_destination"
  | "incorrect_stop_sequence"
  | "incorrect_details"
  | "duplicate_route"
  | "inactive_route"
  | "other";

export type MapReportReasonOption = {
  value: MapReportReason;
  label: string;
};

export const MAP_REPORT_REASON_OPTIONS: Record<
  MapReportTargetType,
  MapReportReasonOption[]
> = {
  terminal: [
    { value: "incorrect_location", label: "Incorrect location" },
    { value: "incorrect_name", label: "Incorrect name" },
    { value: "duplicate_terminal", label: "Duplicate terminal" },
    { value: "inactive_terminal", label: "Inactive terminal" },
    { value: "accessibility_issue", label: "Accessibility issue" },
    { value: "other", label: "Other" },
  ],
  stop: [
    { value: "incorrect_location", label: "Incorrect location" },
    { value: "incorrect_name", label: "Incorrect name" },
    { value: "duplicate_stop", label: "Duplicate stop" },
    { value: "incorrect_stop_type", label: "Incorrect stop type" },
    { value: "inactive_stop", label: "Inactive stop" },
    { value: "accessibility_issue", label: "Accessibility issue" },
    { value: "other", label: "Other" },
  ],
  route: [
    { value: "incorrect_path", label: "Incorrect route path" },
    {
      value: "incorrect_origin_destination",
      label: "Incorrect origin or destination",
    },
    {
      value: "incorrect_stop_sequence",
      label: "Incorrect stop sequence",
    },
    { value: "incorrect_details", label: "Incorrect route details" },
    { value: "duplicate_route", label: "Duplicate route" },
    { value: "inactive_route", label: "Inactive route" },
    { value: "other", label: "Other" },
  ],
};

export type MapReportDialogTarget = {
  targetType: MapReportTargetType;
  targetId: number;
  targetName: string;
  contextRouteId?: number | null;
};

export type SubmitMapReportInput = MapReportDialogTarget & {
  reason: MapReportReason;
  description?: string;
};

export type MapReportSubmissionResult = {
  reportId: number;
  status: string;
  submittedAt: string | null;
};

type SubmitMapReportRpcArgs = {
  p_terminal_id: number | null;
  p_stop_id: number | null;
  p_route_id: number | null;
  p_context_route_id: number | null;
  p_reason: MapReportReason;
  p_description: string | null;
};

type SubmitMapReportRpcResponse = {
  data: unknown;
  error: { message: string } | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function requirePositiveSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} is invalid.`);
  }
}

/**
 * Submits a passenger map report through the authenticated Supabase RPC.
 * The database remains responsible for role checks, public-target checks,
 * duplicate-pending checks, and the rolling submission limit.
 */
export async function submitMapReport(
  input: SubmitMapReportInput,
): Promise<MapReportSubmissionResult> {
  requirePositiveSafeInteger(input.targetId, "The report target");

  const description = input.description?.trim() ?? "";
  if (description.length > 2000) {
    throw new Error("The description must not exceed 2,000 characters.");
  }

  if (input.reason === "other" && description.length === 0) {
    throw new Error("Please describe the issue when selecting Other.");
  }

  let contextRouteId: number | null = null;
  if (
    input.targetType !== "route" &&
    input.contextRouteId !== undefined &&
    input.contextRouteId !== null
  ) {
    requirePositiveSafeInteger(input.contextRouteId, "The context route");
    contextRouteId = input.contextRouteId;
  }

  const args: SubmitMapReportRpcArgs = {
    p_terminal_id:
      input.targetType === "terminal" ? input.targetId : null,
    p_stop_id: input.targetType === "stop" ? input.targetId : null,
    p_route_id: input.targetType === "route" ? input.targetId : null,
    p_context_route_id: contextRouteId,
    p_reason: input.reason,
    p_description: description.length > 0 ? description : null,
  };

  // The generated Supabase Database type may not yet include this deployed
  // RPC. Keep the narrow cast, but bind rpc to the original client: the
  // Supabase RPC implementation reads client state (including `rest`) from
  // its `this` context. Calling a detached rpc function loses that context.
  const callRpc = supabase.rpc.bind(supabase) as unknown as (
    functionName: "submit_map_report",
    rpcArgs: SubmitMapReportRpcArgs,
  ) => PromiseLike<SubmitMapReportRpcResponse>;

  const { data, error } = await callRpc("submit_map_report", args);

  if (error) {
    throw new Error(error.message || "Unable to submit this map report.");
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!isRecord(row)) {
    throw new Error(
      "The report response could not be read. Please check your submitted reports before trying again.",
    );
  }

  const reportId = Number(row.report_id);
  if (!Number.isSafeInteger(reportId) || reportId <= 0) {
    throw new Error(
      "The report may have been submitted, but its reference number was not returned. Please check your submitted reports before trying again.",
    );
  }

  return {
    reportId,
    status:
      typeof row.report_status === "string"
        ? row.report_status
        : "pending",
    submittedAt:
      typeof row.submitted_at === "string" ? row.submitted_at : null,
  };
}
