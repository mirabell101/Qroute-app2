
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import NotificationBell from "@/components/notifications/NotificationBell";

import {
  TransitMapCanvas,
  TransitMapPanel,
  TransitMapSearch,
  TransitMapStatus,
  useTransitMap,
} from "@/components/transit-map";

import ProfileDropdown from "@/components/account/profiledropdown";
import { parseSavedMapSelection } from "@/lib/routeMap";
import { parseCommunityMapLocation } from "@/lib/communityMapLocation";

import { AppSidebar } from "@/components/sidebar";
import VehicleFilterBar from "@/components/map-layout/VehicleFilterBar";

interface HomeProps {
  currentUserId: string | null;
  isAdmin?: boolean;
  onLogout: () => Promise<void>;
}

export default function Home({
  currentUserId,
  isAdmin = false,
  onLogout,
}: HomeProps) {
  const map = useTransitMap(currentUserId);

  const location = useLocation();
  const navigate = useNavigate();

  const handledSavedSelection = useRef<string | null>(null);

  const savedSelection = parseSavedMapSelection(location.state);

  const savedSelectionKey = savedSelection
    ? savedSelection.bookmarkId !== null
      ? `bookmark:${savedSelection.bookmarkId}`
      : `${savedSelection.kind}:${savedSelection.targetId}`
    : null;

  useEffect(() => {
    if (
      !savedSelection ||
      !savedSelectionKey ||
      handledSavedSelection.current === savedSelectionKey ||
      map.routesLoading ||
      map.terminalsLoading
    ) {
      return;
    }

    handledSavedSelection.current = savedSelectionKey;

    map.handleSavedItemSelect(savedSelection);

    navigate("/home", { replace: true, state: null });
  }, [
    map,
    navigate,
    savedSelection,
    savedSelectionKey,
  ]);

  useEffect(() => {
    const pinnedLocation = parseCommunityMapLocation(location.state);
    if (!pinnedLocation) return;

    map.handleCommunityMapLocation(
      pinnedLocation.latitude,
      pinnedLocation.longitude,
      pinnedLocation.label,
    );

    navigate("/home", { replace: true, state: null });
  }, [location.state, map, navigate]);

  const handleNavigation = (name: string) => {
    switch (name) {
      case "Recents":
        navigate("/recents");
        break;
      case "Saved":
        navigate("/saved");
        break;
      case "Your Contribution":
        navigate("/contribution");
        break;
      case "Community":
        navigate("/community");
        break;
      default:
        break;
    }
  };

  const handleGoHome = () => {
    navigate("/home");
  };

  return (
    <main className="relative h-screen w-full overflow-hidden bg-white">
      {/* MAP */}
      <TransitMapCanvas map={map} />

      {/* LOCATION + TERMINAL STATUS */}
      <TransitMapStatus
        map={map}
        terminalStatusClassName="
          absolute bottom-5 left-[76px] z-[3000]
          max-w-sm rounded-xl bg-white px-4 py-3
          text-sm shadow-lg
          sm:left-[84px] lg:left-[274px]
        "
      />

      {/* SHARED SIDEBAR */}
      <AppSidebar
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        activeItem="Home"
        onLogoClick={handleGoHome}
      />

      {/* INDEPENDENT HOME HEADER */}
      <header className="fixed top-0 left-[64px] right-0 z-[3000] flex min-h-[88px] w-auto items-center gap-2 px-2 py-4 sm:min-h-[104px] shadow-sm sm:left-[72px] sm:gap-4 sm:px-6 lg:left-[250px] lg:gap-5 lg:px-6">

        {/* SEARCH */}
        <TransitMapSearch
          map={map}
          className="relative h-[44px] min-w-[96px] max-w-[420px] flex-1 sm:h-[50px] sm:min-w-[220px]"
        />

        {/* VEHICLE FILTERS */}
        <VehicleFilterBar
          transportTypes={map.transportTypes}
          activeVehicleTypeId={map.activeTransportTypeId}
          onSelect={map.handleVehicleFilterSelect}
          onClear={map.clearVehicleFilter}
          disabled={map.transportTypesLoading}
        />

        {/* NOTIFICATION + PROFILE */}
        <div className="relative ml-auto flex h-[55px] shrink-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => handleNavigation("Notifications")}
            title="Notifications"
            className="
              group flex h-[44px] w-[44px] shrink-0 items-center justify-center
              rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.15)]
              transition-all duration-200
              hover:scale-105 hover:bg-gray-100
              hover:shadow-[0_4px_12px_rgba(0,0,0,0.22)]
            "
          >
            <Bell size={18} strokeWidth={2} />
          </button>

          <ProfileDropdown
            currentUserId={currentUserId}
            onLogout={onLogout}
          />
        </div>
      </header>

      {/* PLACE DETAILS + ACTIVE ROUTE + FARES */}
      <TransitMapPanel
        map={map}
        className="
          absolute left-[76px] top-[110px] z-[1500]
          max-h-[calc(100vh-130px)]
          w-[min(360px,calc(100vw-90px))] lg:w-[min(400px,calc(100vw-300px))]
          overflow-y-auto rounded-xl bg-white p-4
          shadow-lg
          sm:left-[84px] lg:left-[274px]
        "
        renderRouteActions={(route) =>
          currentUserId && route.created_by === currentUserId ? (
            <button
              type="button"
              onClick={() => {
                window.location.href = `/contribution?route=${route.id}`;
              }}
              className="
                w-full rounded-full border border-gray-800
                px-3 py-2 text-xs font-semibold text-gray-900
                hover:bg-gray-50
              "
            >
              Edit route
            </button>
          ) : null
        }
      />
    </main>
  );
}
