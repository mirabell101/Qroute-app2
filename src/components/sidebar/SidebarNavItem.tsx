
import type { LucideIcon } from "lucide-react";

export interface SidebarNavItemProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  active?: boolean;
  compactOnMobile?: boolean;

  /**
   * Count pill shown on the right.
   * A configured zero is displayed as well.
   */
  badge?: number;

  /**
   * Greys the item out and blocks clicks.
   */
  disabled?: boolean;

  /**
   * Overrides the hover tooltip.
   */
  title?: string;
}

export default function SidebarNavItem({
  label,
  icon: Icon,
  onClick,
  active = false,
  compactOnMobile = false,
  badge,
  disabled = false,
  title,
}: SidebarNavItemProps) {
  const showBadge =
    !disabled &&
    typeof badge === "number" &&
    Number.isSafeInteger(badge) &&
    badge >= 0;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={
        showBadge
          ? `${label}, ${badge} pending reports`
          : label
      }
      aria-current={active ? "page" : undefined}
      title={title ?? label}
      className={`group relative flex h-12 w-full items-center justify-center rounded-xl px-2 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white lg:justify-start lg:px-3 ${
        disabled
          ? "cursor-not-allowed font-medium text-slate-400"
          : active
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

      <span
        className={`ml-3 whitespace-nowrap text-[14px] ${
          compactOnMobile ? "hidden lg:inline" : "inline"
        }`}
      >
        {label}
      </span>

      {disabled && (
        <span
          className={`ml-auto text-[10px] ${
            compactOnMobile ? "hidden lg:inline" : "inline"
          }`}
        >
          Unavailable
        </span>
      )}

      {(showBadge || active) && (
        <span
          className={`ml-auto items-center gap-2 ${
            compactOnMobile ? "hidden lg:flex" : "flex"
          }`}
        >
          {showBadge && (
            <span className="min-w-5 rounded-full bg-orange-500 px-2 py-0.5 text-center text-[10px] font-bold text-white tabular-nums">
              {badge}
            </span>
          )}

          {active && (
            <span className="h-1.5 w-1.5 rounded-full bg-[#0f2a47]" />
          )}
        </span>
      )}

      {/* Collapsed sidebar: display the actual count, not just a dot. */}
      {showBadge && compactOnMobile && (
        <span
          aria-hidden="true"
          className="absolute right-1 top-0.5 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-orange-500 px-1 text-[9px] font-bold leading-none text-white tabular-nums lg:hidden"
        >
          {badge}
        </span>
      )}
    </button>
  );
}
