import type {
  AdminMapReportRecord,
  AdminMapReportStatus,
  AdminMapReportTargetAction,
  AdminMapReportTargetActionHistoryRecord,
  AdminMapReportTargetActionResult,
  AdminMapReportTargetManagementState,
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

function isPositiveSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function isNonNegativeSafeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isNullablePositiveSafeInteger(
  value: unknown,
): value is number | null {
  return value === null || isPositiveSafeInteger(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  );
}

function isValidDateString(value: unknown): value is string {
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

function isAdminMapReportStatus(
  value: unknown,
): value is AdminMapReportStatus {
  return (
    value === "Pending" ||
    value === "Reviewed" ||
    value === "Dismissed"
  );
}

function isAdminMapReportTargetType(
  value: unknown,
): value is AdminMapReportTargetType {
  return value === "terminal" || value === "stop" || value === "route";
}

export function isAdminMapReportTargetAction(
  value: unknown,
): value is AdminMapReportTargetAction {
  // Map Reports Target Management supports only Archive and Re-instate.
  // Do not add user restriction actions or Community Report actions here.
  return value === "archive" || value === "reinstate";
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
    !isAdminMapReportStatus(status) ||
    !isNullableString(reviewedBy) ||
    !isNullableDateString(reviewedAt) ||
    !isNullableString(adminNote) ||
    !isValidDateString(createdAt) ||
    !isValidDateString(updatedAt)
  ) {
    return false;
  }

  if (!isAdminMapReportTargetType(targetType)) return false;

  const validTargetCombination =
    (
      targetType === "terminal" &&
      terminalId === targetId &&
      stopId === null &&
      routeId === null
    ) ||
    (
      targetType === "stop" &&
      terminalId === null &&
      stopId === targetId &&
      routeId === null
    ) ||
    (
      targetType === "route" &&
      terminalId === null &&
      stopId === null &&
      routeId === targetId
    );

  return validTargetCombination;
}

export function isAdminMapReportTargetActionHistoryRecord(
  value: unknown,
): value is AdminMapReportTargetActionHistoryRecord {
  if (!isPlainRecord(value)) return false;

  return (
    isValidUuid(value.actionId) &&
    isAdminMapReportTargetAction(value.action) &&
    isValidUuid(value.adminUserId) &&
    isNonEmptyString(value.adminDisplayName) &&
    typeof value.adminNote === "string" &&
    value.adminNote.trim().length > 0 &&
    value.adminNote.length <= 2000 &&
    isValidDateString(value.performedAt) &&
    isNonNegativeSafeInteger(value.notificationRecipientCount)
  );
}

export function isAdminMapReportTargetManagementState(
  value: unknown,
): value is AdminMapReportTargetManagementState {
  if (!isPlainRecord(value)) return false;

  const {
    reportId,
    reportStatus,
    targetType,
    targetId,
    targetName,
    targetExists,
    isArchived,
    availableAction,
    canConfirm,
    actionHistory,
  } = value;

  if (
    !isPositiveSafeInteger(reportId) ||
    !isAdminMapReportStatus(reportStatus) ||
    !isAdminMapReportTargetType(targetType) ||
    !isPositiveSafeInteger(targetId) ||
    !isNullableString(targetName) ||
    typeof targetExists !== "boolean" ||
    (isArchived !== null && typeof isArchived !== "boolean") ||
    (
      availableAction !== null &&
      !isAdminMapReportTargetAction(availableAction)
    ) ||
    typeof canConfirm !== "boolean" ||
    !Array.isArray(actionHistory) ||
    !actionHistory.every(isAdminMapReportTargetActionHistoryRecord)
  ) {
    return false;
  }

  const typedActionHistory =
    actionHistory as AdminMapReportTargetActionHistoryRecord[];

  // A missing target has no lifecycle state and cannot offer an action.
  if (!targetExists && isArchived !== null) return false;

  // An existing target must explicitly be active or archived.
  if (targetExists && typeof isArchived !== "boolean") return false;

  // The only action offered for an active target is Archive.
  if (
    availableAction === "archive" &&
    (!targetExists || isArchived !== false)
  ) {
    return false;
  }

  // Re-instate is valid only for an archived target whose database recovery
  // checks have allowed the action to be exposed.
  if (
    availableAction === "reinstate" &&
    (!targetExists || isArchived !== true)
  ) {
    return false;
  }

  // A non-pending report cannot offer another target action.
  if (reportStatus !== "Pending" && availableAction !== null) return false;

  // Confirm is enabled exactly when this Pending report has a successful
  // report-linked target action. Other reports for the same target do not count.
  if (
    canConfirm !==
    (reportStatus === "Pending" && typedActionHistory.length > 0)
  ) {
    return false;
  }

  return true;
}

export function isAdminMapReportTargetActionResult(
  value: unknown,
): value is AdminMapReportTargetActionResult {
  if (!isPlainRecord(value)) return false;

  return (
    isValidUuid(value.actionId) &&
    isPositiveSafeInteger(value.reportId) &&
    isAdminMapReportTargetType(value.targetType) &&
    isPositiveSafeInteger(value.targetId) &&
    isAdminMapReportTargetAction(value.action) &&
    isValidDateString(value.performedAt) &&
    isNonNegativeSafeInteger(value.notificationRecipientCount) &&
    value.canConfirm === true
  );
}
