
import {
  createContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { supabase } from "@/lib/supabase";

import {
  ADMIN_PENDING_REPORTS_CHANGED_EVENT,
  getAdminPendingReportCounts,
  type AdminPendingReportCounts,
} from "@/lib/admin/pendingReports";

export interface AdminPendingReportsContextValue {
  communityPendingCount: number;
  mapPendingCount: number;
  totalPendingCount: number;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

interface AdminPendingReportsProviderProps {
  children: ReactNode;
  userId: string | null;
  enabled: boolean;
  sessionGeneration: number | null;
}

interface AdminPendingReportsState {
  identityKey: string | null;
  counts: AdminPendingReportCounts;
  isLoading: boolean;
  error: string | null;
}

const EMPTY_COUNTS: AdminPendingReportCounts = {
  communityPendingCount: 0,
  mapPendingCount: 0,
  totalPendingCount: 0,
};

export const AdminPendingReportsContext =
  createContext<AdminPendingReportsContextValue | null>(null);

function getIdentityKey(
  userId: string | null,
  enabled: boolean,
  sessionGeneration: number | null,
): string | null {
  if (!enabled || !userId) return null;

  return `${userId}:${sessionGeneration ?? "none"}`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : "Unable to load pending report counts.";
}

export function AdminPendingReportsProvider({
  children,
  userId,
  enabled,
  sessionGeneration,
}: AdminPendingReportsProviderProps) {
  const identityKey = getIdentityKey(
    userId,
    enabled,
    sessionGeneration,
  );

  const identityKeyRef = useRef(identityKey);
  identityKeyRef.current = identityKey;

  const requestIdRef = useRef(0);

  const [state, setState] = useState<AdminPendingReportsState>({
    identityKey: null,
    counts: EMPTY_COUNTS,
    isLoading: false,
    error: null,
  });

  /**
   * Loads aggregate counts for the current authenticated administrator.
   *
   * Request IDs and identity checks prevent older requests belonging
   * to another account or session generation from updating the state.
   */
  const refresh = useCallback(async (): Promise<void> => {
    const expectedIdentityKey = getIdentityKey(
      userId,
      enabled,
      sessionGeneration,
    );

    if (!expectedIdentityKey || !userId) return;

    const requestId = ++requestIdRef.current;

    setState((previous) => ({
      identityKey: expectedIdentityKey,
      counts:
        previous.identityKey === expectedIdentityKey
          ? previous.counts
          : EMPTY_COUNTS,
      isLoading: true,
      error: null,
    }));

    try {
      const counts = await getAdminPendingReportCounts(userId);

      if (
        requestIdRef.current !== requestId ||
        identityKeyRef.current !== expectedIdentityKey
      ) {
        return;
      }

      setState({
        identityKey: expectedIdentityKey,
        counts,
        isLoading: false,
        error: null,
      });
    } catch (error: unknown) {
      if (
        requestIdRef.current !== requestId ||
        identityKeyRef.current !== expectedIdentityKey
      ) {
        return;
      }

      setState((previous) => ({
        identityKey: expectedIdentityKey,
        counts:
          previous.identityKey === expectedIdentityKey
            ? previous.counts
            : EMPTY_COUNTS,
        isLoading: false,
        error: getErrorMessage(error),
      }));
    }
  }, [userId, enabled, sessionGeneration]);

  // ---------------------------------------------------------------------------
  // Initial loading and administrator identity changes.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!identityKey) {
      requestIdRef.current += 1;

      setState({
        identityKey: null,
        counts: EMPTY_COUNTS,
        isLoading: false,
        error: null,
      });

      return;
    }

    void refresh();
  }, [identityKey, refresh]);

  // ---------------------------------------------------------------------------
  // Synchronization.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!identityKey || !userId) return;

    let debounceTimer: number | null = null;

    /**
     * Multiple database events can happen during one transaction.
     * Debouncing combines them into one aggregate-count request.
     */
    const scheduleRefresh = (): void => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }

      debounceTimer = window.setTimeout(() => {
        debounceTimer = null;
        void refresh();
      }, 400);
    };

    // Listen for Community Report changes.
    const channel = supabase
      .channel(
        `admin-pending-reports:${userId}:${sessionGeneration ?? "none"}`,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "community_reports",
        },
        scheduleRefresh,
      )
      // Listen for Map Report changes.
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "map_reports",
        },
        scheduleRefresh,
      )
      .subscribe();

    // Own application mutations notify this provider immediately.
    window.addEventListener(
      ADMIN_PENDING_REPORTS_CHANGED_EVENT,
      scheduleRefresh,
    );

    // Fallback for changes made by another admin when Realtime
    // events are unavailable or are not delivered by the database.
    const fallbackInterval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, 60_000);

    // Refresh when an administrator returns to the browser tab.
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange,
    );

    return () => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer);
      }

      window.clearInterval(fallbackInterval);

      window.removeEventListener(
        ADMIN_PENDING_REPORTS_CHANGED_EVENT,
        scheduleRefresh,
      );

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange,
      );

      void supabase.removeChannel(channel);
    };
  }, [identityKey, userId, sessionGeneration, refresh]);

  /**
   * Immediately expose zero counts when the identity changes.
   * This prevents a previous administrator's badge from appearing
   * during the render before the identity-change effect executes.
   */
  const visibleState =
    state.identityKey === identityKey
      ? state
      : {
          identityKey,
          counts: EMPTY_COUNTS,
          isLoading: Boolean(identityKey),
          error: null,
        };

  const contextValue = useMemo<AdminPendingReportsContextValue>(
    () => ({
      communityPendingCount:
        visibleState.counts.communityPendingCount,
      mapPendingCount:
        visibleState.counts.mapPendingCount,
      totalPendingCount:
        visibleState.counts.totalPendingCount,
      isLoading: visibleState.isLoading,
      error: visibleState.error,
      refresh,
    }),
    [visibleState, refresh],
  );

  return (
    <AdminPendingReportsContext.Provider value={contextValue}>
      {children}
    </AdminPendingReportsContext.Provider>
  );
}
