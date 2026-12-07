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

// ============================================================
// TYPES
// ============================================================

interface HomeProps {
  currentUserId: string | null;
  isAdmin?: boolean;
  onLogout: () => Promise<void>;
}

// ============================================================
// HOME
// ============================================================

export default function Home({
  currentUserId,
  isAdmin = false,
  onLogout,
}: HomeProps) {
  // ==========================================================
  // ROUTER
  // ==========================================================

  const location = useLocation();
  const navigate = useNavigate();

  // ==========================================================
  // NAVIGATION STATE
  // ==========================================================

  const savedSelection = parseSavedMapSelection(location.state);

  const pinnedLocation = parseCommunityMapLocation(location.state);

  // ----------------------------------------------------------
  // SAVED SELECTION IDENTITY
  // ----------------------------------------------------------

  const savedSelectionKey = savedSelection
    ? savedSelection.bookmarkId !== null
      ? `bookmark:${savedSelection.bookmarkId}`
      : `${savedSelection.kind}:${savedSelection.targetId}`
    : null;

  /**
   * Include the React Router location key so reopening the same
   * bookmark in a new navigation is treated as a new selection.
   */
  const savedSelectionAttemptKey = savedSelectionKey
    ? `${location.key}:${savedSelectionKey}`
    : null;

  // ----------------------------------------------------------
  // COMMUNITY LOCATION IDENTITY
  // ----------------------------------------------------------

  const pinnedLocationKey = pinnedLocation
    ? JSON.stringify([
        pinnedLocation.latitude,
        pinnedLocation.longitude,
        pinnedLocation.label,
      ])
    : null;

  const communityLocationAttemptKey = pinnedLocationKey
    ? `${location.key}:${pinnedLocationKey}`
    : null;

  // ==========================================================
  // TRANSIT MAP CONTROLLER
  // ==========================================================

  /**
   * Initial GPS centering must not override an explicit navigation target.
   *
   * - Saved bookmark: disabled.
   * - Community map location: disabled.
   * - Ordinary Home navigation: enabled.
   *
   * useTransitMap captures this preference once per mount, so clearing
   * React Router state after handling a selection cannot enable GPS
   * centering again.
   */
  const map = useTransitMap(currentUserId, {
    initialLocationCenterEnabled:
      !savedSelection && !pinnedLocation,
  });

  // ==========================================================
  // LATEST REFERENCES
  // ==========================================================

  /**
   * The map controller is recreated on each render.
   *
   * These refs allow navigation effects to use the latest controller
   * without depending on the entire controller object.
   */
  const mapRef = useRef(map);
  mapRef.current = map;

  const savedSelectionRef = useRef(savedSelection);
  savedSelectionRef.current = savedSelection;

  const pinnedLocationRef = useRef(pinnedLocation);
  pinnedLocationRef.current = pinnedLocation;

  // ==========================================================
  // NAVIGATION HANDLING GUARDS
  // ==========================================================

  const handledSavedSelection = useRef<string | null>(null);

  const handledCommunityLocation = useRef<string | null>(null);

  // ==========================================================
  // RESTORE SAVED MAP SELECTION
  // ==========================================================

  useEffect(() => {
    const selection = savedSelectionRef.current;

    if (
      !selection ||
      !savedSelectionAttemptKey ||
      handledSavedSelection.current === savedSelectionAttemptKey ||
      map.routesLoading ||
      map.terminalsLoading
    ) {
      return;
    }

    // Mark this navigation as handled before invoking controller actions.
    handledSavedSelection.current = savedSelectionAttemptKey;

    // Restore the selected bookmark using the latest map controller.
    mapRef.current.handleSavedItemSelect(selection);

    // Consume navigation state so refreshing or rerendering does not
    // repeatedly restore the same saved selection.
    navigate("/home", {
      replace: true,
      state: null,
    });
  }, [
    savedSelectionAttemptKey,
    map.routesLoading,
    map.terminalsLoading,
    navigate,
  ]);

  // ==========================================================
  // RESTORE COMMUNITY MAP LOCATION
  // ==========================================================

  useEffect(() => {
    const pinned = pinnedLocationRef.current;

    if (
      !pinned ||
      !communityLocationAttemptKey ||
      handledCommunityLocation.current === communityLocationAttemptKey
    ) {
      return;
    }

    /**
     * Saved map selections take priority if navigation state
     * unexpectedly contains both types of selection.
     */
    if (savedSelectionRef.current) {
      return;
    }

    handledCommunityLocation.current = communityLocationAttemptKey;

    mapRef.current.handleCommunityMapLocation(
      pinned.latitude,
      pinned.longitude,
      pinned.label,
    );

    // Consume the community navigation state after applying the pin.
    navigate("/home", {
      replace: true,
      state: null,
    });
  }, [
    communityLocationAttemptKey,
    navigate,
  ]);

  // ==========================================================
  // HOME NAVIGATION
  // ==========================================================

  const handleGoHome = () => {
    navigate("/home");
  };

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <main className="relative h-screen w-full overflow-hidden bg-white">

      {/* ==================================================
          MAP
      ================================================== */}

      <TransitMapCanvas map={map} />

      {/* ==================================================
          LOCATION + TERMINAL STATUS
      ================================================== */}

      <TransitMapStatus
        map={map}
        terminalStatusClassName="
          absolute bottom-5 left-[76px] z-[3000]
          max-w-sm rounded-xl bg-white px-4 py-3
          text-sm shadow-lg
          sm:left-[84px] lg:left-[274px]
        "
      />

      {/* ==================================================
          SHARED SIDEBAR
      ================================================== */}

      <AppSidebar
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        activeItem="Home"
        onLogoClick={handleGoHome}
      />

      {/* ==================================================
          INDEPENDENT HOME HEADER
      ================================================== */}

      <header
        className="
          fixed top-0 left-[64px] right-0 z-[3000]
          flex min-h-[88px] w-auto items-center
          gap-2 px-2 py-4 shadow-sm
          sm:left-[72px] sm:min-h-[104px] sm:gap-4 sm:px-6
          lg:left-[250px] lg:gap-5 lg:px-6
        "
      >

        {/* SEARCH */}

        <TransitMapSearch
          map={map}
          className="
            relative h-[44px] min-w-[96px]
            max-w-[420px] flex-1
            sm:h-[50px] sm:min-w-[220px]
          "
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

        <div
          className="
            relative ml-auto flex h-[55px]
            shrink-0 items-center gap-2
            sm:gap-3
          "
        >
          <NotificationBell currentUserId={currentUserId} />

          <ProfileDropdown
            currentUserId={currentUserId}
            onLogout={onLogout}
          />
        </div>
      </header>

      {/* ==================================================
          PLACE DETAILS + ACTIVE ROUTE + FARES
      ================================================== */}

      <TransitMapPanel
        map={map}
        className="
          absolute left-[76px] top-[110px] z-[1500]
          max-h-[calc(100vh-130px)]
          w-[min(360px,calc(100vw-90px))]
          overflow-y-auto rounded-xl bg-white p-4
          shadow-lg
          sm:left-[84px]
          lg:left-[274px]
          lg:w-[min(400px,calc(100vw-300px))]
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