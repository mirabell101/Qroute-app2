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
  /** Mobile drawer state. Desktop always shows the sidebar. */
  open?: boolean;
  /** Called after a menu item is chosen (e.g. to close the mobile drawer). */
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
 */
export default function AdminSidebar({
  activeLabel,
  open = false,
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
      className={`fixed inset-y-0 left-0 z-40 flex w-[250px] flex-col bg-[#102E4D] text-white transition-transform duration-200 md:translate-x-0 ${
        open ? "translate-x-0" : "-translate-x-full"
      }`}
    >
      {/* LOGO */}
      <div className="flex h-[105px] items-center border-b border-white/10 px-7">
        <button
          type="button"
          onClick={() => go("Dashboard")}
          className="text-left"
          aria-label="QRoute dashboard"
        >
          <img
            src={qrouteWhiteLogo}
            alt="QRoute Logo"
            className="h-auto w-[150px] object-contain"
          />

          <p className="mt-0.5 text-xs tracking-wide text-blue-200">
            ADMINISTRATION
          </p>
        </button>
      </div>

      {/* MENU */}
      <div className="px-5 pt-8">
        <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-[2px] text-slate-400">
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
                title={
                  destination
                    ? undefined
                    : `${item.label} is unavailable in the current system.`
                }
                onClick={() => go(item.label)}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm transition ${
                  active
                    ? "bg-[#CFD5DB] font-semibold text-[#102E4D]"
                    : destination
                      ? "text-slate-200 hover:bg-white/10 hover:text-white"
                      : "cursor-not-allowed text-slate-400"
                }`}
              >
                <Icon size={19} strokeWidth={1.8} />

                <span>{item.label}</span>

                {!destination && (
                  <span className="ml-auto text-[10px]">Unavailable</span>
                )}

                {destination && badge > 0 && (
                  <span className="ml-auto rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* FOOTER */}
      <div className="mt-auto p-5">
        <button
          type="button"
          onClick={() => go(footerButton.label)}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 px-4 py-3 text-sm font-medium transition hover:bg-white/10"
        >
          <FooterIcon size={17} />
          {footerButton.label}
        </button>

        <button
          type="button"
          disabled={isLoggingOut}
          onClick={onLogout}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-300 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <LogOut size={17} />

          {isLoggingOut ? "Signing Out..." : "Sign Out"}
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
