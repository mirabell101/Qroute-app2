
import type { ComponentType } from "react";
import { useNavigate } from "react-router-dom";
import {
  FileText,
  Flag,
  LayoutDashboard,
  LogOut,
  MapPinned,
  Receipt,
  Route,
  Settings,
  Users,
} from "lucide-react";

import qrouteWhiteLogo from "@/assets/White Qroute Logo.png";
import qrouteQIcon from "@/assets/qroute-q-icon.png";
import { Sidebar } from "@/components/sidebar";
import {
  useAdminPendingReportCounts,
} from "@/components/admin/useAdminPendingReportCounts";
import { getAdminNavigationDestination } from "@/pages/admin/adminNavigation";

// ==================================================
// NAVIGATION
// ==================================================

const ADMIN_NAVIGATION_ITEMS = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Route Management", icon: Route },
  { label: "Fare Management", icon: Receipt },
  { label: "Post Management", icon: FileText },
  { label: "Reports", icon: Flag },
  { label: "User Management", icon: Users },
  { label: "Settings", icon: Settings },
] as const;

export type AdminSidebarLabel =
  (typeof ADMIN_NAVIGATION_ITEMS)[number]["label"];

interface AdminSidebarFooterButton {
  /**
   * Label used both for the button text and navigation lookup.
   */
  label: string;
  icon: ComponentType<{ size?: number }>;
}

export interface AdminSidebarProps {
  /**
   * Highlights the menu item of the page that is currently open.
   */
  activeLabel?: AdminSidebarLabel;

  /**
   * Called after a menu item is chosen.
   */
  onNavigate?: () => void;

  /**
   * Sign out handler owned by the page.
   */
  onLogout: () => void;

  isLoggingOut?: boolean;
  logoutError?: string | null;

  /**
   * Limits the menu to these labels (e.g. moderators).
   * Defaults to all.
   */
  visibleLabels?: readonly string[];

  /**
   * Optional manual count pills for other navigation items.
   *
   * Reports always uses the shared pending-report count.
   */
  badges?: Partial<Record<AdminSidebarLabel, number>>;

  /**
   * Overrides the "Preview of the System" footer button.
   */
  footerButton?: AdminSidebarFooterButton;
}

const DEFAULT_FOOTER_BUTTON: AdminSidebarFooterButton = {
  label: "Preview of the System",
  icon: MapPinned,
};

/**
 * The one QRoute admin sidebar.
 *
 * Pending Reports is retrieved through the shared
 * AdminPendingReportsProvider and is therefore consistent
 * across all admin pages.
 */
export default function AdminSidebar({
  activeLabel,
  onNavigate,
  onLogout,
  isLoggingOut = false,
  logoutError = null,
  visibleLabels,
  badges,
  footerButton = DEFAULT_FOOTER_BUTTON,
}: AdminSidebarProps) {
  const navigate = useNavigate();

  const { totalPendingCount } = useAdminPendingReportCounts();

  const items = visibleLabels
    ? ADMIN_NAVIGATION_ITEMS.filter((item) =>
        visibleLabels.includes(item.label),
      )
    : ADMIN_NAVIGATION_ITEMS;

  const FooterIcon = footerButton.icon;

  const go = (label: string) => {
    onNavigate?.();

    const destination = getAdminNavigationDestination(label);

    if (destination) {
      navigate(destination);
    }
  };

  const sidebarItems = items.map((item) => {
    const destination = getAdminNavigationDestination(item.label);

    return {
      label: item.label,
      icon: item.icon,

      // The Reports badge is always sourced from the shared provider.
      // Other navigation items retain their optional manual badges.
      badge:
        item.label === "Reports"
          ? totalPendingCount
          : badges?.[item.label],

      disabled: !destination,

      title: destination
        ? item.label === "Reports"
          ? `Reports — ${totalPendingCount} pending`
          : item.label
        : `${item.label} is unavailable in the current system.`,
    };
  });

  return (
    <Sidebar
      ariaLabel="QRoute admin sidebar"
      zIndexClassName="z-40"
      menuLabel="Menu"
      logo={
        <>
          {/* Collapsed: Q icon only */}
          <img
            src={qrouteQIcon}
            alt="QRoute"
            className="mx-auto h-9 w-9 shrink-0 object-contain sm:h-10 sm:w-10 lg:hidden"
          />

          {/* Expanded: full logo */}
          <img
            src={qrouteWhiteLogo}
            alt="QRoute Logo"
            className="mx-auto hidden h-auto w-55 shrink-0 object-contain pt-20 lg:block"
          />
        </>
      }
      logoTitle="QRoute dashboard"
      onLogoClick={() => go("Dashboard")}
      items={sidebarItems}
      activeItem={activeLabel}
      onItemClick={go}
      compactOnMobile
      footer={
        <>
          <button
            type="button"
            onClick={() => go(footerButton.label)}
            aria-label={footerButton.label}
            title={footerButton.label}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 px-2 py-3 text-sm font-medium transition hover:bg-white/10 lg:px-4"
          >
            <FooterIcon size={17} />
            <span className="hidden lg:inline">
              {footerButton.label}
            </span>
          </button>

          <button
            type="button"
            disabled={isLoggingOut}
            onClick={onLogout}
            aria-label="Sign Out"
            title="Sign Out"
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-red-400/30 bg-red-500/10 px-2 py-3 text-sm font-medium text-red-300 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60 lg:px-4"
          >
            <LogOut size={17} />
            <span className="hidden lg:inline">
              {isLoggingOut ? "Signing Out..." : "Sign Out"}
            </span>
          </button>

          {logoutError && (
            <p
              role="alert"
              className="mt-2 text-center text-xs text-red-300"
            >
              {logoutError}
            </p>
          )}
        </>
      }
    />
  );
}
