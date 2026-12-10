
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import type { ReactNode } from "react";

import { supabase } from "@/lib/supabase";

// ============================================================
// TYPES
// ============================================================

export type LegacyNotificationType =
    | "route"
    | "community"
    | "account"
    | "system";

export interface QRouteNotification {
    id: string;

    title: string;
    message: string;

    category: string;
    notificationType: string;

    createdAt: string;

    isRead: boolean;

    relatedEntityType: string | null;
    relatedEntityId: string | null;

    reason: string | null;
    metadata: Record<string, unknown>;

    /**
     * Temporary compatibility fields for older notification UI.
     * These are derived from the same database values.
     */
    read: boolean;
    type: LegacyNotificationType;
}

interface NotificationContextValue {
    notifications: QRouteNotification[];
    unreadCount: number;

    isLoading: boolean;
    error: string | null;

    refresh: () => Promise<void>;
    markAsRead: (notificationId: string) => Promise<void>;
    markAllAsRead: () => Promise<void>;
}

interface NotificationProviderProps {
    children: ReactNode;
    userId: string | null;
    sessionGeneration: number | null;
    enabled: boolean;
}

// ============================================================
// DATABASE TYPES
// ============================================================

interface UserNotificationRow {
    id: string;
    recipient_user_id: string;

    category: string;
    notification_type: string;

    title: string;
    message: string;

    reason: string | null;

    related_entity_type: string | null;
    related_entity_id: string | null;

    metadata: unknown;

    created_at: string;
    read_at: string | null;
}

/**
 * Keep the RPC signatures local so the notification implementation
 * does not depend on whether generated Supabase Database types
 * already include these functions.
 */
interface NotificationRpcClient {
    rpc(
        functionName: "mark_user_notification_read",
        args: {
            p_notification_id: string;
        },
    ): PromiseLike<{
        data: boolean | null;
        error: { message: string } | null;
    }>;

    rpc(
        functionName: "mark_all_user_notifications_read",
    ): PromiseLike<{
        data: number | null;
        error: { message: string } | null;
    }>;
}

const notificationRpc =
    supabase as unknown as NotificationRpcClient;

// ============================================================
// CONSTANTS
// ============================================================

const NOTIFICATION_LIMIT = 100;

// ============================================================
// HELPERS
// ============================================================

function getLegacyNotificationType(
    category: string,
): LegacyNotificationType {
    switch (category) {
        case "route_management":
        case "fare_management":
        case "map_management":
            return "route";

        case "reports_management":
        case "moderation":
            return "community";

        case "user_management":
            return "account";

        default:
            return "system";
    }
}

function normalizeMetadata(
    metadata: unknown,
): Record<string, unknown> {
    if (
        metadata !== null &&
        typeof metadata === "object" &&
        !Array.isArray(metadata)
    ) {
        return metadata as Record<string, unknown>;
    }

    return {};
}

function mapNotificationRow(
    row: UserNotificationRow,
): QRouteNotification {
    const isRead = row.read_at !== null;

    return {
        id: row.id,

        title: row.title,
        message: row.message,

        category: row.category,
        notificationType: row.notification_type,

        createdAt: row.created_at,

        isRead,

        relatedEntityType: row.related_entity_type,
        relatedEntityId: row.related_entity_id,

        reason: row.reason,
        metadata: normalizeMetadata(row.metadata),

        // Compatibility with the previous notification UI.
        read: isRead,
        type: getLegacyNotificationType(row.category),
    };
}

function sortNotifications(
    notifications: QRouteNotification[],
): QRouteNotification[] {
    return [...notifications]
        .sort((first, second) => {
            const dateComparison =
                second.createdAt.localeCompare(first.createdAt);

            if (dateComparison !== 0) {
                return dateComparison;
            }

            return second.id.localeCompare(first.id);
        })
        .slice(0, NOTIFICATION_LIMIT);
}

function mergeNotification(
    current: QRouteNotification[],
    incoming: QRouteNotification,
): QRouteNotification[] {
    const notifications = new Map(
        current.map((notification) => [
            notification.id,
            notification,
        ]),
    );

    notifications.set(incoming.id, incoming);

    return sortNotifications(
        Array.from(notifications.values()),
    );
}

function getErrorMessage(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }

    if (
        error !== null &&
        typeof error === "object" &&
        "message" in error &&
        typeof error.message === "string"
    ) {
        return error.message;
    }

    return "An unexpected notification error occurred.";
}

function createEmptyState(
    identityKey: string | null,
    isLoading = false,
): NotificationState {
    return {
        identityKey,
        notifications: [],
        isLoading,
        error: null,
    };
}

// ============================================================
// INTERNAL STATE
// ============================================================

interface NotificationState {
    identityKey: string | null;
    notifications: QRouteNotification[];
    isLoading: boolean;
    error: string | null;
}

// ============================================================
// CONTEXT
// ============================================================

const NotificationContext =
    createContext<NotificationContextValue | undefined>(
        undefined,
    );

// ============================================================
// PROVIDER
// ============================================================

export function NotificationProvider({
    children,
    userId,
    sessionGeneration,
    enabled,
}: NotificationProviderProps) {
    const [state, setState] = useState<NotificationState>(
        () => createEmptyState(null),
    );

    /**
     * The identity key prevents notification state from one
     * account or session generation from appearing in another.
     */
    const identityKey =
        enabled && userId
            ? `${userId}:${sessionGeneration ?? "unknown"}`
            : null;

    const activeIdentityRef = useRef<string | null>(null);

    const requestVersionRef = useRef(0);

    const loadNotificationsRef = useRef<
        (() => Promise<void>) | null
    >(null);

    // ========================================================
    // FETCH + REALTIME SUBSCRIPTION
    // ========================================================

    useEffect(() => {
        const currentIdentityKey = identityKey;

        activeIdentityRef.current = currentIdentityKey;

        requestVersionRef.current += 1;

        if (!currentIdentityKey || !userId || !enabled) {
            setState(
                createEmptyState(currentIdentityKey),
            );

            loadNotificationsRef.current = null;

            return;
        }

        let active = true;

        setState(
            createEmptyState(currentIdentityKey, true),
        );

        const isCurrentIdentity = (): boolean =>
            active &&
            activeIdentityRef.current === currentIdentityKey;

        /**
         * Loads the current user's notifications.
         *
         * The SELECT policy remains the database's primary
         * authorization boundary. The recipient filter is
         * also applied explicitly in the client query.
         */
        const loadNotifications = async (): Promise<void> => {
            const requestId =
                ++requestVersionRef.current;

            try {
                const { data, error } = await supabase
                    .from("user_notifications")
                    .select(
                        [
                            "id",
                            "recipient_user_id",
                            "category",
                            "notification_type",
                            "title",
                            "message",
                            "reason",
                            "related_entity_type",
                            "related_entity_id",
                            "metadata",
                            "created_at",
                            "read_at",
                        ].join(","),
                    )
                    .eq("recipient_user_id", userId)
                    .order("created_at", {
                        ascending: false,
                    })
                    .order("id", {
                        ascending: false,
                    })
                    .limit(NOTIFICATION_LIMIT);

                if (error) {
                    throw error;
                }

                if (
                    !isCurrentIdentity() ||
                    requestId !== requestVersionRef.current
                ) {
                    return;
                }

                const rows =
                    (data ?? []) as unknown as UserNotificationRow[];

                const incomingNotifications =
                    rows.map(mapNotificationRow);

                setState((previous) => {
                    const existing =
                        previous.identityKey === currentIdentityKey
                            ? previous.notifications
                            : [];

                    /**
                     * Merge instead of blindly replacing the
                     * list. This prevents an INSERT received
                     * through Realtime from being lost if an
                     * initial fetch finishes afterward.
                     */
                    const merged = new Map(
                        existing.map((notification) => [
                            notification.id,
                            notification,
                        ]),
                    );

                    for (const notification of incomingNotifications) {
                        merged.set(notification.id, notification);
                    }

                    return {
                        identityKey: currentIdentityKey,
                        notifications: sortNotifications(
                            Array.from(merged.values()),
                        ),
                        isLoading: false,
                        error: null,
                    };
                });
            } catch (error: unknown) {
                if (
                    !isCurrentIdentity() ||
                    requestId !== requestVersionRef.current
                ) {
                    return;
                }

                console.error(
                    "Could not load user notifications:",
                    error,
                );

                setState((previous) => ({
                    identityKey: currentIdentityKey,
                    notifications:
                        previous.identityKey === currentIdentityKey
                            ? previous.notifications
                            : [],
                    isLoading: false,
                    error: getErrorMessage(error),
                }));
            }
        };

        loadNotificationsRef.current = loadNotifications;

        // ----------------------------------------------------
        // REALTIME INSERT + UPDATE
        // ----------------------------------------------------

        const channel = supabase
            .channel(
                `user-notifications:${userId}:${sessionGeneration ?? 0}`,
            )
            .on(
                "postgres_changes",
                {
                    event: "INSERT",
                    schema: "public",
                    table: "user_notifications",
                    filter: `recipient_user_id=eq.${userId}`,
                },
                (payload) => {
                    if (!isCurrentIdentity()) {
                        return;
                    }

                    const row =
                        payload.new as unknown as UserNotificationRow;

                    if (row.recipient_user_id !== userId) {
                        return;
                    }

                    const notification =
                        mapNotificationRow(row);

                    setState((previous) => {
                        if (
                            previous.identityKey !== currentIdentityKey
                        ) {
                            return previous;
                        }

                        return {
                            ...previous,
                            notifications: mergeNotification(
                                previous.notifications,
                                notification,
                            ),
                        };
                    });
                },
            )
            .on(
                "postgres_changes",
                {
                    event: "UPDATE",
                    schema: "public",
                    table: "user_notifications",
                    filter: `recipient_user_id=eq.${userId}`,
                },
                (payload) => {
                    if (!isCurrentIdentity()) {
                        return;
                    }

                    const row =
                        payload.new as unknown as UserNotificationRow;

                    if (row.recipient_user_id !== userId) {
                        return;
                    }

                    const notification =
                        mapNotificationRow(row);

                    setState((previous) => {
                        if (
                            previous.identityKey !== currentIdentityKey
                        ) {
                            return previous;
                        }

                        return {
                            ...previous,
                            notifications: mergeNotification(
                                previous.notifications,
                                notification,
                            ),
                        };
                    });
                },
            )
            .subscribe((status) => {
                if (
                    !isCurrentIdentity() ||
                    status !== "SUBSCRIBED"
                ) {
                    return;
                }

                /**
                 * Refresh after subscribing and after a
                 * successful reconnection. This closes the
                 * gap during which the client may have been
                 * disconnected.
                 */
                void loadNotifications();
            });

        /**
         * Start the initial fetch independently of the subscription
         * status. The successful SUBSCRIBED callback also refreshes
         * the list to cover the subscription/fetch race.
         */
        void loadNotifications();

        return () => {
            active = false;

            if (
                activeIdentityRef.current === currentIdentityKey
            ) {
                activeIdentityRef.current = null;
            }

            requestVersionRef.current += 1;

            if (
                loadNotificationsRef.current === loadNotifications
            ) {
                loadNotificationsRef.current = null;
            }

            void supabase.removeChannel(channel);
        };
    }, [
        identityKey,
        userId,
        sessionGeneration,
        enabled,
    ]);

    // ========================================================
    // MANUAL REFRESH
    // ========================================================

    const refresh = useCallback(async (): Promise<void> => {
        const loadNotifications =
            loadNotificationsRef.current;

        if (loadNotifications) {
            await loadNotifications();
        }
    }, []);

    // ========================================================
    // MARK ONE NOTIFICATION AS READ
    // ========================================================

    const markAsRead = useCallback(
        async (notificationId: string): Promise<void> => {
            const currentIdentityKey = identityKey;

            if (
                !currentIdentityKey ||
                !activeIdentityRef.current ||
                activeIdentityRef.current !== currentIdentityKey
            ) {
                return;
            }

            try {
                const { error } =
                    await notificationRpc.rpc(
                        "mark_user_notification_read",
                        {
                            p_notification_id: notificationId,
                        },
                    );

                if (error) {
                    throw error;
                }

                if (
                    activeIdentityRef.current !== currentIdentityKey
                ) {
                    return;
                }

                setState((previous) => {
                    if (
                        previous.identityKey !== currentIdentityKey
                    ) {
                        return previous;
                    }

                    return {
                        ...previous,
                        notifications: previous.notifications.map(
                            (notification) =>
                                notification.id === notificationId
                                    ? {
                                        ...notification,
                                        isRead: true,
                                        read: true,
                                    }
                                    : notification,
                        ),
                        error: null,
                    };
                });
            } catch (error: unknown) {
                console.error(
                    "Could not mark notification as read:",
                    error,
                );

                setState((previous) => {
                    if (
                        previous.identityKey !== currentIdentityKey
                    ) {
                        return previous;
                    }

                    return {
                        ...previous,
                        error: getErrorMessage(error),
                    };
                });
            }
        },
        [identityKey],
    );

    // ========================================================
    // MARK ALL NOTIFICATIONS AS READ
    // ========================================================

    const markAllAsRead =
        useCallback(async (): Promise<void> => {
            const currentIdentityKey = identityKey;

            if (
                !currentIdentityKey ||
                !activeIdentityRef.current ||
                activeIdentityRef.current !== currentIdentityKey
            ) {
                return;
            }

            try {
                const { error } =
                    await notificationRpc.rpc(
                        "mark_all_user_notifications_read",
                    );

                if (error) {
                    throw error;
                }

                if (
                    activeIdentityRef.current !== currentIdentityKey
                ) {
                    return;
                }

                setState((previous) => {
                    if (
                        previous.identityKey !== currentIdentityKey
                    ) {
                        return previous;
                    }

                    return {
                        ...previous,
                        notifications: previous.notifications.map(
                            (notification) => ({
                                ...notification,
                                isRead: true,
                                read: true,
                            }),
                        ),
                        error: null,
                    };
                });
            } catch (error: unknown) {
                console.error(
                    "Could not mark all notifications as read:",
                    error,
                );

                setState((previous) => {
                    if (
                        previous.identityKey !== currentIdentityKey
                    ) {
                        return previous;
                    }

                    return {
                        ...previous,
                        error: getErrorMessage(error),
                    };
                });
            }
        }, [identityKey]);

    // ========================================================
    // PUBLIC CONTEXT VALUE
    // ========================================================

    /**
     * Never expose state belonging to a previous account or
     * session generation, even before the next effect runs.
     */
    const currentState =
        state.identityKey === identityKey
            ? state
            : createEmptyState(
                identityKey,
                identityKey !== null,
            );

    const unreadCount = useMemo(
        () =>
            currentState.notifications.filter(
                (notification) => !notification.isRead,
            ).length,
        [currentState.notifications],
    );

    const contextValue = useMemo<NotificationContextValue>(
        () => ({
            notifications: currentState.notifications,
            unreadCount,

            isLoading: currentState.isLoading,
            error: currentState.error,

            refresh,
            markAsRead,
            markAllAsRead,
        }),
        [
            currentState.notifications,
            currentState.isLoading,
            currentState.error,
            unreadCount,
            refresh,
            markAsRead,
            markAllAsRead,
        ],
    );

    return (
        <NotificationContext.Provider value={contextValue}>
            {children}
        </NotificationContext.Provider>
    );
}

// ============================================================
// HOOK
// ============================================================

export function useNotifications(): NotificationContextValue {
    const context = useContext(NotificationContext);

    if (!context) {
        throw new Error(
            "useNotifications must be used inside NotificationProvider.",
        );
    }

    return context;
}
