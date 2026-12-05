
import type { ReactNode } from "react";
import PageHeader from "@/components/map-layout/PageHeader";

interface MapHeaderProps {
  children: ReactNode;
  title?: string;
  description?: string;
}

export default function MapHeader({
  children,
  title,
  description,
}: MapHeaderProps) {
  return (
    <PageHeader
      title={title ?? "Explore Routes"}
      description={
        description ?? "Find routes, stops, and terminals around you."
      }
      className="left-[64px] right-0 w-auto sm:left-[72px] lg:left-[250px]"
    >
      {children}
    </PageHeader>
  );
}
