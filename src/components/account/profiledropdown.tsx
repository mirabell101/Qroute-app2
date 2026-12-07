
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, LogOut, UserRound, Award } from "lucide-react";

import AccountAvatar from "@/components/account/AccountAvatar";
import { useAccountProfile } from "@/components/account/accountProfileStore";

interface ProfileDropdownProps {
  currentUserId: string | null;
  onLogout: () => Promise<void>;
}

export default function ProfileDropdown({
  currentUserId,
  onLogout,
}: ProfileDropdownProps) {
  const navigate = useNavigate();

  const { account, userId: profileUserId } = useAccountProfile();

  const profileAccount =
    profileUserId === currentUserId ? account : null;

  const [showMenu, setShowMenu] = useState(false);
  const [showSignInPrompt, setShowSignInPrompt] = useState(false);
const [loggingOut, setLoggingOut] = useState(false);
const [logoutError, setLogoutError] = useState<string | null>(null);

  const handleLogout = async () => {
    if (loggingOut) return;

    setLoggingOut(true);

    try {
      await onLogout();
      window.location.href = "/";
} catch (cause: unknown) {
  setLogoutError(
    cause instanceof Error
      ? cause.message
      : "Unable to sign out. Please try again."
  );
  setLoggingOut(false);
}
  };

  return (
    <>
      <div className="relative flex shrink-0 items-center">
        <button
          type="button"
onClick={() => {
  setShowMenu((previous) => !previous);
  setLogoutError(null);
}}
          title="Profile"
          aria-expanded={showMenu}
          className="
            flex h-[44px] w-[44px] shrink-0 items-center justify-center
            rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.15)]
            transition-all duration-200
            hover:scale-105 hover:bg-gray-100
            hover:shadow-[0_4px_12px_rgba(0,0,0,0.22)]
          "
        >
          <AccountAvatar
            key={currentUserId}
            account={profileAccount}
            className="h-full w-full"
            iconSize={21}
          />
        </button>

        {showMenu && (
          <div
            className={`
              absolute right-0 top-[58px] z-[4000]
              ${currentUserId ? "w-[170px]" : "w-[150px]"} rounded-xl border border-gray-100
              bg-white p-2 shadow-[0_4px_15px_rgba(0,0,0,0.18)]
            `}
          >
            {!currentUserId ? (
              /* Visitors only get a Sign In button */
              <button
                type="button"
                onClick={() => {
                  setShowMenu(false);
                  window.location.href = "/login";
                }}
                className="
                  w-full rounded-lg px-3 py-2 text-left
                  text-[13px] font-medium text-gray-700
                  transition-colors hover:bg-gray-100
                "
              >
                Sign In
              </button>
            ) : (
              <>
            <button
              type="button"
              onClick={() => {
                setShowMenu(false);
                navigate("/profile");
              }}
              className="
                flex w-full items-center gap-2 rounded-lg
                px-3 py-2 text-left text-[13px] font-medium
                text-gray-700 transition-colors hover:bg-gray-100
              "
            >
              <UserRound size={16} />
              Account
            </button>

            <button
              type="button"
              onClick={() => {
                setShowMenu(false);

                if (currentUserId) {
                  navigate("/points-badges");
                } else {
                  setShowSignInPrompt(true);
                }
              }}
              className="
                mt-1 flex w-full items-center gap-2 rounded-lg
                px-3 py-2 text-left text-[13px] font-medium
                text-gray-700 transition-colors hover:bg-gray-100
              "
            >
              <Award size={16} />
              Badges
            </button>

            <button
              type="button"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
            className="
  mt-1 flex w-full items-center gap-2 rounded-lg
  px-3 py-2 text-left text-[13px] font-medium
  text-red-600 transition-colors hover:bg-red-50
  disabled:cursor-not-allowed disabled:opacity-50
"
            >
            <LogOut size={16} className="text-red-600" />
              {loggingOut ? "Signing out..." : "Sign Out"}
            </button>
            {logoutError && (
  <p role="alert" className="mt-2 px-2 text-xs text-red-600">
    {logoutError}
  </p>
)}
              </>
            )}
          </div>
        )}
      </div>

      {showSignInPrompt && (
        <div className="
          fixed inset-0 z-[5000] flex items-center
          justify-center bg-black/40 p-4
        ">
          <div className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-gray-900">
              Sign in required
            </h2>

            <p className="mt-2 text-sm text-gray-600">
              Please sign in to view your QPoints and badges.
            </p>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSignInPrompt(false)}
                className="
                  rounded-lg px-4 py-2 text-sm font-medium
                  text-gray-600 hover:bg-gray-100
                "
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowSignInPrompt(false);
                  navigate("/signin");
                }}
                className="
                  rounded-lg bg-[#0f2a47] px-4 py-2
                  text-sm font-medium text-white
                  hover:bg-[#183b60]
                "
              >
                Sign In
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
