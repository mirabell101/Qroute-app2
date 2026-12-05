from pathlib import Path
import sys

TARGET = Path("src/pages/admin/route-management/route-management.tsx")

if not TARGET.is_file():
    print(
        f"Could not find {TARGET}. Run this script from your QRoute project root.",
        file=sys.stderr,
    )
    raise SystemExit(1)

source = TARGET.read_text(encoding="utf-8")

if "standaloneLocationArchiveRecoveryByKey" in source:
    print("The standalone archive recovery integration already appears to be applied.")
    raise SystemExit(0)


def replace_once(old: str, new: str, label: str) -> None:
    global source
    count = source.count(old)
    if count != 1:
        raise RuntimeError(
            f"Expected exactly one match for {label}, found {count}. "
            "No changes have been written. Check that this is the route-management.tsx "
            "version supplied in the conversation."
        )
    source = source.replace(old, new, 1)


# 1. Read standalone recovery statuses from the data hook.
replace_once(
    """    archiveRecoveryStatuses,
    archiveRecoveryLoading,
    archiveRecoveryError,
  } = useRouteManagementData({""",
    """    archiveRecoveryStatuses,
    standaloneLocationArchiveRecoveryStatuses,
    archiveRecoveryLoading,
    archiveRecoveryError,
  } = useRouteManagementData({""",
    "data-hook recovery destructuring",
)

# 2. Create an entity-type + ID lookup. Stop 42 and terminal 42 must not collide.
replace_once(
    """  const archiveRecoveryByRouteId = useMemo(
    () => new Map(archiveRecoveryStatuses.map((status) => [status.routeId, status])),
    [archiveRecoveryStatuses],
  );""",
    """  const archiveRecoveryByRouteId = useMemo(
    () => new Map(archiveRecoveryStatuses.map((status) => [status.routeId, status])),
    [archiveRecoveryStatuses],
  );

  const standaloneLocationArchiveRecoveryByKey = useMemo(
    () =>
      new Map(
        standaloneLocationArchiveRecoveryStatuses.map((status) => [
          `${status.entityType}-${status.entityId}`,
          status,
        ]),
      ),
    [standaloneLocationArchiveRecoveryStatuses],
  );""",
    "standalone recovery lookup",
)

# 3. Build current linked-route lists for stop/terminal archive confirmations.
replace_once(
    """    const typeNames = new Map(
      data.transportTypes.map((type) => [
        type.id,
        type.name,
      ]),
    );

    const routeRows: ManagementRow[] =""",
    """    const typeNames = new Map(
      data.transportTypes.map((type) => [
        type.id,
        type.name,
      ]),
    );

    const linkedRoutesByLocation = new Map<
      string,
      { id: number; name: string }[]
    >();

    const addLinkedRoute = (
      key: string,
      route: { id: number; name: string },
    ) => {
      const existing = linkedRoutesByLocation.get(key) ?? [];
      if (!existing.some((item) => item.id === route.id)) {
        existing.push(route);
      }
      linkedRoutesByLocation.set(key, existing);
    };

    for (const route of data.routes) {
      for (const routeStop of route.route_stops) {
        if (routeStop.stop_id !== null) {
          addLinkedRoute(`stop-${routeStop.stop_id}`, {
            id: route.id,
            name: route.name,
          });
        }

        if (routeStop.terminal_id !== null) {
          addLinkedRoute(`terminal-${routeStop.terminal_id}`, {
            id: route.id,
            name: route.name,
          });
        }
      }
    }

    const routeRows: ManagementRow[] =""",
    "linked route lookup",
)

# 4. Attach route/standalone archive ownership to each ManagementRow.
replace_once(
    """        isDeleted: record.is_deleted === true,
        archiveRecovery: archiveRecoveryByRouteId.get(record.id) ?? null,
        record,""",
    """        isDeleted: record.is_deleted === true,
        archiveRecovery: archiveRecoveryByRouteId.get(record.id) ?? null,
        standaloneArchiveRecovery: null,
        linkedRoutes: [],
        record,""",
    "route row recovery fields",
)

stop_terminal_old = """        isDeleted: record.is_deleted === true,
        archiveRecovery: null,
        record,"""
if source.count(stop_terminal_old) != 2:
    raise RuntimeError(
        "Expected exactly two unmodified stop/terminal row objects. No changes have been written."
    )
source = source.replace(
    stop_terminal_old,
    """        isDeleted: record.is_deleted === true,
        archiveRecovery: null,
        standaloneArchiveRecovery:
          standaloneLocationArchiveRecoveryByKey.get(`stop-${record.id}`) ?? null,
        linkedRoutes: linkedRoutesByLocation.get(`stop-${record.id}`) ?? [],
        record,""",
    1,
)
replace_once(
    stop_terminal_old,
    """        isDeleted: record.is_deleted === true,
        archiveRecovery: null,
        standaloneArchiveRecovery:
          standaloneLocationArchiveRecoveryByKey.get(`terminal-${record.id}`) ?? null,
        linkedRoutes: linkedRoutesByLocation.get(`terminal-${record.id}`) ?? [],
        record,""",
    "terminal row recovery fields",
)

replace_once(
    """        isDeleted: false,
        archiveRecovery: null,
        record,""",
    """        isDeleted: false,
        archiveRecovery: null,
        standaloneArchiveRecovery: null,
        linkedRoutes: [],
        record,""",
    "transport type row recovery fields",
)

replace_once(
    """  }, [data, dataOwnerId, userId, archiveRecoveryByRouteId]);""",
    """  }, [
    data,
    dataOwnerId,
    userId,
    archiveRecoveryByRouteId,
    standaloneLocationArchiveRecoveryByKey,
  ]);""",
    "management rows memo dependencies",
)

# 5. Connect new action and recovery-state props to the action hook.
replace_once(
    """    handleArchive,
    handleReinstateRoute,
    handleReconcileRouteArchive,
  } = useRouteManagementActions({
    userId,
    role,
    isAdmin,
    data,
    isMutating,
    setIsMutating,""",
    """    handleArchive,
    handleReinstateRoute,
    handleReconcileRouteArchive,
    handleReinstateStandaloneLocation,
  } = useRouteManagementActions({
    userId,
    role,
    isAdmin,
    data,
    isMutating,
    archiveRecoveryLoading,
    archiveRecoveryError,
    setIsMutating,""",
    "action hook integration",
)

# 6. Add per-row flags in the table renderer.
replace_once(
    """                        const point: AdminTransitPointRecord | null =
                          isTransitPointRecord(row.record)
                            ? row.record
                            : null;

                        return (""",
    """                        const point: AdminTransitPointRecord | null =
                          isTransitPointRecord(row.record)
                            ? row.record
                            : null;

                        const isStandaloneLocation =
                          row.entityType === "stop" ||
                          row.entityType === "terminal";

                        const hasOpenArchiveRecovery =
                          row.entityType === "route"
                            ? Boolean(row.archiveRecovery?.archiveOperationId)
                            : isStandaloneLocation
                              ? Boolean(row.standaloneArchiveRecovery?.archiveOperationId)
                              : false;

                        const archiveRecoveryBlockReason =
                          row.entityType === "route"
                            ? row.archiveRecovery?.reason
                            : row.standaloneArchiveRecovery?.reason;

                        return (""",
    "table row recovery flags",
)

# 7. Prevent new archive actions while recovery status is loading/unavailable
# or when the record already has an open operation.
replace_once(
    """                                        disabled={
                                          isMutating ||
                                          Boolean(
                                            row.entityType === "route" &&
                                            (
                                              archiveRecoveryLoading ||
                                              archiveRecoveryError ||
                                              row.archiveRecovery?.archiveOperationId
                                            ),
                                          )
                                        }
                                        title={
                                          row.entityType === "route" && row.archiveRecovery?.archiveOperationId
                                            ? row.archiveRecovery.reason
                                            : row.entityType === "route" && archiveRecoveryLoading
                                              ? "Checking whether this route has an open archive recovery operation."
                                              : row.entityType === "route" && archiveRecoveryError
                                                ? archiveRecoveryError
                                                : undefined
                                        }""",
    """                                        disabled={
                                          isMutating ||
                                          archiveRecoveryLoading ||
                                          Boolean(archiveRecoveryError) ||
                                          hasOpenArchiveRecovery
                                        }
                                        title={
                                          hasOpenArchiveRecovery
                                            ? archiveRecoveryBlockReason
                                            : archiveRecoveryLoading
                                              ? "Checking whether this record has an open archive recovery operation."
                                              : archiveRecoveryError
                                                ? archiveRecoveryError
                                                : undefined
                                        }""",
    "archive button recovery guard",
)

# 8. Add standalone Re-instate / Finalize recovery / Manual review actions
# immediately before the row's Actions container closes.
row_end = "                              </div>\n                            </td>\n                          </tr>"
route_action_start = source.find(
    'row.entityType === "route" &&\n                                  row.isDeleted && ('
)
if route_action_start < 0:
    raise RuntimeError(
        "Could not locate the existing route reinstatement block. No changes have been written."
    )
row_end_index = source.find(row_end, route_action_start)
if row_end_index < 0:
    raise RuntimeError(
        "Could not locate the table Actions container closing tag. No changes have been written."
    )

standalone_actions = """                                {/* STANDALONE STOP / TERMINAL RECOVERY */}
                                {isAdmin &&
                                  isStandaloneLocation &&
                                  row.standaloneArchiveRecovery?.archiveOperationId && (
                                    <>
                                      {!row.isDeleted &&
                                        row.standaloneArchiveRecovery.canReconcile && (
                                          <button
                                            type="button"
                                            disabled={isMutating}
                                            onClick={() =>
                                              void handleReinstateStandaloneLocation(row)
                                            }
                                            title={row.standaloneArchiveRecovery.reason}
                                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                                          >
                                            <CheckCircle2 size={13} />
                                            Finalize recovery
                                          </button>
                                        )}

                                      {row.isDeleted &&
                                        row.standaloneArchiveRecovery.canRestore && (
                                          <div className="flex flex-col items-start gap-1">
                                            <button
                                              type="button"
                                              disabled={isMutating}
                                              onClick={() =>
                                                void handleReinstateStandaloneLocation(row)
                                              }
                                              title={row.standaloneArchiveRecovery.reason}
                                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                                            >
                                              <RotateCcw size={13} />
                                              Re-instate
                                            </button>

                                            {row.standaloneArchiveRecovery.linkedRouteCount > 0 && (
                                              <span
                                                className="max-w-[190px] text-[10px] leading-4 text-slate-500"
                                                title={row.standaloneArchiveRecovery.linkedRoutes
                                                  .map((route) => `${route.name} (ID ${route.id})`)
                                                  .join(", ")}
                                              >
                                                Linked to {row.standaloneArchiveRecovery.linkedRouteCount}{" "}
                                                {row.standaloneArchiveRecovery.linkedRouteCount === 1
                                                  ? "route"
                                                  : "routes"}
                                              </span>
                                            )}
                                          </div>
                                        )}

                                      {!(
                                        (!row.isDeleted &&
                                          row.standaloneArchiveRecovery.canReconcile) ||
                                        (row.isDeleted &&
                                          row.standaloneArchiveRecovery.canRestore)
                                      ) && (
                                        <span
                                          className="max-w-[150px] cursor-help rounded-lg bg-amber-50 px-2.5 py-2 text-center text-[11px] font-semibold text-amber-800"
                                          title={row.standaloneArchiveRecovery.reason}
                                        >
                                          Manual review
                                        </span>
                                      )}
                                    </>
                                  )}
"""
source = source[:row_end_index] + standalone_actions + source[row_end_index:]

# Write only after every expected anchor has matched successfully.
backup = TARGET.with_suffix(TARGET.suffix + ".archive-recovery.bak")
if backup.exists():
    raise RuntimeError(
        f"Backup file already exists at {backup}; move it before rerunning. No changes were written."
    )
backup.write_text(TARGET.read_text(encoding="utf-8"), encoding="utf-8")
TARGET.write_text(source, encoding="utf-8")

print(f"Updated {TARGET}")
print(f"Original backup: {backup}")
print("Standalone archive recovery integration applied successfully.")
