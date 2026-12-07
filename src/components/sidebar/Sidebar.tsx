import type { ReactNode } from "react";
import type { SidebarNavigationItem } from "./SidebarNav";
import SidebarHeader from "./SidebarHeader";
import SidebarNav from "./SidebarNav";

export interface SidebarProps {
  logo: ReactNode;
  items: SidebarNavigationItem[];
  onLogoClick: () => void;
  onItemClick: (label: string) => void;
  logoTitle?: string;
  activeItem?: string;
  footer?: ReactNode;
  compactOnMobile?: boolean;
  menuLabel?: string;
  headerSubtitle?: string;
  /** Tailwind z-index class; defaults to the user-side layer. */
  zIndexClassName?: string;
  ariaLabel?: string;
}

export default function Sidebar({
  logo,
  items,
  onLogoClick,
  onItemClick,
  logoTitle,
  activeItem,
  footer,
  compactOnMobile = true,
  menuLabel,
  headerSubtitle,
  zIndexClassName = "z-[4000]",
  ariaLabel = "QRoute sidebar",
}: SidebarProps) {
  return (
    <aside
      aria-label={ariaLabel}
      className={`fixed inset-y-0 left-0 ${zIndexClassName} flex h-screen flex-col overflow-y-auto border-r border-white/10 bg-gradient-to-b from-[#102f4d] to-[#0b223a] text-white shadow-[4px_0_24px_rgba(15,42,71,0.10)] ${compactOnMobile ? "w-[64px] sm:w-[72px] lg:w-[250px]" : "w-[220px] sm:w-[230px] md:w-[240px] lg:w-[250px]"}`}
    >
      <SidebarHeader
        logo={logo}
        onLogoClick={onLogoClick}
        logoTitle={logoTitle}
        compactOnMobile={compactOnMobile}
        subtitle={headerSubtitle}
      />

      <SidebarNav
        items={items}
        activeItem={activeItem}
        onItemClick={onItemClick}
        compactOnMobile={compactOnMobile}
        menuLabel={menuLabel}
      />

      {footer && (
        <div className="mt-auto border-t border-white/10 p-2 pb-5 pt-4 lg:px-4">
          {footer}
        </div>
      )}
    </aside>
  );
}
