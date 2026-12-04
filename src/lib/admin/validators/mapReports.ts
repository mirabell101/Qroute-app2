
import type {
  AdminMapReportRecord,
  AdminMapReportTargetType,
} from "../types";

function isPlainRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isPositiveSafeInteger(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function isNullablePositiveSafeInteger(
  value: unknown,
): value is number | null {
  return value === null || isPositiveSafeInteger(value);
}

function isNullableString(
  value: unknown,
): value is string | null {
  return value === null || typeof value === "string";
}

function isValidDateString(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function isNullableDateString(
  value: unknown,
): value is string | null {
  return value === null || isValidDateString(value);
}

export function isAdminMapReportRecord(
  value: unknown,
): value is AdminMapReportRecord {
  if (!isPlainRecord(value)) return false;

  const {
    id,
    reporterId,
    targetType,
    targetId,
    terminalId,
    stopId,
    routeId,
    contextRouteId,
    reason,
    description,
    targetSnapshot,
    status,
    reviewedBy,
    reviewedAt,
    adminNote,
    createdAt,
    updatedAt,
  } = value;

  if (
    !isPositiveSafeInteger(id) ||
    !isNullableString(reporterId) ||
    !isPositiveSafeInteger(targetId) ||
    !isNullablePositiveSafeInteger(terminalId) ||
    !isNullablePositiveSafeInteger(stopId) ||
    !isNullablePositiveSafeInteger(routeId) ||
    !isNullablePositiveSafeInteger(contextRouteId) ||
    typeof reason !== "string" ||
    !isNullableString(description) ||
    !isPlainRecord(targetSnapshot) ||
    (
      status !== "Pending" &&
      status !== "Reviewed" &&
      status !== "Dismissed"
    ) ||
    !isNullableString(reviewedBy) ||
    !isNullableDateString(reviewedAt) ||
    !isNullableString(adminNote) ||
    !isValidDateString(createdAt) ||
    !isValidDateString(updatedAt)
  ) {
    return false;
  }

  if (
    targetType !== "terminal" &&
    targetType !== "stop" &&
    targetType !== "route"
  ) {
    return false;
  }

  const validTargetType: AdminMapReportTargetType = targetType;

  const validTargetCombination =
    (
      validTargetType === "terminal" &&
      terminalId === targetId &&
      stopId === null &&
      routeId === null
    ) ||
    (
      validTargetType === "stop" &&
      terminalId === null &&
      stopId === targetId &&
      routeId === null
    ) ||
    (
      validTargetType === "route" &&
      terminalId === null &&
      stopId === null &&
      routeId === targetId
    );

  return validTargetCombination;
}
