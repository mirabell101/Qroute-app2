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

export type MapReportSubmissionErrorCode =
  | "duplicate_pending"
  | "conflict"
  | "not_authorized"
  | "target_unavailable"
  | "invalid_request"
  | "rate_limited"
  | "network"
  | "temporarily_unavailable"
  | "unknown";

/** A safe, user-facing error from the map-report submission flow. */
export class MapReportSubmissionError extends Error {
  readonly code: MapReportSubmissionErrorCode;

  constructor(code: MapReportSubmissionErrorCode, message: string) {
    super(message);
    this.name = "MapReportSubmissionError";
    this.code = code;
  }
}

type SubmitMapReportRpcArgs = {
  p_terminal_id: number | null;
  p_stop_id: number | null;
  p_route_id: number | null;
  p_context_route_id: number | null;
  p_reason: MapReportReason;
  p_description: string | null;
};

type SubmitMapReportRpcError = {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
};

type SubmitMapReportRpcResponse = {
  data: unknown;
  error: SubmitMapReportRpcError | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function requirePositiveSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new MapReportSubmissionError(
      "invalid_request",
      `${label} is invalid. Please refresh the map and try again.`,
    );
  }
}

function getPendingDuplicateTarget(
  error: SubmitMapReportRpcError,
): MapReportTargetType | null {
  const searchableText = [error.message, error.details]
    .filter((value): value is string => typeof value === "string")
    .join(" ");

  const constraintName = searchableText.match(
    /(?:unique\s+)?constraint\s+"([^"]+)"/i,
  )?.[1];

  if (!constraintName) {
    return null;
  }

  const match = constraintName.match(
    /^map_reports_one_pending_per_reporter_(terminal|stop|route)_idx$/i,
  );

  if (!match?.[1]) {
    return null;
  }

  const targetType = match[1].toLowerCase();
  return targetType === "terminal" || targetType === "stop" || targetType === "route"
    ? targetType
    : null;
}

/**
 * Convert Postgres/PostgREST failures into stable messages for the UI.
 * Raw database messages, details, and hints are deliberately never returned
 * to the user because they can expose schema and implementation details.
 */
function toUserFacingSubmissionError(
  error: SubmitMapReportRpcError,
): MapReportSubmissionError {
  const code = typeof error.code === "string" ? error.code.toUpperCase() : "";
  const status = typeof error.status === "number" ? error.status : null;

  const duplicateTarget = getPendingDuplicateTarget(error);
  if (
    duplicateTarget &&
    (code === "23505" || status === 409)
  ) {
    return new MapReportSubmissionError(
      "duplicate_pending",
      `You already have a pending report for this ${duplicateTarget}. You can check its status in My Map Reports. You may submit another report after the existing one has been reviewed or dismissed.`,
    );
  }

  if (code === "23505" || status === 409) {
    return new MapReportSubmissionError(
      "conflict",
      "This report conflicts with an existing submission. Please check My Map Reports before trying again.",
    );
  }

  if (code === "42501" || status === 401 || status === 403) {
    return new MapReportSubmissionError(
      "not_authorized",
      "Your session may have expired, or your account cannot submit map reports. Sign in again and try once more.",
    );
  }

  if (code === "P0002") {
    return new MapReportSubmissionError(
      "target_unavailable",
      "This map item is no longer available for reporting. Refresh the map and try again.",
    );
  }

  if (code === "22023") {
    return new MapReportSubmissionError(
      "invalid_request",
      "Some report details are invalid. Review the selected reason and description, then try again.",
    );
  }

  if (status === 429) {
    return new MapReportSubmissionError(
      "rate_limited",
      "You've reached the recent report submission limit. Please try again later.",
    );
  }

  if (status !== null && status >= 500) {
    return new MapReportSubmissionError(
      "temporarily_unavailable",
      "The report service is temporarily unavailable. Please try again later.",
    );
  }

  return new MapReportSubmissionError(
    "unknown",
    "We couldn't submit your report right now. Please try again. If the problem continues, check My Map Reports before submitting again.",
  );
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
    throw new MapReportSubmissionError(
      "invalid_request",
      "The description must not exceed 2,000 characters.",
    );
  }

  if (input.reason === "other" && description.length === 0) {
    throw new MapReportSubmissionError(
      "invalid_request",
      "Please describe the issue when selecting Other.",
    );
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

  // Bind rpc to the original client. Supabase reads internal client state
  // through its receiver, so a detached method call loses its `this` context.
  const callRpc = supabase.rpc.bind(supabase) as unknown as (
    functionName: "submit_map_report",
    rpcArgs: SubmitMapReportRpcArgs,
  ) => PromiseLike<SubmitMapReportRpcResponse>;

  let response: SubmitMapReportRpcResponse;
  try {
    response = await callRpc("submit_map_report", args);
  } catch {
    throw new MapReportSubmissionError(
      "network",
      "We couldn't connect to the report service. Check your internet connection and try again.",
    );
  }

  const { data, error } = response;
  if (error) {
    throw toUserFacingSubmissionError(error);
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!isRecord(row)) {
    throw new MapReportSubmissionError(
      "unknown",
      "We couldn't verify the report submission. Please check My Map Reports before trying again.",
    );
  }

  const reportId = Number(row.report_id);
  if (!Number.isSafeInteger(reportId) || reportId <= 0) {
    throw new MapReportSubmissionError(
      "unknown",
      "We couldn't verify the report reference. Please check My Map Reports before trying again.",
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
