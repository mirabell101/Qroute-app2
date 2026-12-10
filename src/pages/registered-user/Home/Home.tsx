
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

import {
  parseFareNotificationMapSelection,
  parseSavedMapSelection,
} from "@/lib/routeMap";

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

interface NotificationShortcut {
  relatedEntityType?: unknown;
  relatedEntityId?: unknown;
  metadata?: unknown;
}

type ParsedMapSelection = NonNullable<
  ReturnType<typeof parseSavedMapSelection>
>;

// ============================================================
// NOTIFICATION MAP SELECTION HELPERS
// ============================================================

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function parsePositiveMapTargetId(
  value: unknown,
): number | null {
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" &&
          /^[1-9]\d*$/.test(value)
        ? Number(value)
        : NaN;

  return Number.isSafeInteger(parsed) && parsed > 0
    ? parsed
    : null;
}

/**
 * Converts a route, stop, or terminal notification into the
 * same selection structure already used by saved map items.
 *
 * The actual map controller remains responsible for checking
 * that the requested entity is currently eligible.
 */
function parseNotificationMapSelection(
  state: unknown,
): ParsedMapSelection | null {
  if (!isRecord(state)) {
    return null;
  }

  const shortcut = state.notificationShortcut;

  if (!isRecord(shortcut)) {
    return null;
  }

  const notification =
    shortcut as NotificationShortcut;

  const metadata = isRecord(notification.metadata)
    ? notification.metadata
    : null;

  const rawEntityType =
    notification.relatedEntityType ??
    metadata?.entity_type;

  if (typeof rawEntityType !== "string") {
    return null;
  }

  const entityType = rawEntityType.trim().toLowerCase();

  if (
    entityType !== "route" &&
    entityType !== "stop" &&
    entityType !== "terminal"
  ) {
    return null;
  }

  let targetId = parsePositiveMapTargetId(
    notification.relatedEntityId,
  );

  if (targetId === null && metadata) {
    targetId = parsePositiveMapTargetId(
      metadata.entity_id ??
        metadata.route_id ??
        metadata.stop_id ??
        metadata.terminal_id,
    );
  }

  if (targetId === null) {
    return null;
  }

  return parseSavedMapSelection({
    savedSelection: {
      kind: entityType,
      targetId,
    },
  });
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

  const savedSelection = parseSavedMapSelection(
    location.state,
  );

  const pinnedLocation = parseCommunityMapLocation(
    location.state,
  );

  const notificationMapSelection =
    parseNotificationMapSelection(location.state);

  const fareNotificationSelection =
    parseFareNotificationMapSelection(location.state);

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
  // NOTIFICATION SELECTION IDENTITY
  // ----------------------------------------------------------

  const notificationMapSelectionKey =
    notificationMapSelection
      ? `${notificationMapSelection.kind}:${notificationMapSelection.targetId}`
      : null;

  const notificationMapSelectionAttemptKey =
    notificationMapSelectionKey
      ? `${location.key}:${notificationMapSelectionKey}`
      : null;

  // ----------------------------------------------------------
  // FARE NOTIFICATION IDENTITY
  // ----------------------------------------------------------

  const fareNotificationSelectionKey =
    fareNotificationSelection
      ? JSON.stringify(fareNotificationSelection)
      : null;

  const fareNotificationAttemptKey =
    fareNotificationSelectionKey
      ? `${location.key}:${fareNotificationSelectionKey}`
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
   * Initial GPS centering must not override an explicit
   * navigation target.
   *
   * - Saved bookmark: disabled.
   * - Route/stop/terminal notification: disabled.
   * - Fare notification: disabled.
   * - Community map location: disabled.
   * - Ordinary Home navigation: enabled.
   *
   * useTransitMap captures this preference once per mount.
   * Clearing router state after selecting a target therefore
   * cannot unexpectedly enable initial GPS centering.
   */
  const map = useTransitMap(currentUserId, {
    initialLocationCenterEnabled:
      !savedSelection &&
      !notificationMapSelection &&
      !fareNotificationSelection &&
      !pinnedLocation,
  });

  // ==========================================================
  // LATEST REFERENCES
  // ==========================================================

  /**
   * The map controller is recreated on each render.
   *
   * These refs allow navigation effects to use the latest
   * controller without depending on the entire controller.
   */
  const mapRef = useRef(map);
  mapRef.current = map;

  const savedSelectionRef = useRef(savedSelection);
  savedSelectionRef.current = savedSelection;

  const notificationMapSelectionRef = useRef(
    notificationMapSelection,
  );
  notificationMapSelectionRef.current =
    notificationMapSelection;

  const fareNotificationSelectionRef = useRef(
    fareNotificationSelection,
  );
  fareNotificationSelectionRef.current =
    fareNotificationSelection;

  const pinnedLocationRef = useRef(pinnedLocation);
  pinnedLocationRef.current = pinnedLocation;

  // ==========================================================
  // NAVIGATION HANDLING GUARDS
  // ==========================================================

  const handledSavedSelection =
    useRef<string | null>(null);

  const handledNotificationMapSelection =
    useRef<string | null>(null);

  const handledFareNotification =
    useRef<string | null>(null);

  const handledCommunityLocation =
    useRef<string | null>(null);

  // ==========================================================
  // RESTORE SAVED MAP SELECTION
  // ==========================================================

  useEffect(() => {
    const selection = savedSelectionRef.current;

    if (
      !selection ||
      !savedSelectionAttemptKey ||
      handledSavedSelection.current ===
        savedSelectionAttemptKey ||
      map.routesLoading ||
      map.stopsLoading ||
      map.terminalsLoading
    ) {
      return;
    }

    // Mark this navigation as handled before invoking
    // controller actions.
    handledSavedSelection.current =
      savedSelectionAttemptKey;

    // Restore the selected bookmark using the latest
    // map controller.
    mapRef.current.handleSavedItemSelect(selection);

    // Consume navigation state.
    navigate("/home", {
      replace: true,
      state: null,
    });
  }, [
    savedSelectionAttemptKey,
    map.routesLoading,
    map.stopsLoading,
    map.terminalsLoading,
    navigate,
  ]);

  // ==========================================================
  // OPEN MAP ENTITY FROM NOTIFICATION
  // ==========================================================

  useEffect(() => {
    const selection =
      notificationMapSelectionRef.current;

    if (
      !selection ||
      !notificationMapSelectionAttemptKey ||
      handledNotificationMapSelection.current ===
        notificationMapSelectionAttemptKey
    ) {
      return;
    }

    // Existing saved-item navigation takes priority if
    // navigation state unexpectedly contains both.
    if (savedSelectionRef.current) {
      return;
    }

    // A fare notification is a separate selection type.
    if (fareNotificationSelectionRef.current) {
      return;
    }

    // Wait for the route and point catalogs to finish loading.
    // The controller validates the requested entity afterward.
    if (
      map.routesLoading ||
      map.stopsLoading ||
      map.terminalsLoading
    ) {
      return;
    }

    handledNotificationMapSelection.current =
      notificationMapSelectionAttemptKey;

    // Reuse the existing selection implementation.
    //
    // Route:
    //   Selects the exact route and its route line.
    //
    // Stop:
    //   Opens the exact stop's place details.
    //
    // Terminal:
    //   Opens the exact terminal's place details.
    //
    // The map controller rejects unavailable or archived
    // targets and sets its existing selectionError.
    mapRef.current.handleSavedItemSelect(selection);

    // Consume the notification state so refreshing or
    // revisiting the history entry does not select it again.
    navigate("/home", {
      replace: true,
      state: null,
    });
  }, [
    notificationMapSelectionAttemptKey,
    map.routesLoading,
    map.stopsLoading,
    map.terminalsLoading,
    navigate,
  ]);

  // ==========================================================
  // OPEN FARE ITEM FROM NOTIFICATION
  // ==========================================================

  useEffect(() => {
    const selection =
      fareNotificationSelectionRef.current;

    if (
      !selection ||
      !fareNotificationAttemptKey ||
      handledFareNotification.current ===
        fareNotificationAttemptKey
    ) {
      return;
    }

    // Explicit saved and ordinary route/stop/terminal selections
    // take priority if navigation state unexpectedly contains more
    // than one selection type.
    if (
      savedSelectionRef.current ||
      notificationMapSelectionRef.current
    ) {
      return;
    }

    // Wait for all map catalogs before resolving the affected
    // variant, route, or rail stations.
    if (
      map.routesLoading ||
      map.stopsLoading ||
      map.terminalsLoading
    ) {
      return;
    }

    handledFareNotification.current =
      fareNotificationAttemptKey;

    // Road fare and passenger discount notifications focus all
    // eligible routes assigned to the affected vehicle variant.
    //
    // Rail fare notifications select the exact route and the
    // affected station-to-station journey.
    mapRef.current.handleFareNotificationSelection(selection);

    // Consume the navigation state so the notification is not
    // replayed when Home is revisited.
    navigate("/home", {
      replace: true,
      state: null,
    });
  }, [
    fareNotificationAttemptKey,
    map.routesLoading,
    map.stopsLoading,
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
      handledCommunityLocation.current ===
        communityLocationAttemptKey
    ) {
      return;
    }

    /**
     * Other explicit navigation targets take priority if
     * navigation state unexpectedly contains multiple targets.
     */
    if (
      savedSelectionRef.current ||
      notificationMapSelectionRef.current ||
      fareNotificationSelectionRef.current
    ) {
      return;
    }

    handledCommunityLocation.current =
      communityLocationAttemptKey;

    mapRef.current.handleCommunityMapLocation(
      pinned.latitude,
      pinned.longitude,
      pinned.label,
    );

    // Consume the community navigation state after applying
    // the map pin.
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
          <NotificationBell
            currentUserId={currentUserId}
          />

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
          currentUserId &&
          route.created_by === currentUserId ? (
            <button
              type="button"
              onClick={() => {
                window.location.href =
                  `/contribution?route=${route.id}`;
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
