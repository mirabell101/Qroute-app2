import { createContext, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";

export interface QRouteNotification {
  id: string;
  title: string;
  message: string;
  type: "route" | "community" | "account" | "system";
  createdAt: string;
  read: boolean;
}

const initialNotifications: QRouteNotification[] = [
  { id: "n1", title: "Welcome to QRoute!", message: "Explore routes and discover helpful commute information around you.", type: "system", createdAt: "Just now", read: false },
  { id: "n2", title: "Community update", message: "There are new discussions from the QRoute community.", type: "community", createdAt: "2 hours ago", read: false },
  { id: "n3", title: "Your contribution matters", message: "Thank you for helping improve route information for commuters.", type: "account", createdAt: "Yesterday", read: true },
  { id: "n4", title: "Explore nearby routes", message: "Check the map for routes, stops, and terminals near your area.", type: "route", createdAt: "2 days ago", read: true },
];

interface NotificationContextValue {
  notifications: QRouteNotification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
}
const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [notifications, setNotifications] = useState(initialNotifications);
  const value = useMemo(() => ({
    notifications,
    unreadCount: notifications.filter((item) => !item.read).length,
    markAsRead: (id: string) => setNotifications((items) => items.map((item) => item.id === id ? { ...item, read: true } : item)),
    markAllAsRead: () => setNotifications((items) => items.map((item) => ({ ...item, read: true }))),
  }), [notifications]);
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}
export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) throw new Error("useNotifications must be used within NotificationProvider");
  return context;
}
