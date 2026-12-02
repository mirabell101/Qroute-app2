import type { LucideIcon } from "lucide-react";
import SidebarNavItem from "./SidebarNavItem";

export interface SidebarNavigationItem {
  label: string;
  icon: LucideIcon;
}

export interface SidebarNavProps {
  items: SidebarNavigationItem[];
  activeItem?: string;
  onItemClick: (label: string) => void;
  compactOnMobile?: boolean;
}

export default function SidebarNav({
  items,
  activeItem,
  onItemClick,
  compactOnMobile = false,
}: SidebarNavProps) {
  return (
    <nav aria-label="Main navigation" className="flex w-full flex-col gap-1.5 px-2 pt-5 lg:px-3 lg:pt-6">
      <p className={`mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400 ${compactOnMobile ? "hidden lg:block" : "block"}`}>
        Menu
      </p>
      {items.map((item) => (
        <SidebarNavItem
          key={item.label}
          label={item.label}
          icon={item.icon}
          active={activeItem === item.label}
          compactOnMobile={compactOnMobile}
          onClick={() => onItemClick(item.label)}
        />
      ))}
    </nav>
  );
}
