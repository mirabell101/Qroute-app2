
import type { ReactNode } from "react";

export interface SidebarHeaderProps {
  logo: ReactNode;
  onLogoClick: () => void;
  logoTitle?: string;
  compactOnMobile?: boolean;
  /** Small caption under the logo (e.g. ADMINISTRATION). */
  subtitle?: string;
}

export default function SidebarHeader({
  logo,
  onLogoClick,
  logoTitle = "QRoute home",
  compactOnMobile = false,
  subtitle,
}: SidebarHeaderProps) {
  return (
    <div className="border-b border-white/10 px-2 pb-5 pt-5 lg:px-5 lg:pb-8 lg:pb-20">
      <button
        type="button"
        onClick={onLogoClick}
        title={logoTitle}
        aria-label={logoTitle}
        className="flex h-12 w-full items-center justify-center rounded-xl px-1 transition-colors duration-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white lg:h-14 lg:px-2"
      >
        <span className="flex h-full w-full items-center justify-center">
          {logo}
        </span>
      </button>

      <p className={`mt-3 px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400 ${
        compactOnMobile ? "hidden lg:block" : "block"
      }`}>
        {subtitle}
      </p>
    </div>
  );
}
