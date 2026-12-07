import { useEffect, useRef, useState } from "react";
import { LogOut } from "lucide-react";

import AccountAvatar from "@/components/account/AccountAvatar";

type AdminAccount = Parameters<typeof AccountAvatar>[0]["account"];

interface AdminProfileMenuProps {
  account: AdminAccount;
  name: string;
  email: string;
  onLogout: () => void;
  isLoggingOut?: boolean;
  logoutError?: string | null;
}

/**
 * Admin header profile (avatar + name + email). Clicking it opens a small
 * dropdown with Sign Out, same look as the user-side profile dropdown.
 */
export default function AdminProfileMenu({
  account,
  name,
  email,
  onLogout,
  isLoggingOut = false,
  logoutError = null,
}: AdminProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Profile"
        className="flex items-center gap-2.5 rounded-xl p-1 text-left transition-colors hover:bg-slate-100"
      >
        <AccountAvatar
          account={account}
          className="h-10 w-10 bg-[#DCE9F7] font-bold text-[#102E4D]"
          iconSize={20}
        />

        <div className="hidden text-left sm:block">
          <p className="text-sm font-semibold text-slate-800">{name}</p>
          <p
            className="max-w-[180px] truncate text-xs text-slate-500"
            title={email}
          >
            {email}
          </p>
        </div>
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[56px] z-[4000] w-[170px] rounded-xl border border-gray-100 bg-white p-2 shadow-[0_4px_15px_rgba(0,0,0,0.18)]"
        >
          <button
            type="button"
            role="menuitem"
            disabled={isLoggingOut}
            onClick={() => onLogout()}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <LogOut size={16} className="text-red-600" />
            {isLoggingOut ? "Signing out..." : "Sign Out"}
          </button>

          {logoutError && (
            <p role="alert" className="mt-2 px-2 text-xs text-red-600">
              {logoutError}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
