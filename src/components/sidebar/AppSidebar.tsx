import {
  Car,
  Clock,
  Home as HomeIcon,
  LogIn,
  LogOut,
  MapPin,
  MessageSquare,
  Settings,
} from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import qrouteWhiteLogo from "@/assets/White Qroute Logo.png";
import qrouteQIcon from "@/assets/qroute-q-icon.png";
import { logoutCurrentDevice } from "@/lib/authLogout";

import Sidebar from "./Sidebar";
import type { SidebarNavigationItem } from "./SidebarNav";

// ==================================================
// NAVIGATION (single source of truth)
// ==================================================

interface AppSidebarItem extends SidebarNavigationItem {
  path: string;
  /** Guests are asked to sign in before opening this item. */
  requiresLogin?: boolean;
}

/** Highlights the right menu item from the URL when a page doesn't pass activeItem. */
function getActiveItemFromPath(pathname: string): AppSidebarActiveItem | undefined {
  if (pathname === "/" || pathname === "/home" || pathname === "/base" || pathname === "/admin/base") return "Home";
  if (pathname.startsWith("/recents")) return "Recents";
  if (pathname.startsWith("/saved")) return "Saved";
  if (pathname.startsWith("/contribution")) return "Your Contribution";
  if (pathname.startsWith("/community")) return "Community";
  return undefined;
}

/** Role-aware destination of the Home button (visitor, registered user, admin). */
function getHomePath(currentUserId: string | null, isAdmin: boolean): string {
  if (!currentUserId) return "/";
  return isAdmin ? "/admin/base" : "/home";
}

const BASE_ITEMS: AppSidebarItem[] = [
  { label: "Recents", icon: Clock, path: "/recents" },
  { label: "Saved", icon: MapPin, path: "/saved", requiresLogin: true },
  {
    label: "Your Contribution",
    icon: Car,
    path: "/contribution",
    requiresLogin: true,
  },
  { label: "Community", icon: MessageSquare, path: "/community" },
];

export type AppSidebarActiveItem =
  | "Home"
  | "Recents"
  | "Saved"
  | "Your Contribution"
  | "Community";

export interface AppSidebarProps {
  /** Signed-in user id, or null for visitors. */
  currentUserId: string | null;
  /** Admins get the Manage Site button on every page. */
  isAdmin?: boolean;
  activeItem?: AppSidebarActiveItem;
  /** Overrides the default logo destination (e.g. refresh on map pages). */
  onLogoClick?: () => void;
  logoTitle?: string;
  /** Called when a visitor opens an item that requires login. */
  onRequireLogin?: () => void;
}

/**
 * The one QRoute sidebar. Every page renders this component so the logo,
 * menu items and footer buttons are identical throughout the app.
 */
export default function AppSidebar({
  currentUserId,
  isAdmin = false,
  activeItem,
  onLogoClick,
  logoTitle = "Home",
  onRequireLogin,
}: AppSidebarProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const currentActiveItem = activeItem ?? getActiveItemFromPath(pathname);

  const homePath = getHomePath(currentUserId, isAdmin);

  // Sign out (same behaviour as the admin sidebar)
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    setLogoutError(null);

    try {
      await logoutCurrentDevice();
      // Same as the profile dropdown: go straight to the visitor home page.
      window.location.href = "/";
    } catch (error: unknown) {
      setLogoutError(
        error instanceof Error
          ? error.message
          : "Unable to sign out. Please try again.",
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  const signOutButton = (
    <>
      <button
        type="button"
        disabled={isLoggingOut}
        onClick={() => void handleLogout()}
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
        <p role="alert" className="mt-2 text-center text-xs text-red-300">
          {logoutError}
        </p>
      )}
    </>
  );

  // Home is first for everyone: visitors, registered users and admins.
  const items: AppSidebarItem[] = [
    { label: "Home", icon: HomeIcon, path: homePath },
    ...BASE_ITEMS,
  ];

  const handleItemClick = (label: string) => {
    const item = items.find((navigationItem) => navigationItem.label === label);

    if (!item) return;

    if (item.requiresLogin && !currentUserId) {
      if (onRequireLogin) {
        onRequireLogin();
      } else {
        navigate("/login");
      }
      return;
    }

    navigate(item.path);
  };

  const footerTop = !currentUserId ? (
    <button
      type="button"
      onClick={() => {
        window.location.href = "/login";
      }}
      title="Sign In"
      aria-label="Sign In"
      className="
        mx-auto flex h-[40px] w-full
        items-center justify-center rounded-xl px-1
        bg-[#d9dee3] text-xs font-semibold text-[#0f2a47] lg:w-[160px] lg:text-sm
        transition-all duration-200
        hover:-translate-y-0.5 hover:bg-white
      "
    >
      <LogIn
        size={18}
        strokeWidth={2}
        aria-hidden="true"
        className="shrink-0 lg:hidden"
      />
      <span className="hidden lg:inline">Sign In</span>
    </button>
  ) : isAdmin ? (
    <button
      type="button"
      onClick={() => navigate("/admin/dashboard")}
      title="Manage Site"
      aria-label="Manage Site"
      className="
        group mx-auto flex h-[40px] w-full
        items-center justify-center gap-2 rounded-xl px-1
        bg-[#d9dee3] font-semibold text-[#0f2a47] lg:w-[160px]
        transition-all duration-200
        hover:-translate-y-0.5 hover:bg-white
      "
    >
      <Settings
        size={16}
        strokeWidth={2}
        aria-hidden="true"
        className="shrink-0 transition-transform duration-200 group-hover:rotate-45"
      />
      <span className="hidden text-[13px] lg:inline">Manage Site</span>
    </button>
  ) : undefined;

  // Visitors only see Sign In. Signed-in users also get Sign Out.
  const footer = !currentUserId ? (
    footerTop
  ) : (
    <>
      {footerTop}
      {signOutButton}
    </>
  );

  return (
    <Sidebar
      logo={
        <>
          {/* Collapsed: Q icon only */}
          <img
            src={qrouteQIcon}
            alt="Qroute"
            className="mx-auto h-9 w-9 shrink-0 object-contain sm:h-10 sm:w-10 lg:hidden"
          />

          {/* Expanded: full logo */}
          <img
            src={qrouteWhiteLogo}
            alt="Qroute"
            className="mx-auto hidden h-auto w-55 shrink-0 object-contain pt-20 lg:block"
          />
        </>
      }
      logoTitle={logoTitle}
      onLogoClick={onLogoClick ?? (() => navigate(homePath))}
      items={items}
      activeItem={currentActiveItem}
      onItemClick={handleItemClick}
      compactOnMobile
      footer={footer}
    />
  );
}
