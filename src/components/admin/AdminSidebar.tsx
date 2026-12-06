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

  return (
    <aside
      aria-label="QRoute admin sidebar"
      className="fixed inset-y-0 left-0 z-40 flex h-screen w-[64px] flex-col overflow-y-auto bg-[#102E4D] text-white sm:w-[72px] lg:w-[250px]"
    >
      {/* LOGO */}
      <div className="flex h-[105px] items-center justify-center border-b border-white/10 px-2 lg:justify-start lg:px-7">
        <button
          type="button"
          onClick={() => go("Dashboard")}
          className="flex flex-col items-center text-left lg:items-start"
          aria-label="QRoute dashboard"
          title="QRoute dashboard"
        >
          {/* Collapsed: Q icon only */}
          <img
            src={qrouteQIcon}
            alt="QRoute"
            className="h-9 w-9 object-contain sm:h-10 sm:w-10 lg:hidden"
          />

          {/* Expanded: full logo */}
          <img
            src={qrouteWhiteLogo}
            alt="QRoute Logo"
            className="hidden h-auto w-[150px] object-contain lg:block"
          />

          <p className="mt-0.5 hidden text-xs tracking-wide text-blue-200 lg:block">
            ADMINISTRATION
          </p>
        </button>
      </div>

      {/* MENU */}
      <div className="px-2 pt-6 lg:px-5 lg:pt-8">
        <p className="mb-3 hidden px-3 text-[11px] font-semibold uppercase tracking-[2px] text-slate-400 lg:block">
          Main Menu
        </p>

        <nav className="space-y-1.5">
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.label === activeLabel;
            const destination = getAdminNavigationDestination(item.label);
            const badge = badges?.[item.label] ?? 0;

            return (
              <button
                key={item.label}
                type="button"
                disabled={!destination}
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                title={
                  destination
                    ? item.label
                    : `${item.label} is unavailable in the current system.`
                }
                onClick={() => go(item.label)}
                className={`relative flex w-full items-center justify-center gap-3 rounded-lg px-2 py-3 text-left text-sm transition lg:justify-start lg:px-3 ${
                  active
                    ? "bg-[#CFD5DB] font-semibold text-[#102E4D]"
                    : destination
                      ? "text-slate-200 hover:bg-white/10 hover:text-white"
                      : "cursor-not-allowed text-slate-400"
                }`}
              >
                <Icon size={19} strokeWidth={1.8} />

                <span className="hidden lg:inline">{item.label}</span>

                {!destination && (
                  <span className="ml-auto hidden text-[10px] lg:inline">Unavailable</span>
                )}

                {destination && badge > 0 && (
                  <>
                    <span className="ml-auto hidden rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white lg:inline">
                      {badge}
                    </span>
                    <span
                      aria-hidden="true"
                      className="absolute right-2 top-2 h-2 w-2 rounded-full bg-orange-500 lg:hidden"
                    />
                  </>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* FOOTER */}
      <div className="mt-auto p-2 pb-5 lg:p-5">
        <button
          type="button"
          onClick={() => go(footerButton.label)}
          aria-label={footerButton.label}
          title={footerButton.label}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 px-2 py-3 text-sm font-medium transition hover:bg-white/10 lg:px-4"
        >
          <FooterIcon size={17} />
          <span className="hidden lg:inline">{footerButton.label}</span>
        </button>

        <button
          type="button"
          disabled={isLoggingOut}
          onClick={onLogout}
          aria-label="Sign Out"
          title="Sign Out"
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-red-400/30 bg-red-500/10 px-2 py-3 lg:px-4 text-sm font-medium text-red-300 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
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
      </div>
    </aside>
  );
}
