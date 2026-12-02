import type { LucideIcon } from "lucide-react";

export interface SidebarNavItemProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  active?: boolean;
  compactOnMobile?: boolean;
}

export default function SidebarNavItem({
  label,
  icon: Icon,
  onClick,
  active = false,
  compactOnMobile = false,
}: SidebarNavItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      title={label}
      className={`group flex h-12 w-full items-center justify-center rounded-xl px-2 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white lg:justify-start lg:px-3 ${
        active
          ? "bg-[#e5edf4] font-semibold text-[#0f2a47] shadow-sm"
          : "font-medium text-slate-200 hover:bg-white/10 hover:text-white"
      }`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors">
        <Icon
          size={19}
          strokeWidth={active ? 2.1 : 1.8}
          aria-hidden="true"
          className="transition-transform duration-200 group-hover:scale-105"
        />
      </span>
      <span className={`ml-3 whitespace-nowrap text-[14px] ${compactOnMobile ? "hidden lg:inline" : "inline"}`}>
        {label}
      </span>
      {active && (
        <span className={`ml-auto h-1.5 w-1.5 rounded-full bg-[#0f2a47] ${compactOnMobile ? "hidden lg:block" : "block"}`} />
      )}
    </button>
  );
}
