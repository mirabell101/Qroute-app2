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
import { getAdminNavigationDestination } from "@/pages/admin/adminNavigation";

// ==================================================
// NAVIGATION (single source of truth for every admin page)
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
  /** Label used both for the button text and the navigation lookup. */
  label: string;
  icon: ComponentType<{ size?: number }>;
}

export interface AdminSidebarProps {
  /** Highlights the menu item of the page that is currently open. */
  activeLabel?: AdminSidebarLabel;
  /** Called after a menu item is chosen. */
  onNavigate?: () => void;
  /** Sign out handler owned by the page. */
  onLogout: () => void;
  isLoggingOut?: boolean;
  logoutError?: string | null;
  /** Limits the menu to these labels (e.g. moderators). Defaults to all. */
  visibleLabels?: readonly string[];
  /** Small count pills shown next to a menu item, keyed by label. */
  badges?: Partial<Record<AdminSidebarLabel, number>>;
  /** Overrides the "Preview of the System" footer button. */
  footerButton?: AdminSidebarFooterButton;
}

const DEFAULT_FOOTER_BUTTON: AdminSidebarFooterButton = {
  label: "Preview of the System",
  icon: MapPinned,
};

/**
 * The one QRoute admin sidebar. Every admin page renders this component so
 * the logo, menu, and footer buttons look identical throughout the admin side.
 *
 * Collapse behavior matches the user-side sidebar: it is always visible and
 * shrinks to an icon-only rail on smaller screens (labels appear from `lg` up).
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
      badge: badges?.[item.label] ?? 0,
      disabled: !destination,
      title: destination
        ? item.label
        : `${item.label} is unavailable in the current system.`,
    };
  });

  return (
    <Sidebar
      ariaLabel="QRoute admin sidebar"
      zIndexClassName="z-40"
      menuLabel="Main Menu"
      headerSubtitle="Administration"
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
            className="group mx-auto flex h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[#d9dee3] px-1 font-semibold text-[#0f2a47] transition-all duration-200 hover:-translate-y-0.5 hover:bg-white lg:w-[160px]"
          >
            <FooterIcon size={16} />
            <span className="hidden text-[13px] lg:inline">
              {footerButton.label}
            </span>
          </button>

          <button
            type="button"
            disabled={isLoggingOut}
            onClick={onLogout}
            aria-label="Sign Out"
            title="Sign Out"
            className="mx-auto mt-2 flex h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-red-400/30 bg-red-500/10 px-1 text-[13px] font-semibold text-red-300 transition-all duration-200 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60 lg:w-[160px]"
          >
            <LogOut size={16} />
            <span className="hidden lg:inline">
              {isLoggingOut ? "Signing Out..." : "Sign Out"}
            </span>
          </button>

          {logoutError && (
            <p role="alert" className="mt-2 text-center text-xs text-red-300">
              {logoutError}
            </p>
          )}
        </>
      }
    />
  );
}
