import {
    useCallback,
    useEffect,
    useMemo,
    useState,
} from "react";

import {
    ArrowLeft,
    ArrowUpRight,
    Bell,
    CheckCheck,
    CircleCheck,
} from "lucide-react";

import { useNavigate } from "react-router-dom";

import {
    useNotifications,
} from "@/components/notifications/NotificationContext";

import type {
    QRouteNotification,
} from "@/components/notifications/NotificationContext";

// ============================================================
// TYPES
// ============================================================

type Filter = "all" | "unread";

interface UserNotificationsProps {
    currentUserId: string;
    isAdmin?: boolean;
}

interface NotificationDestination {
    path: string;
    actionLabel: string;
}

// ============================================================
// NOTIFICATION DESTINATION RESOLVER
// ============================================================

/**
 * Determines the appropriate QRoute page for a notification.
 *
 * The database's related_entity_type is checked first because
 * it provides a more precise destination than the category.
 *
 * The category is used as a fallback for older or general
 * notifications that do not contain a recognized entity type.
 */
function getNotificationDestination(
    notification: QRouteNotification,
): NotificationDestination | null {
    const relatedEntityType =
        notification.relatedEntityType
            ?.trim()
            .toLowerCase() ?? null;

    // --------------------------------------------------------
    // SPECIFIC NOTIFICATION TARGETS
    // --------------------------------------------------------

    switch (relatedEntityType) {
        case "map_report":
            return {
                path: "/my-reports",
                actionLabel: "View report",
            };

        case "community_post":
            return {
                path: "/community",
                actionLabel: "Open community",
            };

        case "route":
        case "stop":
        case "terminal":
            return {
                path: "/home",
                actionLabel: "Open map",
            };

        case "route_change_proposal":
            return {
                path: "/contribution",
                actionLabel: "View contribution",
            };

        case "fare_rule":
        case "fare_discount_rule":
        case "rail_fare":
            return {
                path: "/home",
                actionLabel: "View fare information",
            };

        case "user":
            return {
                path: "/profile",
                actionLabel: "View account",
            };
    }

    // --------------------------------------------------------
    // CATEGORY FALLBACKS
    // --------------------------------------------------------

    switch (notification.category) {
        case "route_management":
            return {
                path: "/contribution",
                actionLabel: "View contribution",
            };

        case "fare_management":
            return {
                path: "/home",
                actionLabel: "View fare information",
            };

        case "user_management":
            return {
                path: "/profile",
                actionLabel: "View account",
            };

        case "reports_management":
            return {
                path: "/community",
                actionLabel: "Open community",
            };

        case "map_management":
            return {
                path: "/home",
                actionLabel: "Open map",
            };

        case "moderation":
            return {
                path: "/community",
                actionLabel: "Open community",
            };

        case "system_management":
            return {
                path: "/home",
                actionLabel: "Open QRoute",
            };

        default:
            return null;
    }
}

// ============================================================
// DATE FORMATTING
// ============================================================

function formatNotificationDate(value: string): string {
    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {
        return value;
    }

    return date.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

// ============================================================
// PAGE
// ============================================================

export default function UserNotifications({
    isAdmin = false,
}: UserNotificationsProps) {
    const [filter, setFilter] = useState<Filter>("all");

    const {
        notifications,
        unreadCount,
        isLoading,
        error,
        markAsRead,
        markAllAsRead,
    } = useNotifications();

    const navigate = useNavigate();

    // ========================================================
    // ADMIN REDIRECT
    // ========================================================

    /**
     * Admin notifications have their own implementation and
     * must not use the registered-user notification context.
     */
    useEffect(() => {
        if (isAdmin) {
            navigate("/admin/notifications", {
                replace: true,
            });
        }
    }, [
        isAdmin,
        navigate,
    ]);

    // ========================================================
    // NOTIFICATION FILTER
    // ========================================================

    const visibleNotifications = useMemo(
        () =>
            notifications.filter(
                (item) =>
                    filter === "all" || !item.isRead,
            ),
        [
            notifications,
            filter,
        ],
    );

    // ========================================================
    // OPEN NOTIFICATION
    // ========================================================

    /**
     * Opens the destination associated with a notification.
     *
     * An unread notification is marked as read before
     * navigating.
     *
     * The target information is also passed through router
     * state so destination pages can later open or highlight
     * the exact related record.
     */
    const handleOpenNotification = useCallback(
        async (
            notification: QRouteNotification,
            destination: NotificationDestination,
        ): Promise<void> => {
            try {
                if (!notification.isRead) {
                    await markAsRead(notification.id);
                }

                navigate(destination.path, {
                    state: {
                        notificationShortcut: {
                            notificationId: notification.id,
                            category: notification.category,
                            notificationType:
                                notification.notificationType,
                            relatedEntityType:
                                notification.relatedEntityType,
                            relatedEntityId:
                                notification.relatedEntityId,
                            metadata: notification.metadata,
                        },
                    },
                });
            } catch (error: unknown) {
                console.error(
                    "Could not open notification:",
                    error,
                );
            }
        },
        [
            markAsRead,
            navigate,
        ],
    );

    // ========================================================
    // MARK ONE NOTIFICATION AS READ
    // ========================================================

    const handleMarkAsRead = useCallback(
        async (notificationId: string): Promise<void> => {
            await markAsRead(notificationId);
        },
        [markAsRead],
    );

    // ========================================================
    // MARK ALL NOTIFICATIONS AS READ
    // ========================================================

    const handleMarkAllAsRead = useCallback(
        (): void => {
            void markAllAsRead();
        },
        [markAllAsRead],
    );

    // ========================================================
    // ADMIN PAGE GUARD
    // ========================================================

    if (isAdmin) {
        return null;
    }

    // ========================================================
    // RENDER
    // ========================================================

    return (
        <main className="min-h-screen w-full bg-[#F7F8FC]">
            <section className="min-h-screen w-full px-4 pb-12 pt-8 sm:px-8 lg:px-12">
                <div className="mx-auto max-w-4xl">

                    {/* =========================================
                        TOP NAVIGATION
                        MAXIMIZED SCREENS ONLY
                    ========================================= */}

                    <div className="hidden lg:fixed lg:left-[80px] lg:top-[64px] lg:z-20 lg:block">
                        <button
                            type="button"
                            onClick={() => navigate("/home")}
                            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#12395A] transition hover:bg-white"
                        >
                            <ArrowLeft size={18} />
                            Back to Home
                        </button>
                    </div>

                    {/* =========================================
                        PAGE INTRODUCTION
                    ========================================= */}

                    <div className="mb-7 mt-2 flex flex-wrap items-end justify-between gap-4 lg:mt-12">
                        <div>
                            <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#6355F5]">
                                Updates
                            </p>

                            <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#12395A] sm:text-4xl">
                                Notifications
                            </h1>

                            <p className="mt-2 text-sm text-gray-500">
                                Stay updated with your QRoute activity.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={handleMarkAllAsRead}
                            disabled={unreadCount === 0}
                            className="mb-1 flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 shadow-sm transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            <CheckCheck size={15} />
                            Mark All as Read
                        </button>
                    </div>

                    {/* =========================================
                        LOADING INDICATOR
                    ========================================= */}

                    {isLoading && (
                        <div
                            role="status"
                            className="mb-4 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm text-gray-500"
                        >
                            Loading your notifications...
                        </div>
                    )}

                    {/* =========================================
                        ERROR MESSAGE
                    ========================================= */}

                    {error && (
                        <div
                            role="alert"
                            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
                        >
                            Unable to complete a notification operation.
                            {` ${error}`}
                        </div>
                    )}

                    {/* =========================================
                        FILTER TABS
                    ========================================= */}

                    <div className="mt-6 flex items-center justify-between border-b border-gray-200">
                        <div className="flex gap-6">

                            <button
                                type="button"
                                onClick={() => setFilter("all")}
                                aria-pressed={filter === "all"}
                                className={`border-b-2 px-1 pb-3 text-sm font-semibold transition ${
                                    filter === "all"
                                        ? "border-[#6355F5] text-[#6355F5]"
                                        : "border-transparent text-gray-500 hover:text-gray-700"
                                }`}
                            >
                                All

                                <span className="ml-1 text-xs text-gray-400">
                                    {notifications.length}
                                </span>
                            </button>

                            <button
                                type="button"
                                onClick={() => setFilter("unread")}
                                aria-pressed={filter === "unread"}
                                className={`border-b-2 px-1 pb-3 text-sm font-semibold transition ${
                                    filter === "unread"
                                        ? "border-[#6355F5] text-[#6355F5]"
                                        : "border-transparent text-gray-500 hover:text-gray-700"
                                }`}
                            >
                                Unread

                                <span className="ml-1 text-xs text-gray-400">
                                    {unreadCount}
                                </span>
                            </button>

                        </div>
                    </div>

                    {/* =========================================
                        NOTIFICATION LIST
                    ========================================= */}

                    <div className="mt-4 space-y-3">

                        {visibleNotifications.length > 0 ? (
                            visibleNotifications.map((item) => {
                                const destination =
                                    getNotificationDestination(item);

                                return (
                                    <article
                                        key={item.id}
                                        className={`flex gap-3 rounded-xl border p-3 shadow-sm transition-all sm:gap-4 sm:p-4 ${
                                            item.isRead
                                                ? "border-gray-100 bg-white"
                                                : "border-[#E5E2FF] bg-[#FBFAFF]"
                                        }`}
                                    >
                                        {/* =================================
                                            CLICKABLE NOTIFICATION BODY
                                        ================================= */}

                                        {destination ? (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void handleOpenNotification(
                                                        item,
                                                        destination,
                                                    )
                                                }
                                                aria-label={`Open notification: ${item.title}`}
                                                className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left outline-none transition hover:opacity-80 focus-visible:ring-2 focus-visible:ring-[#6355F5] focus-visible:ring-offset-2 sm:gap-4"
                                            >
                                                {/* Notification Icon */}

                                                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center self-start rounded-full bg-[#EEEDFF] text-[#6355F5]">
                                                    <Bell size={17} />
                                                </span>

                                                {/* Notification Content */}

                                                <span className="min-w-0 flex-1">
                                                    <span className="flex flex-wrap items-center gap-2">
                                                        <span className="text-sm font-semibold text-gray-800">
                                                            {item.title}
                                                        </span>

                                                        {!item.isRead && (
                                                            <span className="rounded-full bg-[#EEEDFF] px-2 py-0.5 text-[10px] font-semibold text-[#6355F5]">
                                                                NEW
                                                            </span>
                                                        )}
                                                    </span>

                                                    <span className="mt-1 block text-sm leading-relaxed text-gray-600">
                                                        {item.message}
                                                    </span>

                                                    <span className="mt-2 block text-xs text-gray-400">
                                                        {formatNotificationDate(
                                                            item.createdAt,
                                                        )}
                                                    </span>

                                                    <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#6355F5]">
                                                        {destination.actionLabel}

                                                        <ArrowUpRight
                                                            size={14}
                                                            aria-hidden="true"
                                                        />
                                                    </span>
                                                </span>
                                            </button>
                                        ) : (
                                            /* Unknown destination:
                                               Keep the notification visible
                                               without inventing a route. */

                                            <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-4">
                                                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center self-start rounded-full bg-[#EEEDFF] text-[#6355F5]">
                                                    <Bell size={17} />
                                                </span>

                                                <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <h2 className="text-sm font-semibold text-gray-800">
                                                            {item.title}
                                                        </h2>

                                                        {!item.isRead && (
                                                            <span className="rounded-full bg-[#EEEDFF] px-2 py-0.5 text-[10px] font-semibold text-[#6355F5]">
                                                                NEW
                                                            </span>
                                                        )}
                                                    </div>

                                                    <p className="mt-1 text-sm leading-relaxed text-gray-600">
                                                        {item.message}
                                                    </p>

                                                    <p className="mt-2 text-xs text-gray-400">
                                                        {formatNotificationDate(
                                                            item.createdAt,
                                                        )}
                                                    </p>
                                                </div>
                                            </div>
                                        )}

                                        {/* =================================
                                            MARK AS READ BUTTON
                                        ================================= */}

                                        {!item.isRead && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    void handleMarkAsRead(
                                                        item.id,
                                                    )
                                                }
                                                aria-label={`Mark ${item.title} as read`}
                                                title="Mark as read"
                                                className="self-center whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold text-[#6355F5] transition hover:bg-[#EEEDFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6355F5]"
                                            >
                                                <CircleCheck
                                                    size={14}
                                                    className="inline sm:mr-1"
                                                />

                                                <span className="hidden sm:inline">
                                                    Mark read
                                                </span>
                                            </button>
                                        )}
                                    </article>
                                );
                            })
                        ) : (
                            /* =================================
                               EMPTY STATE
                            ================================= */

                            !isLoading && (
                                <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center">
                                    <CheckCheck
                                        className="mx-auto text-gray-300"
                                        size={30}
                                    />

                                    <h2 className="mt-3 text-sm font-semibold text-gray-700">
                                        {filter === "unread"
                                            ? "You're all caught up"
                                            : "No notifications yet"}
                                    </h2>

                                    <p className="mt-1 text-xs text-gray-500">
                                        {filter === "unread"
                                            ? "There are no unread notifications right now."
                                            : "We'll let you know when there's something new!"}
                                    </p>
                                </div>
                            )
                        )}

                    </div>

                    {/* =========================================
                        FOOTER
                    ========================================= */}

                    {notifications.length > 0 && (
                        <p className="mt-6 text-center text-[11px] text-gray-400">
                            You've reached the end of your notifications.
                            We'll let you know when there's something new!
                        </p>
                    )}

                    {/* =========================================
                        BACK TO HOME
                        SMALLER SCREENS ONLY
                    ========================================= */}

                    <div className="mt-4 flex justify-center lg:hidden">
                        <button
                            type="button"
                            onClick={() => navigate("/home")}
                            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#12395A] transition hover:bg-white"
                        >
                            <ArrowLeft size={18} />
                            Back to Home
                        </button>
                    </div>

                </div>
            </section>
        </main>
    );
}