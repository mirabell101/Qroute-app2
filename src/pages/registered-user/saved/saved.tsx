
import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  Car,
  Home as HomeIcon,
  MapPin,
  MessageSquare,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import MapSidebar from "@/components/map-layout/MapSidebar";
import MapHeader from "@/components/map-layout/MapHeader";
import ProfileDropdown from "@/components/account/profiledropdown";

import qrouteWhiteLogo from "@/assets/White Qroute Logo.png";

import { useSavedItems } from "@/components/saved/savedItemsStore";
import { mergeMapTerminals } from "@/lib/routeMap";
import type { RouteMapIndex } from "@/lib/routeMap";
import { getRouteMapIndex } from "@/lib/routes";
import type {
  SavedJourneyEndpoint,
  SavedKind,
  SavedRouteBookmark,
} from "@/lib/savedItems";
import { getTerminals } from "@/lib/terminals";
import type { Terminal } from "@/lib/terminals";

// ============================================================
// TYPES
// ============================================================

interface SavedProps {
  currentUserId: string | null;
  onLogout: () => Promise<void>;
}

interface SavedCard {
  key: string;
  kind: SavedKind;
  targetId: number;
  name: string;
  details: string[];
  bookmarkId?: number;
  journey?: {
    origin: SavedJourneyEndpoint;
    destination: SavedJourneyEndpoint;
  };
}

interface SavedMapData {
  routeMapIndex: RouteMapIndex;
  terminals: Terminal[];
}

interface SavedMapDataResult {
  key: string;
  data: SavedMapData | null;
  error: string | null;
}

// ============================================================
// CONSTANTS
// ============================================================

const categories: {
  kind: SavedKind;
  label: string;
}[] = [
  { kind: "route", label: "Saved Routes & Journeys" },
  { kind: "stop", label: "Saved Stops" },
  { kind: "terminal", label: "Saved Terminals" },
];

const navItems = [
  { label: "Recents", icon: HomeIcon },
  { label: "Saved", icon: MapPin },
  { label: "Your Contribution", icon: Car },
  { label: "Community", icon: MessageSquare },
];

// ============================================================
// HELPERS
// ============================================================

function createMapRequestKey(
  userId: string | null,
  attempt: number,
): string {
  return JSON.stringify([userId, attempt]);
}

function getJourneyEndpointName(
  endpoint: SavedJourneyEndpoint,
  mapPoints: ReturnType<typeof mergeMapTerminals>,
): string {
  const point = mapPoints.find(
    (item) =>
      item.kind === endpoint.kind &&
      item.ref_id === endpoint.id,
  );

  if (point) {
    return point.name;
  }

  const endpointLabel =
    endpoint.kind === "stop" ? "Stop" : "Terminal";

  return `${endpointLabel} #${endpoint.id}`;
}

function createRouteCard(
  bookmark: SavedRouteBookmark,
  routeMapIndex: RouteMapIndex,
  mapPoints: ReturnType<typeof mergeMapTerminals>,
): SavedCard {
  const route = routeMapIndex.routes.find(
    (item) => item.id === bookmark.routeId,
  );

  const routePoints = route
    ? mapPoints
        .flatMap((point) => {
          const routeStop = point.routes.find(
            (item) => item.route.id === route.id,
          );

          return routeStop
            ? [
                {
                  point,
                  stopOrder: routeStop.stop_order,
                },
              ]
            : [];
        })
        .sort(
          (left, right) =>
            left.stopOrder - right.stopOrder,
        )
    : [];

  const transportName = route?.transport_types?.name;

  // WHOLE-ROUTE BOOKMARK

  if (bookmark.bookmarkType === "whole_route") {
    const origin = routePoints[0]?.point.name;

    const destination =
      routePoints[routePoints.length - 1]?.point.name;

    return {
      key: `route-bookmark:${bookmark.id}`,
      kind: "route",
      targetId: bookmark.routeId,
      bookmarkId: bookmark.id,
      name: route?.name ?? `Route #${bookmark.routeId}`,
      details: [
        transportName ?? "Whole-route bookmark",
        origin && destination
          ? `${origin} to ${destination}`
          : route
            ? "Route path details unavailable"
            : "Route is not currently available on the public map",
      ],
    };
  }

  // JOURNEY BOOKMARK

  const originName = getJourneyEndpointName(
    bookmark.origin,
    mapPoints,
  );

  const destinationName = getJourneyEndpointName(
    bookmark.destination,
    mapPoints,
  );

  return {
    key: `route-bookmark:${bookmark.id}`,
    kind: "route",
    targetId: bookmark.routeId,
    bookmarkId: bookmark.id,
    name: bookmark.journeyName,
    details: [
      `${originName} → ${destinationName}`,
      route?.name ?? `Route #${bookmark.routeId}`,
      transportName ?? "Saved journey",
      ...(
        route
          ? []
          : [
              "Route is not currently available on the public map",
            ]
      ),
    ],
    journey: {
      origin: bookmark.origin,
      destination: bookmark.destination,
    },
  };
}

// ============================================================
// PAGE
// ============================================================

export default function Saved({
  currentUserId,
  onLogout,
}: SavedProps) {
  const navigate = useNavigate();

  // SAVED ITEMS CONTEXT

  const {
    bookmarkIds,
    routeBookmarks,
    loading: bookmarksLoading,
    error: bookmarksError,
    removeBookmark,
    removeRouteBookmark,
  } = useSavedItems();

  // PAGE STATE

  const [activeCategory, setActiveCategory] =
    useState<SavedKind>("route");

  const [mapDataResult, setMapDataResult] =
    useState<SavedMapDataResult>({
      key: "",
      data: null,
      error: null,
    });

  const [loadAttempt, setLoadAttempt] =
    useState(0);

  const [removingKey, setRemovingKey] =
    useState<string | null>(null);

  const [removeError, setRemoveError] =
    useState<string | null>(null);

  // LOAD PUBLIC MAP INFORMATION

  const mapRequestKey = createMapRequestKey(
    currentUserId,
    loadAttempt,
  );

  useEffect(() => {
    let active = true;

    const requestKey = createMapRequestKey(
      currentUserId,
      loadAttempt,
    );

    void Promise.all([
      getRouteMapIndex(currentUserId),
      getTerminals(currentUserId),
    ])
      .then(([routeMapIndex, terminals]) => {
        if (!active) {
          return;
        }

        setMapDataResult({
          key: requestKey,
          data: {
            routeMapIndex,
            terminals,
          },
          error: null,
        });
      })
      .catch((cause: unknown) => {
        if (!active) {
          return;
        }

        setMapDataResult({
          key: requestKey,
          data: null,
          error:
            cause instanceof Error
              ? cause.message
              : "Unable to load public map information.",
        });
      });

    return () => {
      active = false;
    };
  }, [currentUserId, loadAttempt]);

  const mapDataLoading =
    mapDataResult.key !== mapRequestKey;

  const mapData =
    mapDataResult.key === mapRequestKey
      ? mapDataResult.data
      : null;

  const mapDataError =
    mapDataResult.key === mapRequestKey
      ? mapDataResult.error
      : null;

  // MAP POINTS

  const mapPoints = useMemo(
    () =>
      mapData
        ? mergeMapTerminals(
            mapData.routeMapIndex,
            mapData.terminals,
          )
        : [],
    [mapData],
  );

  // BUILD VISIBLE SAVED ITEMS

  const visibleItems = useMemo<
    Record<SavedKind, SavedCard[]>
  >(() => {
    if (!mapData) {
      return {
        route: [],
        stop: [],
        terminal: [],
      };
    }

    const routeCards = routeBookmarks.map(
      (bookmark) =>
        createRouteCard(
          bookmark,
          mapData.routeMapIndex,
          mapPoints,
        ),
    );

    const pointCards = (
      kind: "stop" | "terminal",
    ): SavedCard[] =>
      bookmarkIds[
        kind === "stop" ? "stopIds" : "terminalIds"
      ].flatMap((targetId) => {
        const point = mapPoints.find(
          (item) =>
            item.kind === kind &&
            item.ref_id === targetId,
        );

        if (!point) {
          return [];
        }

        const servingRoutes = point.routes.map(
          ({ route }) =>
            `${route.transport_types.name}: ${route.name}`,
        );

        return [
          {
            key: `${kind}:${targetId}`,
            kind,
            targetId,
            name: point.name,
            details: [
              kind === "stop"
                ? point.stop_type === "train_station"
                  ? "Train station"
                  : "Bus / jeepney stop"
                : "Transit terminal",
              ...servingRoutes,
              `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`,
            ],
          },
        ];
      });

    return {
      route: routeCards,
      stop: pointCards("stop"),
      terminal: pointCards("terminal"),
    };
  }, [
    routeBookmarks,
    bookmarkIds,
    mapData,
    mapPoints,
  ]);

  const items = visibleItems[activeCategory];

  // NAVIGATION

  const handleNavigation = (label: string) => {
    switch (label) {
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

  // REMOVE SAVED ITEM

  const handleRemove = async (item: SavedCard) => {
    setRemovingKey(item.key);
    setRemoveError(null);

    try {
      if (item.kind === "route") {
        if (item.bookmarkId == null) {
          throw new Error(
            "The saved route bookmark ID is missing.",
          );
        }

        const removed = await removeRouteBookmark(
          item.bookmarkId,
        );

        if (!removed) {
          throw new Error(
            "This saved bookmark was not found or is no longer available.",
          );
        }
      } else {
        await removeBookmark(
          item.kind,
          item.targetId,
        );
      }
    } catch (cause: unknown) {
      setRemoveError(
        cause instanceof Error
          ? cause.message
          : "Unable to remove this item.",
      );
    } finally {
      setRemovingKey(null);
    }
  };

  // SELECT SAVED ITEM

  const selectItem = (item: SavedCard) => {
    navigate("/home", {
      state: {
        savedSelection: {
          kind: item.kind,
          targetId: item.targetId,
          bookmarkId: item.bookmarkId ?? null,
          bookmarkType: item.journey
            ? "journey"
            : item.kind === "route"
              ? "whole_route"
              : null,
          journey: item.journey ?? null,
        },
      },
    });
  };

  // RENDER

  return (
    <div className="min-h-screen bg-[#f7f7f7]">
      <MapSidebar
        logo={
          <img
            src={qrouteWhiteLogo}
            alt="Qroute"
            className="mx-auto h-auto w-55 shrink-0 object-contain pt-20"
          />
        }
        logoTitle="Home"
        onLogoClick={() => navigate("/home")}
        items={navItems}
        activeItem="Saved"
        onItemClick={handleNavigation}
      />

      <MapHeader
        title="Saved Items"
        description="Your bookmarked routes, journeys, stops, and terminals."
      >
        <div className="flex shrink-0 items-center justify-end gap-3">
          <div className="flex items-center gap-3">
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
        </div>
      </MapHeader>

      {/* MAIN CONTENT */}

      <main className="min-h-screen pl-[84px] pr-4 pt-[115px] pb-10 sm:pl-[92px] sm:pr-8 lg:pl-[270px]">
        <div className="mx-auto max-w-5xl">
          <div className="mb-6">
            <h2 className="text-2xl font-bold text-gray-900">
              Your Saved Items
            </h2>

            <p className="mt-1 text-sm text-gray-500">
              Manage the routes, journeys, stops, and terminals you have bookmarked.
            </p>
          </div>

          {/* SAVED ITEM CATEGORIES */}

          <div
            role="group"
            aria-label="Saved item categories"
            className="mb-5 flex flex-wrap gap-2"
          >
            {categories.map(({ kind, label }) => (
              <button
                key={kind}
                type="button"
                aria-pressed={activeCategory === kind}
                onClick={() => {
                  setActiveCategory(kind);
                  setRemoveError(null);
                }}
                className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                  activeCategory === kind
                    ? "bg-[#0f2a47] text-white"
                    : "bg-white text-gray-600 shadow-sm hover:bg-gray-100"
                }`}
              >
                {label} ({visibleItems[kind].length})
              </button>
            ))}
          </div>

          {/* LOADING STATE */}

          {(bookmarksLoading || mapDataLoading) && (
            <p
              role="status"
              className="rounded-lg bg-white p-5 text-sm text-gray-500 shadow-sm"
            >
              Loading your saved items...
            </p>
          )}

          {/* LOADING ERRORS */}

          {(bookmarksError || mapDataError) && (
            <div
              role="alert"
              className="rounded-lg bg-red-50 p-5 text-sm text-red-700"
            >
              <p>{bookmarksError ?? mapDataError}</p>

              {mapDataError && (
                <button
                  type="button"
                  onClick={() =>
                    setLoadAttempt(
                      (attempt) => attempt + 1,
                    )
                  }
                  className="mt-3 font-semibold underline"
                >
                  Retry loading map information
                </button>
              )}
            </div>
          )}

          {/* BOOKMARK REMOVAL ERROR */}

          {removeError && (
            <p
              role="alert"
              className="mb-4 rounded-lg bg-red-50 p-4 text-sm text-red-700"
            >
              {removeError}
            </p>
          )}

          {/* SAVED ITEMS */}

          {!bookmarksLoading &&
            !mapDataLoading &&
            !bookmarksError &&
            !mapDataError &&
            (items.length === 0 ? (
              <p className="rounded-lg bg-white p-6 text-sm text-gray-500 shadow-sm">
                No saved{" "}
                {activeCategory === "route"
                  ? "routes or journeys"
                  : `${activeCategory}s`}{" "}
                yet. Save items from their information panel on the map.
              </p>
            ) : (
              <ul className="space-y-3">
                {items.map((item) => {
                  const isRemoving =
                    removingKey === item.key;

                  return (
                    <li
                      key={item.key}
                      className="flex flex-col gap-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900">
                          {item.name}
                        </p>

                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm text-gray-500">
                          {item.details.map(
                            (detail, index) => (
                              <span
                                key={`${item.key}:detail:${index}`}
                              >
                                {detail}
                              </span>
                            ),
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          onClick={() => selectItem(item)}
                          className="rounded-lg bg-[#0f2a47] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#183b60]"
                        >
                          View on map
                        </button>

                        <button
                          type="button"
                          disabled={isRemoving}
                          onClick={() => void handleRemove(item)}
                          className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isRemoving
                            ? "Removing..."
                            : "Remove"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ))}
        </div>
      </main>
    </div>
  );
}
