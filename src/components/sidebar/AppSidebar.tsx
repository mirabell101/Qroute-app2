import {
  Car,
  Home as HomeIcon,
  LogIn,
  MapPin,
  MessageSquare,
  Settings,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import qrouteWhiteLogo from "@/assets/White Qroute Logo.png";
import qrouteQIcon from "@/assets/qroute-q-icon.png";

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

const BASE_ITEMS: AppSidebarItem[] = [
  { label: "Recents", icon: HomeIcon, path: "/recents" },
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

  const items = BASE_ITEMS;

  const homePath = !currentUserId ? "/" : isAdmin ? "/admin/base" : "/home";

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

  const footer = !currentUserId ? (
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
      activeItem={activeItem}
      onItemClick={handleItemClick}
      compactOnMobile
      footer={footer}
    />
  );
}
