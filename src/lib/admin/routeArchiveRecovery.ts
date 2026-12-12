
import { requestRouteManagement } from "./request";
import { isPositiveInteger, isRecord } from "./validation";

// ============================================================
// ROUTE ARCHIVE RECOVERY
// ============================================================

export type AdminRouteArchiveRecoveryStatusKey =
  | "legacy_archive"
  | "already_restored_untracked"
  | "already_restored_needs_review"
  | "route_state_changed"
  | "route_changed"
  | "locations_need_review"
  | "ready";

export interface AdminRouteArchiveRecoveryStatus {
  routeId: number;
  archiveOperationId: string | null;
  archivedAt: string | null;
  canReinstate: boolean;
  canReconcile: boolean;
  recoveryStatus: AdminRouteArchiveRecoveryStatusKey;
  reason: string;
  locationSnapshotCount: number;
  changedLocationCount: number;
  missingLocationCount: number;
  changedFromOriginalCount: number;
  missingFromOriginalCount: number;
}

export interface AdminRouteReinstatementResult {
  routeId: number;
  archiveOperationId: string;
  status: "reinstated";
  restoredLocationCount: number;
  skippedChangedLocationCount: number;
  missingLocationCount: number;
  reinstatedAt: string;
}

export interface AdminRouteArchiveReconciliationResult {
  routeId: number;
  archiveOperationId: string;
  status: "reconciled";
  recordsChanged: false;
  locationSnapshotCount: number;
  reconciledAt: string;
}

// ============================================================
// STANDALONE STOP / TERMINAL ARCHIVE RECOVERY
// ============================================================

export type AdminStandaloneLocationEntityType = "stop" | "terminal";

export type AdminStandaloneLocationArchiveRecoveryStatusKey =
  | "missing"
  | "ready"
  | "already_restored"
  | "changed";

export interface AdminStandaloneLocationLinkedRoute {
  id: number;
  name: string;
}

export interface AdminStandaloneLocationArchiveRecoveryStatus {
  archiveOperationId: string;
  entityType: AdminStandaloneLocationEntityType;
  entityId: number;
  entityName: string;
  archivedAt: string;
  canRestore: boolean;
  canReconcile: boolean;
  recoveryStatus: AdminStandaloneLocationArchiveRecoveryStatusKey;
  reason: string;
  linkedRouteCount: number;
  linkedRoutes: AdminStandaloneLocationLinkedRoute[];
}

export interface AdminStandaloneLocationReinstatementResult {
  id: number;
  entityType: AdminStandaloneLocationEntityType;
  archiveOperationId: string;
  status: "reinstated" | "reconciled";
  recordsChanged: boolean;
  reinstatedAt: string;
}

// ============================================================
// COMBINED ARCHIVE RECOVERY DATA
// ============================================================

/**
 * Both arrays are returned by the same admin-only
 * GET /archive-recovery endpoint.
 *
 * Route and standalone-location recovery remain separate operation types.
 * This combined contract allows the Archived interface to load both together.
 */
export interface AdminArchiveRecoveryStatuses {
  routes: AdminRouteArchiveRecoveryStatus[];
  standaloneLocations: AdminStandaloneLocationArchiveRecoveryStatus[];
}

// ============================================================
// SHARED VALIDATION HELPERS
// ============================================================

function isNullableString(
  value: unknown,
): value is string | null {
  return value === null || typeof value === "string";
}

function isNonNegativeInteger(
  value: unknown,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

function isValidTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    Number.isFinite(Date.parse(value))
  );
}

// ============================================================
// ROUTE RECOVERY VALIDATORS
// ============================================================

function isArchiveRecoveryStatus(
  value: unknown,
): value is AdminRouteArchiveRecoveryStatus {
  return (
    isRecord(value) &&
    isPositiveInteger(value.routeId) &&
    isNullableString(value.archiveOperationId) &&
    isNullableString(value.archivedAt) &&
    typeof value.canReinstate === "boolean" &&
    typeof value.canReconcile === "boolean" &&
    [
      "legacy_archive",
      "already_restored_untracked",
      "already_restored_needs_review",
      "route_state_changed",
      "route_changed",
      "locations_need_review",
      "ready",
    ].includes(String(value.recoveryStatus)) &&
    typeof value.reason === "string" &&
    isNonNegativeInteger(value.locationSnapshotCount) &&
    isNonNegativeInteger(value.changedLocationCount) &&
    isNonNegativeInteger(value.missingLocationCount) &&
    isNonNegativeInteger(value.changedFromOriginalCount) &&
    isNonNegativeInteger(value.missingFromOriginalCount)
  );
}

function isReconciliationResult(
  value: unknown,
): value is AdminRouteArchiveReconciliationResult {
  return (
    isRecord(value) &&
    isPositiveInteger(value.routeId) &&
    typeof value.archiveOperationId === "string" &&
    value.archiveOperationId.length > 0 &&
    value.status === "reconciled" &&
    value.recordsChanged === false &&
    isNonNegativeInteger(value.locationSnapshotCount) &&
    isValidTimestamp(value.reconciledAt)
  );
}

function isReinstatementResult(
  value: unknown,
): value is AdminRouteReinstatementResult {
  return (
    isRecord(value) &&
    isPositiveInteger(value.routeId) &&
    typeof value.archiveOperationId === "string" &&
    value.archiveOperationId.length > 0 &&
    value.status === "reinstated" &&
    isNonNegativeInteger(value.restoredLocationCount) &&
    isNonNegativeInteger(value.skippedChangedLocationCount) &&
    isNonNegativeInteger(value.missingLocationCount) &&
    isValidTimestamp(value.reinstatedAt)
  );
}

// ============================================================
// STANDALONE LOCATION RECOVERY VALIDATORS
// ============================================================

function isStandaloneLocationLinkedRoute(
  value: unknown,
): value is AdminStandaloneLocationLinkedRoute {
  return (
    isRecord(value) &&
    isPositiveInteger(value.id) &&
    typeof value.name === "string"
  );
}

function isStandaloneLocationArchiveRecoveryStatus(
  value: unknown,
): value is AdminStandaloneLocationArchiveRecoveryStatus {
  return (
    isRecord(value) &&
    typeof value.archiveOperationId === "string" &&
    value.archiveOperationId.length > 0 &&
    (
      value.entityType === "stop" ||
      value.entityType === "terminal"
    ) &&
    isPositiveInteger(value.entityId) &&
    typeof value.entityName === "string" &&
    value.entityName.length > 0 &&
    isValidTimestamp(value.archivedAt) &&
    typeof value.canRestore === "boolean" &&
    typeof value.canReconcile === "boolean" &&
    [
      "missing",
      "ready",
      "already_restored",
      "changed",
    ].includes(String(value.recoveryStatus)) &&
    typeof value.reason === "string" &&
    isNonNegativeInteger(value.linkedRouteCount) &&
    Array.isArray(value.linkedRoutes) &&
    value.linkedRoutes.every(isStandaloneLocationLinkedRoute)
  );
}

function isStandaloneLocationReinstatementResult(
  value: unknown,
): value is AdminStandaloneLocationReinstatementResult {
  return (
    isRecord(value) &&
    isPositiveInteger(value.id) &&
    (
      value.entityType === "stop" ||
      value.entityType === "terminal"
    ) &&
    typeof value.archiveOperationId === "string" &&
    value.archiveOperationId.length > 0 &&
    (
      value.status === "reinstated" ||
      value.status === "reconciled"
    ) &&
    typeof value.recordsChanged === "boolean" &&
    isValidTimestamp(value.reinstatedAt)
  );
}

// ============================================================
// ARCHIVE RECOVERY STATUS LOADERS
// ============================================================

/**
 * Loads safe, admin-only route archive recovery summaries.
 *
 * Kept as a route-only loader for compatibility with existing consumers.
 * Raw archive snapshots remain inside route_management_internal.
 */
export async function getRouteArchiveRecoveryStatuses(
  expectedUserId: string,
): Promise<AdminRouteArchiveRecoveryStatus[]> {
  const payload = await requestRouteManagement(
    "/archive-recovery",
    expectedUserId,
  );

  if (
    !Array.isArray(payload.recovery) ||
    !payload.recovery.every(isArchiveRecoveryStatus)
  ) {
    throw new Error(
      "Route Management returned invalid route archive recovery status.",
    );
  }

  return payload.recovery as AdminRouteArchiveRecoveryStatus[];
}

/**
 * Loads safe, admin-only standalone stop and terminal recovery summaries.
 *
 * linkedRoutes contains the routes currently associated with the location.
 * This is important because standalone location archival affects the point
 * globally, including routes that share it.
 */
export async function getStandaloneLocationArchiveRecoveryStatuses(
  expectedUserId: string,
): Promise<AdminStandaloneLocationArchiveRecoveryStatus[]> {
  const payload = await requestRouteManagement(
    "/archive-recovery",
    expectedUserId,
  );

  if (
    !Array.isArray(payload.standaloneLocationRecovery) ||
    !payload.standaloneLocationRecovery.every(
      isStandaloneLocationArchiveRecoveryStatus,
    )
  ) {
    throw new Error(
      "Route Management returned invalid standalone location archive recovery status.",
    );
  }

  return payload.standaloneLocationRecovery as
    AdminStandaloneLocationArchiveRecoveryStatus[];
}

/**
 * Loads route and standalone-location recovery data in one request.
 *
 * This is the preferred loader for the Route Management Archived interface.
 * It avoids making separate requests for the two recovery types.
 */
export async function getArchiveRecoveryStatuses(
  expectedUserId: string,
): Promise<AdminArchiveRecoveryStatuses> {
  const payload = await requestRouteManagement(
    "/archive-recovery",
    expectedUserId,
  );

  if (
    !Array.isArray(payload.recovery) ||
    !payload.recovery.every(isArchiveRecoveryStatus)
  ) {
    throw new Error(
      "Route Management returned invalid route archive recovery status.",
    );
  }

  if (
    !Array.isArray(payload.standaloneLocationRecovery) ||
    !payload.standaloneLocationRecovery.every(
      isStandaloneLocationArchiveRecoveryStatus,
    )
  ) {
    throw new Error(
      "Route Management returned invalid standalone location archive recovery status.",
    );
  }

  return {
    routes: payload.recovery as AdminRouteArchiveRecoveryStatus[],
    standaloneLocations:
      payload.standaloneLocationRecovery as
        AdminStandaloneLocationArchiveRecoveryStatus[],
  };
}

// ============================================================
// ROUTE REINSTATEMENT
// ============================================================

/**
 * Restores one tracked archived route.
 *
 * The database performs the authoritative snapshot comparison and skips
 * any locations that changed after archiving.
 */
export async function reinstateArchivedRoute(
  expectedUserId: string,
  routeId: number,
): Promise<AdminRouteReinstatementResult> {
  if (!isPositiveInteger(routeId)) {
    throw new Error("A valid route ID is required.");
  }

  const payload = await requestRouteManagement(
    `/records/route/${routeId}/reinstate`,
    expectedUserId,
    { method: "POST" },
  );

  if (!isReinstatementResult(payload.result)) {
    throw new Error(
      "Route Management returned an invalid reinstatement result.",
    );
  }

  return payload.result;
}

/**
 * Closes a stale route archive operation only when the live route and every
 * snapshotted location exactly match their original full-row snapshots.
 *
 * The RPC changes recovery metadata only; it does not update public records.
 */
export async function reconcileRestoredRouteArchive(
  expectedUserId: string,
  routeId: number,
): Promise<AdminRouteArchiveReconciliationResult> {
  if (!isPositiveInteger(routeId)) {
    throw new Error("A valid route ID is required.");
  }

  const payload = await requestRouteManagement(
    `/records/route/${routeId}/reconcile-archive`,
    expectedUserId,
    { method: "POST" },
  );

  if (!isReconciliationResult(payload.result)) {
    throw new Error(
      "Route Management returned an invalid archive reconciliation result.",
    );
  }

  return payload.result;
}

// ============================================================
// STANDALONE STOP / TERMINAL REINSTATEMENT
// ============================================================

/**
 * Restores one independently archived stop or terminal.
 *
 * The database performs the authoritative full-row comparison:
 * - archived-row match: restores lifecycle fields only;
 * - original-row match: reconciles recovery metadata without changing the row;
 * - changed or missing row: rejects automatic recovery.
 *
 * This does not reinstate a location that belongs to a route archive operation.
 */
export async function reinstateStandaloneLocation(
  expectedUserId: string,
  entityType: AdminStandaloneLocationEntityType,
  entityId: number,
): Promise<AdminStandaloneLocationReinstatementResult> {
  if (entityType !== "stop" && entityType !== "terminal") {
    throw new Error(
      "Only standalone stops and terminals can be reinstated through this action.",
    );
  }

  if (!isPositiveInteger(entityId)) {
    throw new Error("A valid location ID is required.");
  }

  const payload = await requestRouteManagement(
    `/records/${entityType}/${entityId}/reinstate`,
    expectedUserId,
    { method: "POST" },
  );

  const result = payload.result;

  if (
    !isStandaloneLocationReinstatementResult(result) ||
    result.id !== entityId ||
    result.entityType !== entityType
  ) {
    throw new Error(
      "Route Management returned an invalid standalone location reinstatement result.",
    );
  }

  return result;
}
