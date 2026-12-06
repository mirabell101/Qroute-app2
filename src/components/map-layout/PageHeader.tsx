
import type { ReactNode } from "react";
import NotificationBell from "@/components/notifications/NotificationBell";
import { useAccountProfile } from "@/components/account/accountProfileStore";

interface PageHeaderProps {
  title: string;
  description: string;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export default function PageHeader({
  title,
  description,
  actions,
  children,
  className = "",
}: PageHeaderProps) {
  const { userId } = useAccountProfile();
  return (
    
<header
  className={`fixed top-0 right-0 z-[3000] flex min-h-[104px] w-auto items-center justify-between gap-9 border-b border-gray-200 bg-white pl-6 pr-10 py-4 shadow-sm ${className}`}
>
  {/* Page Title */}
  <div className="min-w-0 flex-1">
    <h1 className="text-4xl font-bold leading-tight text-[#12395A]">
      {title}
    </h1>
    <p className="mt-1 text-sm text-gray-500">
      {description}
    </p>
  </div>

  {/* Header Actions */}
  <div className="relative z-[3001] flex shrink-0 items-center justify-end gap-5">
    <NotificationBell currentUserId={userId} />
    {actions}
    {children}
  </div>
</header>

  );
}
