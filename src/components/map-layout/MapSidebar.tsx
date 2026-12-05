import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Sidebar } from "@/components/sidebar";

export interface MapSidebarItem {
  label: string;
  icon: LucideIcon;
}

interface MapSidebarProps {
  logo: ReactNode;
  items: MapSidebarItem[];
  onLogoClick: () => void;
  onItemClick: (label: string) => void;
  logoTitle?: string;
  activeItem?: string;
  compactOnMobile?: boolean;
  footer?: ReactNode;
}

/** Backward-compatible map-page adapter for the shared QRoute sidebar. */
export default function MapSidebar(props: MapSidebarProps) {
  return <Sidebar {...props} />;
}
