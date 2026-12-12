
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
} from "react";

import {
  LocateFixed,
  MapPin,
  RefreshCw,
  X,
} from "lucide-react";

import {
  Circle,
  MapContainer,
  Marker,
  Popup,
  Polyline,
  TileLayer,
  useMap,
} from "react-leaflet";

import L from "leaflet";
import "leaflet/dist/leaflet.css";

import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

import { getRouteGeometryKey } from "@/lib/routeGeometry";

import {
  findRouteStopIndex,
  getNextOverlappingRouteId,
  isEligibleMapPoint,
  isEligibleMapRoute,
} from "@/lib/routeMap";

import {
  getMapIcon,
  getMapVehicleType,
  getTerminalMapIcon,
  getVehicleMapIcon,
} from "@/lib/mapIcons";

import type { MapVehicleType } from "@/lib/mapIcons";

import { moveToCurrentLocation } from "./currentLocationViewport";
import { defaultPosition } from "./useTransitMap";

import type {
  Coordinates,
  TransitMapController,
} from "./useTransitMap";

// ============================================================
// LEAFLET DEFAULT MARKER CONFIGURATION
// ============================================================

delete (
  L.Icon.Default.prototype as L.Icon.Default & {
    _getIconUrl?: unknown;
  }
)._getIconUrl;

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

// ============================================================
// ROUTE LINE STYLE
// ============================================================

function getRouteDashArray(
  routeId: number,
  transportName: string,
): string {
  const normalizedName = transportName.toLowerCase();

  if (normalizedName.includes("bus")) return "3 7";
  if (normalizedName.includes("jeep")) return "12 7";

  return routeId % 2 === 0 ? "8 5" : "2 5";
}

// ============================================================
// CURRENT LOCATION MARKER
// ============================================================

/**
 * Displays the latest GPS position.
 *
 * This component intentionally does not use useMap() and never moves
 * the map camera. New GPS coordinates only update the marker and circle.
 */
function CurrentLocationMarker({
  position,
  accuracy,
}: {
  position: Coordinates | null;
  accuracy: number | null;
}) {
  if (!position) return null;

  const hasValidAccuracy =
    accuracy !== null &&
    Number.isFinite(accuracy) &&
    accuracy > 0;

  return (
    <>
      {/* GPS ACCURACY AREA */}
      {hasValidAccuracy && (
        <Circle
          center={position}
          radius={accuracy}
          pathOptions={{
            color: "#2563eb",
            fillColor: "#3b82f6",
            fillOpacity: 0.12,
            opacity: 0.35,
            weight: 1,
          }}
        />
      )}

      {/* CURRENT LOCATION DOT */}
      <Marker
        position={position}
        icon={getMapIcon("current_location")}
        zIndexOffset={2000}
      >
        <Popup>Your current location</Popup>
      </Marker>
    </>
  );
}

// ============================================================
// CURRENT LOCATION VIEWPORT
// ============================================================

/**
 * Handles the initial GPS centering and exposes the Leaflet instance
 * for the manual bottom-right recenter control.
 *
 * It deliberately does not respond to subsequent GPS position updates
 * after the initial centering opportunity has been consumed.
 */
function CurrentLocationViewport({
  position,
  initialCenterEnabled,
  hasExplicitMapTarget,
  mapRef,
}: {
  position: Coordinates | null;
  initialCenterEnabled: boolean;
  hasExplicitMapTarget: boolean;
  mapRef: { current: L.Map | null };
}) {
  const map = useMap();

  const initialCenterResolved = useRef(false);
  const userMovedMap = useRef(false);

  // ----------------------------------------------------------
  // EXPOSE LEAFLET MAP INSTANCE
  // ----------------------------------------------------------

  useEffect(() => {
    mapRef.current = map;

    return () => {
      if (mapRef.current === map) {
        mapRef.current = null;
      }
    };
  }, [map, mapRef]);

  // ----------------------------------------------------------
  // DETECT MANUAL MAP MOVEMENT
  // ----------------------------------------------------------

  useEffect(() => {
    const handleUserDragStart = () => {
      userMovedMap.current = true;
    };

    map.on("dragstart", handleUserDragStart);

    return () => {
      map.off("dragstart", handleUserDragStart);
    };
  }, [map]);

  // ----------------------------------------------------------
  // INITIAL GPS CENTERING
  // ----------------------------------------------------------

  useEffect(() => {
    if (!position || initialCenterResolved.current) return;

    /**
     * Consume this opportunity on the first successful GPS fix.
     *
     * It must not be repeated when the GPS watcher supplies newer
     * coordinates or a more accurate position.
     */
    initialCenterResolved.current = true;

    // Preserve explicit navigation destinations.
    if (
      !initialCenterEnabled ||
      hasExplicitMapTarget ||
      userMovedMap.current
    ) {
      return;
    }

    moveToCurrentLocation(map, position);
  }, [
    map,
    position,
    initialCenterEnabled,
    hasExplicitMapTarget,
  ]);

  return null;
}

// ============================================================
// ROUTE VIEWPORT
// ============================================================

function RouteViewport({
  positions,
}: {
  positions: Coordinates[];
}) {
  const map = useMap();

  useEffect(() => {
    if (positions.length === 0) return;

    if (positions.length === 1) {
      map.flyTo(positions[0], 16, {
        duration: 0.8,
      });
      return;
    }

    const bounds = L.latLngBounds(positions);

    map.flyToBounds(bounds, {
      paddingTopLeft: [
        Math.min(700, Math.max(260, map.getSize().x * 0.5)),
        140,
      ],
      paddingBottomRight: [50, 80],
      maxZoom: 16,
      duration: 0.8,
    });
  }, [map, positions]);

  return null;
}

// ============================================================
// PLACE VIEWPORT
// ============================================================

function PlaceViewport({
  position,
}: {
  position: Coordinates | null;
}) {
  const map = useMap();

  const latitude = position?.[0];
  const longitude = position?.[1];

  useEffect(() => {
    if (latitude === undefined || longitude === undefined) return;

    map.flyTo(
      [latitude, longitude],
      16,
      { duration: 0.6 },
    );
  }, [map, latitude, longitude]);

  return null;
}

// ============================================================
// PINNED COMMUNITY LOCATION
// ============================================================

function PinnedMapViewport({
  location,
}: {
  location: {
    coordinates: Coordinates;
    label: string;
  } | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (location) {
      map.flyTo(
        location.coordinates,
        16,
        { duration: 0.6 },
      );
    }
  }, [map, location]);

  if (!location) return null;

  return (
    <Marker
      position={location.coordinates}
      icon={getMapIcon("boarding")}
    >
      <Popup>{location.label}</Popup>
    </Marker>
  );
}

// ============================================================
// TRANSIT MAP CANVAS
// ============================================================

export function TransitMapCanvas({
  map,
}: {
  map: TransitMapController;
}) {
  const {
    // Location
    currentPosition,
    currentLocationAccuracy,
    initialLocationCenterEnabled,

    // Selected place
    selectedPlace,
    pinnedMapLocation,

    // Complete eligible map source and active selection scope
    mapPoints,
    displayedMapPoints,
    displayedAssociationRouteIds,
    activeTransportTypeId,

    // Route rendering
    displayedRouteLayers,
    coincidentRouteIdsByGeometry,
    selectedRouteId,
    selectedRoute,

    // Fare notification focus
    fareVariantRouteIds,
    fareVariantFocusReady,

    // Journey rendering
    journeyGeometry,
    isJourneyViewActive,

    // Stops and markers
    selectedRouteStops,
    stopMapPositions,
    boardingIndex,
    destinationIndex,
    routeColor,
    pointIcon,

    // Actions
    handlePlaceSelect,
    handleRouteLineSelect,
  } = map;

  // ----------------------------------------------------------
  // LEAFLET MAP REFERENCE
  // ----------------------------------------------------------

  const leafletMapRef = useRef<L.Map | null>(null);

  // ----------------------------------------------------------
  // EXPLICIT MAP TARGET
  // ----------------------------------------------------------

  /**
   * These selections have priority over initial GPS centering.
   *
   * Explicit targets include:
   * - selected places;
   * - pinned community locations;
   * - selected routes;
   * - passenger journey segments;
   * - fare-variant notification selections.
   */
  const hasExplicitMapTarget = Boolean(
    selectedPlace ||
    pinnedMapLocation ||
    selectedRouteId ||
    isJourneyViewActive ||
    fareVariantRouteIds !== null
  );

  // ----------------------------------------------------------
  // FINAL DEFENSIVE VISIBILITY CHECKS
  // ----------------------------------------------------------

  /**
   * The controller and data services already filter these records. The
   * canvas repeats the strict status check so a stale or unexpected object
   * cannot be drawn simply because it reached the rendering component.
   */
  const eligibleMapPoints = useMemo(
    () => mapPoints.filter(isEligibleMapPoint),
    [mapPoints],
  );

  const visibleMarkerPoints = useMemo(
    () => displayedMapPoints.filter(isEligibleMapPoint),
    [displayedMapPoints],
  );

  /**
   * A route line is drawable only when:
   * - the route itself is active and explicitly not deleted;
   * - every route stop resolves to an eligible point by exact kind + ID; and
   * - that point still carries the actual association to this route.
   *
   * This prevents a polyline from surviving after one of its locations has
   * become inactive/deleted, even if an old route geometry remains cached.
   */
  const eligibleRouteLayers = useMemo(
    () =>
      displayedRouteLayers.filter(({ routeId, route }) => {
        if (
          !isEligibleMapRoute(route) ||
          route.id !== routeId ||
          route.route_stops.length === 0
        ) {
          return false;
        }

        return route.route_stops.every((routeStop) => {
          const point = eligibleMapPoints.find(
            (candidate) =>
              candidate.kind === routeStop.kind &&
              candidate.ref_id === routeStop.ref_id,
          );

          return Boolean(
            point &&
            isEligibleMapPoint(point) &&
            point.routes.some(
              ({ route: associatedRoute }) =>
                associatedRoute.id === routeId &&
                isEligibleMapRoute(associatedRoute),
            ),
          );
        });
      }),
    [displayedRouteLayers, eligibleMapPoints],
  );

  // ----------------------------------------------------------
  // VIEWPORT POSITIONS
  // ----------------------------------------------------------

  /**
   * Viewport priority:
   *
   * 1. Fare-variant notification:
   *    Frame the union of every eligible route assigned to the affected
   *    variant. Wait until all its route layers have finished loading.
   *
   * 2. Passenger journey:
   *    Frame only the selected origin-to-destination segment.
   *
   * 3. Ordinary route/place selection:
   *    Frame the eligible route geometry currently being displayed.
   *
   * The memoized positions prevent GPS marker updates from repeatedly
   * triggering Leaflet camera movement.
   */
  const routeViewportPositions = useMemo(() => {
    // --------------------------------------------------------
    // ROAD FARE / PASSENGER DISCOUNT NOTIFICATION
    // --------------------------------------------------------

    if (fareVariantRouteIds !== null) {
      // Wait until every affected route has completed loading or failed.
      if (!fareVariantFocusReady) {
        return [];
      }

      const targetRouteIds = new Set(fareVariantRouteIds);

      // Include the geometry of all successfully loaded affected routes.
      const routePositions = eligibleRouteLayers
        .filter((layer) => targetRouteIds.has(layer.routeId))
        .flatMap(
          (layer) => layer.geometry?.positions ?? [],
        );

      // Also include all eligible map locations associated with the
      // affected routes. This keeps the viewport useful if one route's
      // geometry could not be calculated but its points remain available.
      const targetPointPositions = visibleMarkerPoints
        .filter((point) =>
          point.routes.some(
            ({ route }) =>
              targetRouteIds.has(route.id) &&
              isEligibleMapRoute(route),
          ),
        )
        .map(
          (point): Coordinates => [
            point.latitude,
            point.longitude,
          ],
        );

      return [
        ...routePositions,
        ...targetPointPositions,
      ];
    }

    // --------------------------------------------------------
    // RAIL FARE / PASSENGER JOURNEY NOTIFICATION
    // --------------------------------------------------------

    if (isJourneyViewActive) {
      return journeyGeometry?.positions ?? [];
    }

    // --------------------------------------------------------
    // NORMAL ROUTE SELECTION
    // --------------------------------------------------------

    return eligibleRouteLayers.flatMap(
      (layer) => layer.geometry?.positions ?? [],
    );
  }, [
    fareVariantRouteIds,
    fareVariantFocusReady,
    isJourneyViewActive,
    journeyGeometry?.positions,
    eligibleRouteLayers,
    visibleMarkerPoints,
  ]);

  return (
    <section className="absolute inset-0 z-0 h-full w-full">
      <MapContainer
        center={defaultPosition}
        zoom={14}
        scrollWheelZoom
        zoomControl={false}
        dragging
        touchZoom
        doubleClickZoom
        boxZoom
        keyboard
        className="h-full w-full"
      >
        {/* ==================================================
            BASE MAP
        ================================================== */}

        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {/* ==================================================
            VIEWPORT AND LOCATION MARKERS
        ================================================== */}

        {/*
          GPS and community pins are independent overlays. They are not
          database transit locations and are never removed by the status
          filters below.
        */}

        {/* INITIAL GPS CENTERING + LEAFLET MAP REFERENCE */}
        <CurrentLocationViewport
          position={currentPosition}
          initialCenterEnabled={initialLocationCenterEnabled}
          hasExplicitMapTarget={hasExplicitMapTarget}
          mapRef={leafletMapRef}
        />

        {/* LIVE CURRENT LOCATION MARKER + ACCURACY CIRCLE */}
        <CurrentLocationMarker
          position={currentPosition}
          accuracy={currentLocationAccuracy}
        />

        <PlaceViewport
          position={
            selectedPlace && isEligibleMapPoint(selectedPlace)
              ? [
                  selectedPlace.latitude,
                  selectedPlace.longitude,
                ]
              : null
          }
        />

        <PinnedMapViewport location={pinnedMapLocation} />

        {/* ==================================================
            COMPLETE ROUTE LAYERS
        ==================================================

            Complete routes are hidden while a passenger journey is active.
            Only controller-approved route layers that still resolve every
            associated point are rendered.
        ================================================== */}

        {!isJourneyViewActive &&
          eligibleRouteLayers.map(
            ({ routeId, route, geometry }) => {
              const isActive =
                routeId === Number(selectedRouteId);

              const dashArray = getRouteDashArray(
                routeId,
                route.transport_types.name,
              );

              const geometryKey =
                getRouteGeometryKey(geometry.positions);

              if (geometry.positions.length < 2) {
                return null;
              }

              return (
                <Fragment key={routeId}>
                  {/* White route outline */}
                  <Polyline
                    positions={geometry.positions}
                    pathOptions={{
                      color: "#ffffff",
                      weight: isActive ? 11 : 8,
                      opacity: isActive ? 0.9 : 0.55,
                    }}
                  />

                  {/* Actual transport route */}
                  <Polyline
                    positions={geometry.positions}
                    pathOptions={{
                      color: route.transport_types.color,
                      weight: isActive ? 7 : 4,
                      opacity: isActive ? 1 : 0.7,
                      dashArray,
                    }}
                    eventHandlers={{
                      click: () =>
                        handleRouteLineSelect(
                          getNextOverlappingRouteId(
                            coincidentRouteIdsByGeometry.get(
                              geometryKey,
                            ) ?? [routeId],
                            selectedRouteId
                              ? Number(selectedRouteId)
                              : null,
                            routeId,
                          ),
                        ),
                    }}
                  />
                </Fragment>
              );
            },
          )}

        {/* ==================================================
            PASSENGER JOURNEY SEGMENT
        ==================================================

            The journey line is extracted from the already-validated selected
            route geometry. It does not request a second OSRM route.

            This is also used by rail-fare notifications to show the exact
            station-to-station segment affected by the fare update.
        ================================================== */}

        {isJourneyViewActive &&
          journeyGeometry &&
          selectedRoute &&
          isEligibleMapRoute(selectedRoute) &&
          journeyGeometry.positions.length >= 2 && (
            <Fragment key={`journey-${selectedRoute.id}`}>
              <Polyline
                positions={journeyGeometry.positions}
                pathOptions={{
                  color: "#ffffff",
                  weight: 13,
                  opacity: 0.95,
                }}
              />

              <Polyline
                positions={journeyGeometry.positions}
                pathOptions={{
                  color: selectedRoute.transport_types.color,
                  weight: 8,
                  opacity: 1,
                }}
              />
            </Fragment>
          )}

        {/* ==================================================
            ROUTE / JOURNEY / FARE VARIANT VIEWPORT
        ================================================== */}

        {routeViewportPositions.length > 0 && (
          <RouteViewport positions={routeViewportPositions} />
        )}

        {/* ==================================================
            MAP POINT MARKERS
        ==================================================

            The controller supplies only points in the active selection scope:
            - full eligible points when nothing is selected;
            - route-associated points for a route selection;
            - the selected point plus the union of its serving routes for a
              stop/terminal selection;
            - all points associated with the affected variant for fare
              notifications; or
            - the selected journey route while a passenger journey is active.

            The canvas repeats point status checks and filters the route-mode
            glyphs to the same association scope.
        ================================================== */}

        {visibleMarkerPoints.flatMap((point) => {
          const routeStopIndex = selectedRoute
            ? findRouteStopIndex(selectedRouteStops, point)
            : null;

          const routeStop =
            routeStopIndex === null
              ? null
              : selectedRouteStops[routeStopIndex] ?? null;

          const isOnSelectedRoute =
            routeStopIndex !== null && routeStop !== null;

          const position: Coordinates =
            routeStopIndex !== null && routeStop
              ? stopMapPositions[routeStopIndex] ?? [
                  point.latitude,
                  point.longitude,
                ]
              : [
                  point.latitude,
                  point.longitude,
                ];

          // ----------------------------------------------------
          // TRANSPORT MODES WITHIN THE ACTIVE ASSOCIATION SCOPE
          // ----------------------------------------------------

          const routeModes = new Map<
            number,
            {
              vehicleType: MapVehicleType;
              color: string;
            }
          >();

          const eligibleAssociations = point.routes.filter(
            ({ route }) =>
              isEligibleMapRoute(route) &&
              (
                activeTransportTypeId === null ||
                route.transport_type_id === activeTransportTypeId
              ),
          );

          const activeAssociationIds =
            displayedAssociationRouteIds === null
              ? null
              : new Set(displayedAssociationRouteIds);

          const markerRouteAssociations =
            activeAssociationIds === null
              ? eligibleAssociations
              : eligibleAssociations.filter(
                  ({ route }) =>
                    activeAssociationIds.has(route.id),
                );

          markerRouteAssociations.forEach(({ route }) => {
            routeModes.set(route.transport_type_id, {
              vehicleType: getMapVehicleType(
                route.transport_types.name,
              ),
              color: route.transport_types.color,
            });
          });

          const modes = [...routeModes.values()];

          // Independent stops remain visible when not route-associated.
          if (modes.length === 0 && point.kind === "stop") {
            modes.push({
              vehicleType:
                point.stop_type === "train_station"
                  ? "train"
                  : "other",
              color: "#2563eb",
            });
          }

          // Independent terminals use a neutral terminal glyph.
          if (modes.length === 0 && point.kind === "terminal") {
            modes.push({
              vehicleType: "other",
              color: "#0f2a47",
            });
          }

          // ----------------------------------------------------
          // PLACE SELECTION
          // ----------------------------------------------------

          const isSelectedPlace =
            selectedPlace?.kind === point.kind &&
            selectedPlace.ref_id === point.ref_id &&
            isEligibleMapPoint(selectedPlace);

          // ----------------------------------------------------
          // BOARDING / DESTINATION MARKERS
          // ----------------------------------------------------

          const isBoardingMarker =
            routeStopIndex !== null &&
            routeStopIndex === boardingIndex;

          const isDestinationMarker =
            routeStopIndex !== null &&
            routeStopIndex === destinationIndex;

          const terminalMode = modes[0] ?? {
            vehicleType: "other" as const,
            color: "#0f2a47",
          };

          const markerModes =
            isBoardingMarker || isDestinationMarker
              ? [
                  {
                    kind: isBoardingMarker
                      ? ("boarding" as const)
                      : ("destination" as const),
                    color: routeColor,
                    vehicleType: getMapVehicleType(
                      selectedRoute?.transport_types.name ?? "",
                    ),
                  },
                ]
              : point.kind === "terminal"
                ? isSelectedPlace
                  ? [
                      {
                        kind: "terminal" as const,
                        color: terminalMode.color,
                        vehicleType: terminalMode.vehicleType,
                      },
                    ]
                  : modes.map((mode) => ({
                      ...mode,
                      kind: "terminal" as const,
                    }))
                : modes.map((mode) => ({
                    ...mode,
                    kind: "vehicle" as const,
                  }));

          const offsetStart =
            -((markerModes.length - 1) * 9) / 2;

          // ----------------------------------------------------
          // RENDER MARKERS
          // ----------------------------------------------------

          return markerModes.map((mode, modeIndex) => {
            const displayOffsetX =
              offsetStart + modeIndex * 9;

            const icon =
              mode.kind !== "vehicle" &&
              mode.kind !== "terminal" &&
              routeStopIndex !== null &&
              routeStop
                ? pointIcon(routeStopIndex, routeStop)
                : mode.kind === "terminal"
                  ? getTerminalMapIcon(
                      isSelectedPlace,
                      mode.vehicleType,
                      mode.color,
                      displayOffsetX,
                    )
                  : getVehicleMapIcon(
                      mode.vehicleType,
                      mode.color,
                      displayOffsetX,
                    );

            return (
              <Marker
                key={`${point.kind}-${point.ref_id}-${mode.kind}-${mode.vehicleType}-${modeIndex}`}
                position={position}
                icon={icon}
                alt={`${point.name} ${
                  mode.kind === "vehicle"
                    ? mode.vehicleType
                    : mode.kind
                }`}
                title={`${point.name} — ${
                  mode.kind === "vehicle"
                    ? mode.vehicleType
                    : mode.kind
                }`}
                zIndexOffset={isOnSelectedRoute ? 1000 : 500}
                eventHandlers={{
                  click: () => handlePlaceSelect(point),
                }}
              />
            );
          });
        })}
      </MapContainer>

      {/* ======================================================
          CURRENT LOCATION CONTROL
      ====================================================== */}

      <button
        type="button"
        aria-label="Center map on my current location"
        title={
          currentPosition
            ? "Center map on my current location"
            : "Your current location is not available yet"
        }
        disabled={!currentPosition}
        onClick={() => {
          const latestPosition = currentPosition;
          const leafletMap = leafletMapRef.current;

          if (!latestPosition || !leafletMap) return;

          // Recenter using the latest GPS fix.
          // Do not request a new position or restart the watcher.
          moveToCurrentLocation(
            leafletMap,
            latestPosition,
          );
        }}
        className="
          absolute bottom-10 right-4 z-[1000]
          flex h-11 w-11 items-center justify-center
          rounded-lg border border-slate-200
          bg-white text-blue-600 shadow-md
          transition-colors hover:bg-slate-50
          disabled:cursor-not-allowed disabled:opacity-50
        "
      >
        <LocateFixed size={20} aria-hidden="true" />
      </button>
    </section>
  );
}

// ============================================================
// MAP STATUS
// ============================================================

export function TransitMapStatus({
  map,
  terminalStatusClassName =
    "absolute bottom-5 left-5 z-[3000] max-w-sm rounded-xl bg-white px-4 py-3 text-sm shadow-lg",
}: {
  map: TransitMapController;
  terminalStatusClassName?: string;
}) {
  const {
    showLocationPopup,
    locationStatus,
    locationError,
    retryCurrentLocation,
    dismissLocationPopup,
    terminalsLoading,
    terminalError,
  } = map;

  const isPermissionDenied = locationStatus === "denied";

  const showLocationError =
    showLocationPopup &&
    (
      isPermissionDenied ||
      locationStatus === "unavailable" ||
      locationStatus === "error"
    );

  return (
    <>
      {/* ==================================================
          LOCATION ERROR NOTIFICATION
      ================================================== */}

      {showLocationError && (
        <div
          role="alert"
          aria-live="assertive"
          className="
            fixed right-4 top-[112px] z-[4000]
            w-[min(360px,calc(100vw-88px))]
            rounded-xl border border-slate-200
            bg-white p-4 shadow-xl
            sm:top-[120px]
          "
        >
          {/* HEADER */}
          <div className="flex items-center gap-2">
            <MapPin
              size={19}
              className={
                isPermissionDenied
                  ? "shrink-0 text-red-600"
                  : "shrink-0 text-amber-600"
              }
            />

            <p className="min-w-0 flex-1 text-sm font-semibold text-gray-900">
              {isPermissionDenied
                ? "Location permission denied"
                : "Location unavailable"}
            </p>

            <button
              type="button"
              aria-label="Dismiss location notification"
              title="Dismiss"
              onClick={dismissLocationPopup}
              className="
                flex h-7 w-7 shrink-0 items-center
                justify-center rounded-md text-gray-500
                transition-colors hover:bg-gray-100
                hover:text-gray-900
              "
            >
              <X size={17} />
            </button>
          </div>

          {/* DESCRIPTION */}
          <p className="mt-2 text-sm leading-relaxed text-gray-600">
            {locationError}
          </p>

          {isPermissionDenied && (
            <p className="mt-1 text-xs leading-relaxed text-gray-500">
              Your map remains fully usable. You may need to allow
              location access through your browser&apos;s site settings
              before trying again.
            </p>
          )}

          {/* RETRY */}
          <button
            type="button"
            onClick={retryCurrentLocation}
            className="
              mt-3 inline-flex items-center gap-2
              rounded-lg bg-blue-600 px-3 py-2
              text-sm font-semibold text-white
              transition-colors hover:bg-blue-700
            "
          >
            <RefreshCw size={15} />
            {isPermissionDenied ? "Try again" : "Retry location"}
          </button>
        </div>
      )}

      {/* ==================================================
          TERMINAL STATUS
      ================================================== */}

      {(terminalsLoading || terminalError) && (
        <div
          role={terminalError ? "alert" : "status"}
          className={terminalStatusClassName}
        >
          {terminalsLoading && (
            <p className="text-gray-700">
              Loading saved terminals...
            </p>
          )}

          {terminalError && (
            <p className="text-red-700">
              Failed to load terminals: {terminalError}
            </p>
          )}
        </div>
      )}
    </>
  );
}
