
import { useState } from "react";
import {
  Car,
  Home as HomeIcon,
  MapPin,
  MessageSquare,
  Bell,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import MapSidebar from "@/components/map-layout/MapSidebar";
import MapHeader from "@/components/map-layout/MapHeader";

import qrouteWhiteLogo from "@/assets/White Qroute Logo.png";

import type { RecentSearchKind } from "@/lib/recentSearches";
import { useRecentSearches } from "@/components/recent-searches/recentSearchesStore";
import ProfileDropdown from "@/components/account/profiledropdown";

interface RecentSearchesProps {
  currentUserId: string | null;
  onLogout: () => Promise<void>;
}

const navItems = [
  { label: "Recents", icon: HomeIcon },
  { label: "Saved", icon: MapPin },
  { label: "Your Contribution", icon: Car },
  { label: "Community", icon: MessageSquare },
];

const getKindLabel = (kind: RecentSearchKind): string =>
  kind === "route" ? "Route" : kind === "stop" ? "Stop" : "Terminal";

const formatSearchedAt = (searchedAt: number): string =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(searchedAt));

export default function RecentSearches({
  currentUserId,
  onLogout,
}: RecentSearchesProps) {
  const navigate = useNavigate();

  const [showLoginPrompt, setShowLoginPrompt] = useState(false);

  const { items, loading, error, remove, clear, retrySync } =
    useRecentSearches();

  const mapPath = currentUserId ? "/home" : "/";

  // SIDEBAR NAVIGATION
  const handleNavigation = (label: string) => {
    switch (label) {
      case "Recents":
        navigate("/recents");
        break;

      case "Saved":
        if (currentUserId) {
          navigate("/saved");
        } else {
          setShowLoginPrompt(true);
        }
        break;

      case "Your Contribution":
        if (currentUserId) {
          navigate("/contribution");
        } else {
          setShowLoginPrompt(true);
        }
        break;

      case "Community":
        navigate("/community");
        break;

      default:
        break;
    }
  };

  const handleSelect = (item: (typeof items)[number]) => {
    navigate(mapPath, {
      state: {
        savedSelection: {
          kind: item.kind,
          targetId: item.targetId,
        },
      },
    });
  };

  const handleRemove = (item: (typeof items)[number]) => {
    void remove(item.kind, item.targetId);
  };

  const handleClearAll = () => {
    if (
      !window.confirm(
        "Clear all recent searches? This cannot be undone."
      )
    ) {
      return;
    }

    void clear();
  };

  return (
    <div className="min-h-screen bg-[#f7f7f7]">
      {/* SIDEBAR */}
      <MapSidebar
        logo={
          <img
            src={qrouteWhiteLogo}
            alt="Qroute"
            className="mx-auto h-auto w-55 shrink-0 object-contain pt-20"
          />
        }
        logoTitle="Home"
        onLogoClick={() => navigate(mapPath)}
        items={navItems}
        activeItem="Recents"
        onItemClick={handleNavigation}
        footer={
          !currentUserId ? (
            <button
              type="button"
              onClick={() => {
                window.location.href = "/login";
              }}
              className="
                flex h-[40px] w-full mx-auto
                items-center justify-center rounded-xl px-1
                bg-[#d9dee3] text-xs font-semibold text-[#0f2a47] lg:w-[160px] lg:text-sm
                transition-all duration-200
                hover:-translate-y-0.5 hover:bg-white
              "
            >
              Sign In
            </button>
          ) : undefined
        }
      />

      {/* HEADER */}
      <MapHeader
        title="Recent Searches"
        description="Your recently selected routes, stops, and terminals."
      >
        <div className="relative flex shrink-0 items-center justify-end gap-3">
          <button
            type="button"
            title="Notifications"
            aria-label="Notifications"
            className="flex h-10 w-10 items-center justify-center rounded-full text-gray-600 transition hover:bg-gray-100"
          >
            <Bell size={20} strokeWidth={2} />
          </button>

          <ProfileDropdown
            currentUserId={currentUserId}
            onLogout={onLogout}
          />
        </div>
      </MapHeader>

      {/* MAIN CONTENT */}
      <main className="min-h-screen pl-[84px] pr-4 pt-[115px] pb-10 sm:pl-[92px] sm:pr-8 lg:pl-[270px]">
        <div className="mx-auto max-w-5xl">
          <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">
                Your Recent Searches
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                Reopen routes, stops, and terminals you recently selected.
              </p>

              <p className="mt-2 text-sm text-gray-500">
                {currentUserId
                  ? "Showing up to 25 recent searches. Your search history is kept for 30 days only and saved to your account."
                  : "Showing up to 25 recent searches. Your search history is kept for 30 days only. Clearing your browser or website data will permanently remove your search history."}
              </p>
            </div>

            {items.length > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="self-start rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-white"
              >
                Clear All
              </button>
            )}
          </header>

          {/* ERROR STATE */}
          {error && (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center gap-3 rounded-lg bg-red-50 p-4 text-sm text-red-800"
            >
              <span>{error}</span>

              {currentUserId && (
                <button
                  type="button"
                  onClick={() => void retrySync()}
                  className="font-semibold underline"
                >
                  Retry sync
                </button>
              )}
            </div>
          )}

          {/* RECENT SEARCHES */}
          {loading ? (
            <p
              role="status"
              className="rounded-xl bg-white p-6 text-sm text-gray-500 shadow-sm"
            >
              Loading recent searches...
            </p>
          ) : items.length === 0 ? (
            <p className="rounded-xl bg-white p-6 text-sm text-gray-500 shadow-sm">
              Search for a route, stop, or terminal and select a result to see
              it here.
            </p>
          ) : (
            <ul className="space-y-3">
              {items.map((item) => {
                const key = `${item.kind}:${item.targetId}`;
                const label = getKindLabel(item.kind);

                return (
                  <li
                    key={key}
                    className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-gray-900">
                        {item.name}
                      </p>

                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">
                        <span>{label}</span>
                        <span aria-hidden="true">·</span>
                        <time
                          dateTime={new Date(item.searchedAt).toISOString()}
                        >
                          {formatSearchedAt(item.searchedAt)}
                        </time>
                      </div>
                    </div>

                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelect(item)}
                        className="rounded-lg bg-[#0f2a47] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#183b60]"
                      >
                        View on map
                      </button>

                      <button
                        type="button"
                        aria-label={`Remove ${item.name} from recent searches`}
                        onClick={() => handleRemove(item)}
                        className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50"
                      >
                        Remove
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </main>

      {/* VISITOR SIGN-IN PROMPT */}
      {showLoginPrompt && (
        <div className="fixed inset-0 z-[5000] flex items-center justify-center bg-black/30">
          <div className="w-[320px] rounded-xl bg-white p-6 text-center shadow-[0_4px_20px_rgba(0,0,0,0.2)]">
            <h2 className="text-[18px] font-semibold text-gray-900">
              Sign in to access this
            </h2>

            <p className="mt-2 text-[12px] leading-relaxed text-gray-600">
              Please log in or sign in to your QRoute account to access this
              feature.
            </p>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setShowLoginPrompt(false)}
                className="h-9 flex-1 rounded-[6px] border border-gray-300 bg-white text-[11px] font-medium text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowLoginPrompt(false);
                  window.location.href = "/login";
                }}
                className="h-9 flex-1 rounded-[6px] bg-[#6355F5] text-[11px] font-medium text-white hover:bg-[#5547E8]"
              >
                Sign In
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
