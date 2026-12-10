import { useCallback, useState } from "react";

import {
    ArrowUpRight,
    Bell,
    ChevronRight,
} from "lucide-react";

import { useNavigate } from "react-router-dom";

import {
    useNotifications,
} from "./NotificationContext";

import type {
    QRouteNotification,
} from "./NotificationContext";

import SignInPrompt from "./SignInPrompt";

// ============================================================
// TYPES
// ============================================================

interface NotificationDestination {
    path: string;
    actionLabel: string;
}

// ============================================================
// NOTIFICATION DESTINATION
// ============================================================

/**
 * Determines where a notification should take the user.
 *
 * Prefer the exact related entity type over the general
 * notification category.
 */
function getNotificationDestination(
    notification: QRouteNotification,
): NotificationDestination {
    const entityType =
        notification.relatedEntityType
            ?.trim()
            .toLowerCase() ?? null;

    // --------------------------------------------------------
    // SPECIFIC ENTITY DESTINATIONS
    // --------------------------------------------------------

    switch (entityType) {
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
        case "moderation":
            return {
                path: "/community",
                actionLabel: "Open community",
            };

        case "map_management":
        case "system_management":
            return {
                path: "/home",
                actionLabel: "Open QRoute",
            };

        default:
            return {
                path: "/notifications",
                actionLabel: "View notification",
            };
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
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

// ============================================================
// COMPONENT
// ============================================================

export default function NotificationBell({
    currentUserId,
}: {
    currentUserId: string | null;
}) {
    // ========================================================
    // STATE
    // ========================================================

    const [open, setOpen] = useState(false);
    const [showSignIn, setShowSignIn] = useState(false);

    // ========================================================
    // NOTIFICATION CONTEXT
    // ========================================================

    const {
        notifications,
        unreadCount,
        markAsRead,
    } = useNotifications();

    const navigate = useNavigate();

    // ========================================================
    // BELL CLICK
    // ========================================================

    const handleBellClick = (): void => {
        if (!currentUserId) {
            setShowSignIn(true);
            return;
        }

        setOpen((previous) => !previous);
    };

    // ========================================================
    // OPEN NOTIFICATION
    // ========================================================

    /**
     * Clicking a notification:
     *
     * 1. Closes the popup.
     * 2. Marks the notification as read when necessary.
     * 3. Navigates to its destination.
     * 4. Passes the notification's target information to
     *    the destination page through React Router state.
     */
    const handleNotificationClick = useCallback(
        async (
            notification: QRouteNotification,
        ): Promise<void> => {
            const destination =
                getNotificationDestination(notification);

            setOpen(false);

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
        },
        [
            markAsRead,
            navigate,
        ],
    );

    // ========================================================
    // SEE ALL NOTIFICATIONS
    // ========================================================

    const handleSeeAll = (): void => {
        setOpen(false);
        navigate("/notifications");
    };

    // ========================================================
    // PREVIEW NOTIFICATIONS
    // ========================================================

    const previewNotifications = notifications.slice(0, 4);

    // ========================================================
    // RENDER
    // ========================================================

    return (
        <>
            <div className="relative">

                {/* ============================================
                    NOTIFICATION BELL
                ============================================ */}

                <button
                    type="button"
                    onClick={handleBellClick}
                    title="Notifications"
                    aria-label={
                        `Notifications${
                            unreadCount
                                ? `, ${unreadCount} unread`
                                : ""
                        }`
                    }
                    aria-expanded={open}
                    aria-haspopup="true"
                    className="group relative flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.15)] transition-all duration-200 hover:scale-105 hover:bg-gray-100 hover:shadow-[0_4px_12px_rgba(0,0,0,0.22)]"
                >
                    <Bell
                        size={18}
                        strokeWidth={2}
                        className="transition-transform duration-200 group-hover:rotate-6"
                    />

                    {unreadCount > 0 && (
                        <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[10px] font-bold text-white">
                            {unreadCount > 99
                                ? "99+"
                                : unreadCount}
                        </span>
                    )}
                </button>

                {/* ============================================
                    NOTIFICATION POPUP
                ============================================ */}

                {open && (
                    <div
                        id="notification-popup"
                        role="dialog"
                        aria-label="Notification preview"
                        className="absolute right-0 top-[54px] z-[4500] w-[min(360px,calc(100vw-90px))] overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-[0_12px_35px_rgba(0,0,0,0.18)]"
                    >

                        {/* ------------------------------------
                            POPUP HEADER
                        ------------------------------------ */}

                        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
                            <div>
                                <h3 className="text-sm font-semibold text-[#12395A]">
                                    Notifications
                                </h3>

                                <p className="text-[11px] text-gray-500">
                                    {unreadCount} unread
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={handleSeeAll}
                                className="text-xs font-semibold text-[#6355F5] transition hover:underline"
                            >
                                See all
                            </button>
                        </div>

                        {/* ------------------------------------
                            NOTIFICATION LIST
                        ------------------------------------ */}

                        <div className="max-h-[340px] overflow-y-auto">

                            {previewNotifications.length > 0 ? (
                                previewNotifications.map((item) => {
                                    const destination =
                                        getNotificationDestination(item);

                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() =>
                                                void handleNotificationClick(item)
                                            }
                                            aria-label={`Open notification: ${item.title}`}
                                            className={`group flex w-full gap-3 border-b border-gray-50 px-4 py-3 text-left transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6355F5] ${
                                                !item.isRead
                                                    ? "bg-[#F7F7FF]"
                                                    : "bg-white"
                                            }`}
                                        >
                                            {/* Unread Indicator */}

                                            <span
                                                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                                                    item.isRead
                                                        ? "bg-transparent"
                                                        : "bg-[#6355F5]"
                                                }`}
                                                aria-hidden="true"
                                            />

                                            {/* Notification Content */}

                                            <span className="min-w-0 flex-1">
                                                <span className="flex items-start justify-between gap-2">
                                                    <span className="block text-xs font-semibold text-gray-800">
                                                        {item.title}
                                                    </span>

                                                    {!item.isRead && (
                                                        <span className="shrink-0 rounded-full bg-[#EEEDFF] px-1.5 py-0.5 text-[9px] font-semibold text-[#6355F5]">
                                                            NEW
                                                        </span>
                                                    )}
                                                </span>

                                                <span className="mt-1 block text-[11px] leading-relaxed text-gray-600">
                                                    {item.message}
                                                </span>

                                                <span className="mt-1 block text-[10px] text-gray-400">
                                                    {formatNotificationDate(
                                                        item.createdAt,
                                                    )}
                                                </span>

                                                <span className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-[#6355F5] transition group-hover:gap-1.5">
                                                    {destination.actionLabel}

                                                    <ArrowUpRight
                                                        size={12}
                                                        aria-hidden="true"
                                                    />
                                                </span>
                                            </span>

                                            {/* Navigation Indicator */}

                                            <ChevronRight
                                                size={15}
                                                className="mt-2 shrink-0 text-gray-300 transition group-hover:translate-x-0.5 group-hover:text-[#6355F5]"
                                                aria-hidden="true"
                                            />
                                        </button>
                                    );
                                })
                            ) : (
                                <div className="px-4 py-10 text-center">
                                    <Bell
                                        size={25}
                                        className="mx-auto text-gray-300"
                                    />

                                    <p className="mt-3 text-xs font-semibold text-gray-700">
                                        No notifications yet
                                    </p>

                                    <p className="mt-1 text-[11px] text-gray-500">
                                        We'll let you know when there's something new.
                                    </p>
                                </div>
                            )}

                        </div>

                        {/* ------------------------------------
                            POPUP FOOTER
                        ------------------------------------ */}

                        <button
                            type="button"
                            onClick={handleSeeAll}
                            className="flex w-full items-center justify-center gap-1 border-t border-gray-100 px-4 py-3 text-xs font-semibold text-[#6355F5] transition hover:bg-gray-50"
                        >
                            See All Notifications

                            <ChevronRight size={14} />
                        </button>

                    </div>
                )}
            </div>

            {/* ================================================
                SIGN-IN PROMPT
            ================================================ */}

            {showSignIn && (
                <SignInPrompt
                    onCancel={() => setShowSignIn(false)}
                    onSignIn={() => {
                        setShowSignIn(false);
                        navigate("/login");
                    }}
                />
            )}
        </>
    );
}