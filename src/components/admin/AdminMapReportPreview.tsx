import { useEffect, useMemo, useState } from "react";

import L from "leaflet";
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";

import type { AdminMapReportRecord } from "@/lib/admin/types";
import { supabase } from "@/lib/supabase";
import {
  getMapIcon,
  getMapVehicleType,
  getVehicleMapIcon,
} from "@/lib/mapIcons";
import type { MapVehicleType } from "@/lib/mapIcons";
import { getPointImages } from "@/lib/mapImages";
import type { PointImage } from "@/lib/mapImages";
import { getRouteDetails, type RouteDetails, type RouteStop } from "@/lib/routes";
import { getRouteGeometry } from "@/lib/routeGeometry";

type Coordinates = [number, number];
type RouteGeometryResult = Awaited<ReturnType<typeof getRouteGeometry>>;
type PointPhotoMap = Record<string, PointImage[]>;
type PointPhotoStatus = "idle" | "loading" | "ready" | "error";

type RoutePreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | {
      status: "ready";
      route: RouteDetails;
      geometry: RouteGeometryResult | null;
      geometryError: string | null;
    }
  | { status: "error"; message: string };

interface AdminMapReportPreviewProps {
  report: AdminMapReportRecord;
}

const OPEN_STREET_MAP_TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

function readSnapshotText(
  snapshot: Record<string, unknown>,
  key: string,
): string | null {
  const value = snapshot[key];
  return typeof value === "string" && value.trim()
    ? value.trim()
    : null;
}

function readSnapshotCoordinate(
  snapshot: Record<string, unknown>,
  key: "latitude" | "longitude",
): number | null {
  const value = snapshot[key];
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;

  if (!Number.isFinite(parsed)) return null;
  if (key === "latitude" && (parsed < -90 || parsed > 90)) return null;
  if (key === "longitude" && (parsed < -180 || parsed > 180)) return null;
  return parsed;
}

function getPointCoordinates(point: RouteStop): Coordinates | null {
  if (
    !Number.isFinite(point.latitude) ||
    !Number.isFinite(point.longitude) ||
    point.latitude < -90 ||
    point.latitude > 90 ||
    point.longitude < -180 ||
    point.longitude > 180
  ) {
    return null;
  }

  return [point.latitude, point.longitude];
}

function getPointTypeLabel(point: RouteStop): string {
  if (point.kind === "terminal") return "Terminal";
  return point.stop_type === "train_station" ? "Train station" : "Stop";
}

const DEFAULT_MARKER_COLOR = "#2563eb";

interface PointMarkerStyle {
  vehicleType: MapVehicleType;
  color: string;
}

function readSnapshotPositiveId(
  snapshot: Record<string, unknown>,
  key: string,
): number | null {
  const value = snapshot[key];
  const parsed =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;

  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Match Home's selected-place marker behavior for a standalone stop report.
 * Prefer the submitted context route's transport type; if that route is no
 * longer publicly available, fall back to the transport type captured in the
 * report snapshot. Train stations retain the train glyph as a final fallback.
 */
function usePointMarkerStyle(
  report: AdminMapReportRecord,
  stopType: string | null,
): PointMarkerStyle {
  const snapshotTransportTypeId = readSnapshotPositiveId(
    report.targetSnapshot,
    "transport_type_id",
  );
  const fallbackVehicleType: MapVehicleType =
    stopType === "train_station" ? "train" : "other";

  const [style, setStyle] = useState<PointMarkerStyle>({
    vehicleType: fallbackVehicleType,
    color: DEFAULT_MARKER_COLOR,
  });

  useEffect(() => {
    let active = true;

    setStyle({
      vehicleType: fallbackVehicleType,
      color: DEFAULT_MARKER_COLOR,
    });

    async function loadMarkerStyle() {
      // Home displays a selected terminal with the terminal marker, so no
      // serving-route lookup is needed for this report type.
      if (report.targetType === "terminal") return;

      if (report.contextRouteId !== null) {
        try {
          const contextRoute = await getRouteDetails(report.contextRouteId);
          if (!active) return;

          setStyle({
            vehicleType: getMapVehicleType(contextRoute.transport_types.name),
            color: contextRoute.transport_types.color || DEFAULT_MARKER_COLOR,
          });
          return;
        } catch {
          // The context route may have become inactive after report submission.
          // Continue with the transport type retained in the report snapshot.
        }
      }

      if (snapshotTransportTypeId !== null) {
        try {
          const { data, error } = await supabase
            .from("transport_types")
            .select("name, color")
            .eq("id", snapshotTransportTypeId)
            .maybeSingle();

          if (
            !error &&
            data &&
            typeof data.name === "string" &&
            typeof data.color === "string" &&
            active
          ) {
            setStyle({
              vehicleType: getMapVehicleType(data.name),
              color: data.color || DEFAULT_MARKER_COLOR,
            });
            return;
          }
        } catch {
          // The saved transport type is only a visual fallback for this map.
        }
      }

      if (active) {
        setStyle({
          vehicleType: fallbackVehicleType,
          color: DEFAULT_MARKER_COLOR,
        });
      }
    }

    void loadMarkerStyle();

    return () => {
      active = false;
    };
  }, [
    report.targetType,
    report.contextRouteId,
    snapshotTransportTypeId,
    fallbackVehicleType,
  ]);

  return style;
}

const routeOrderIconCache = new Map<string, L.DivIcon>();

function getRouteOrderMapIcon(stopOrder: number, routeColor: string): L.DivIcon {
  const safeOrder = Number.isSafeInteger(stopOrder) && stopOrder > 0
    ? stopOrder
    : 0;
  const label = String(safeOrder);
  const cacheKey = `${label}:${routeColor}`;
  const cached = routeOrderIconCache.get(cacheKey);

  if (cached) return cached;

  const icon = L.divIcon({
    className: "",
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    popupAnchor: [0, -21],
    html: `
      <div style="
        width:42px;height:42px;border-radius:9999px;
        background:${routeColor};color:#fff;border:2px solid #fff;
        display:flex;align-items:center;justify-content:center;
        font-size:${label.length > 3 ? 10 : 12}px;font-weight:800;
        line-height:1;letter-spacing:-.25px;white-space:nowrap;
        box-shadow:0 1px 4px rgba(0,0,0,0.4);
      ">${label}</div>
    `,
  });

  routeOrderIconCache.set(cacheKey, icon);
  return icon;
}

function getPointImageKey(kind: "terminal" | "stop", id: number): string {
  return `${kind}-${id}`;
}

/**
 * Loads only approved, publicly published images through the existing
 * anonymous-safe point-image RPC. Requests are batched for route previews.
 */
function usePublicPointImages(
  terminalIdsInput: number[],
  stopIdsInput: number[],
): { images: PointPhotoMap; status: PointPhotoStatus } {
  const terminalIdsKey = [...new Set(terminalIdsInput)]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .sort((a, b) => a - b)
    .join(",");
  const stopIdsKey = [...new Set(stopIdsInput)]
    .filter((id) => Number.isSafeInteger(id) && id > 0)
    .sort((a, b) => a - b)
    .join(",");

  const [images, setImages] = useState<PointPhotoMap>({});
  const [status, setStatus] = useState<PointPhotoStatus>("idle");

  useEffect(() => {
    const terminalIds = terminalIdsKey
      ? terminalIdsKey.split(",").map(Number)
      : [];
    const stopIds = stopIdsKey
      ? stopIdsKey.split(",").map(Number)
      : [];

    if (terminalIds.length === 0 && stopIds.length === 0) {
      setImages({});
      setStatus("ready");
      return;
    }

    let active = true;
    setImages({});
    setStatus("loading");

    void getPointImages(terminalIds, stopIds)
      .then((result) => {
        if (!active) return;
        setImages(result);
        setStatus("ready");
      })
      .catch(() => {
        if (!active) return;
        // Photos are optional. A photo-service failure must not hide the map.
        setImages({});
        setStatus("error");
      });

    return () => {
      active = false;
    };
  }, [terminalIdsKey, stopIdsKey]);

  return { images, status };
}

function PointPhotoPreviews({
  placeName,
  images,
  loading = false,
  failed = false,
}: {
  placeName: string;
  images: PointImage[];
  loading?: boolean;
  failed?: boolean;
}) {
  if (images.length === 0) {
    if (loading) {
      return (
        <p role="status" className="mt-2 text-[11px] text-slate-400">
          Loading approved photos...
        </p>
      );
    }

    if (failed) {
      return (
        <p className="mt-2 text-[11px] text-slate-400">
          Photos are temporarily unavailable.
        </p>
      );
    }

    return null;
  }

  const previews = images.slice(0, 2);

  return (
    <section
      aria-label={`${placeName} community photos`}
      className="mt-2 min-w-0"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold text-slate-600">
          Community photos
        </span>
        <span className="shrink-0 text-[10px] text-slate-400">
          {images.length} approved {images.length === 1 ? "photo" : "photos"}
        </span>
      </div>

      <div className={`grid gap-2 ${previews.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
        {previews.map((image, index) => (
          <figure
            key={image.id}
            className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
          >
            <img
              src={image.url}
              alt={
                image.caption?.trim()
                  ? `${placeName}: ${image.caption.trim()}`
                  : `Photo ${index + 1} of ${placeName}`
              }
              loading="lazy"
              className="aspect-[4/3] w-full object-cover"
            />
            <figcaption className="truncate border-t border-slate-100 px-2 py-1.5 text-[10px] text-slate-500">
              {image.caption?.trim() || `Community photo ${index + 1}`}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function PopupPointPhoto({ image, placeName }: { image?: PointImage; placeName: string }) {
  if (!image) return null;

  return (
    <div className="mt-2 w-44">
      <img
        src={image.url}
        alt={image.caption?.trim() ? `${placeName}: ${image.caption.trim()}` : `Photo of ${placeName}`}
        loading="lazy"
        className="h-24 w-full rounded-md object-cover"
      />
      {image.caption?.trim() && (
        <p className="mt-1 line-clamp-2 text-[11px] text-slate-600">
          {image.caption.trim()}
        </p>
      )}
    </div>
  );
}

function FitMapToPositions({ positions }: { positions: Coordinates[] }) {
  const map = useMap();

  useEffect(() => {
    if (positions.length === 0) return;

    if (positions.length === 1) {
      map.setView(positions[0], 16);
      return;
    }

    map.fitBounds(L.latLngBounds(positions), {
      padding: [28, 28],
      maxZoom: 15,
    });
  }, [map, positions]);

  return null;
}

function MapTiles() {
  return (
    <TileLayer
      url={OPEN_STREET_MAP_TILE_URL}
      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    />
  );
}

function PointReportMap({ report }: { report: AdminMapReportRecord }) {
  const snapshot = report.targetSnapshot;
  const name = readSnapshotText(snapshot, "name") ??
    (report.targetType === "terminal" ? "Reported terminal" : "Reported stop");
  const latitude = readSnapshotCoordinate(snapshot, "latitude");
  const longitude = readSnapshotCoordinate(snapshot, "longitude");
  const stopType = readSnapshotText(snapshot, "stop_type");
  const markerStyle = usePointMarkerStyle(report, stopType);
  const pointKind = report.targetType === "terminal" ? "terminal" : "stop";
  const terminalIds = pointKind === "terminal" ? [report.targetId] : [];
  const stopIds = pointKind === "stop" ? [report.targetId] : [];
  const photoState = usePublicPointImages(terminalIds, stopIds);
  const pointImages = photoState.images[getPointImageKey(pointKind, report.targetId)] ?? [];

  const pointMarkerIcon = report.targetType === "terminal"
    ? getMapIcon("terminal")
    : getVehicleMapIcon(markerStyle.vehicleType, markerStyle.color);
  const position: Coordinates | null =
    latitude === null || longitude === null ? null : [latitude, longitude];

  return (
    <div className="space-y-3">
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-3">
          <h4 className="text-sm font-semibold text-[#102E4D]">
            Reported location map
          </h4>
          <p className="mt-0.5 text-xs text-slate-500">
            The map is centered on the exact location captured when the report was submitted.
          </p>
        </div>

        {position ? (
          <MapContainer
            key={`point-report-${report.id}`}
            center={position}
            zoom={16}
            scrollWheelZoom
            className="h-[320px] w-full"
          >
            <MapTiles />
            <Marker
              position={position}
              icon={pointMarkerIcon}
              zIndexOffset={1000}
              riseOnHover
              title={name}
              alt={name}
            >
              <Popup>
                <strong>{name}</strong>
                <br />
                {report.targetType === "terminal"
                  ? "Terminal"
                  : stopType === "train_station"
                    ? "Train station"
                    : "Stop"}
                <PopupPointPhoto image={pointImages[0]} placeName={name} />
              </Popup>
            </Marker>
          </MapContainer>
        ) : (
          <div
            role="status"
            className="px-4 py-6 text-sm text-amber-800"
          >
            This report does not contain valid saved coordinates for the reported location.
          </div>
        )}
      </section>

      <PointPhotoPreviews
        placeName={name}
        images={pointImages}
        loading={photoState.status === "loading"}
        failed={photoState.status === "error"}
      />
    </div>
  );
}

function RouteReportMap({
  reportId,
  route,
  geometry,
  geometryError,
}: {
  reportId: number;
  route: RouteDetails;
  geometry: RouteGeometryResult | null;
  geometryError: string | null;
}) {
  const routeColor = route.transport_types?.color || DEFAULT_MARKER_COLOR;
  const orderedLocations = useMemo(
    () => [...route.route_stops].sort((a, b) => a.stop_order - b.stop_order),
    [route.route_stops],
  );
  const terminalIds = orderedLocations
    .filter((point) => point.kind === "terminal")
    .map((point) => point.ref_id);
  const stopIds = orderedLocations
    .filter((point) => point.kind === "stop")
    .map((point) => point.ref_id);
  const photoState = usePublicPointImages(terminalIds, stopIds);

  const locationPositions = useMemo(
    () => orderedLocations
      .map(getPointCoordinates)
      .filter((position): position is Coordinates => position !== null),
    [orderedLocations],
  );

  const geometryPositions = useMemo(
    () => (geometry?.positions ?? []).filter(
      (position): position is Coordinates =>
        Array.isArray(position) &&
        position.length >= 2 &&
        Number.isFinite(position[0]) &&
        Number.isFinite(position[1]) &&
        position[0] >= -90 &&
        position[0] <= 90 &&
        position[1] >= -180 &&
        position[1] <= 180,
    ),
    [geometry],
  );

  const hasCalculatedGeometry = geometryPositions.length >= 2;
  const linePositions = hasCalculatedGeometry
    ? geometryPositions
    : locationPositions;

  const mapPositions = useMemo(() => {
    const combined = [...linePositions, ...locationPositions];
    const seen = new Set<string>();

    return combined.filter((position) => {
      const key = `${position[0]}:${position[1]}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [linePositions, locationPositions]);

  const firstIndex = 0;
  const lastIndex = orderedLocations.length - 1;

  return (
    <div className="space-y-4">
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-3">
          <h4 className="text-sm font-semibold text-[#102E4D]">
            Reported route map
          </h4>
          <p className="mt-0.5 text-xs text-slate-500">
            Only this route and its ordered locations are shown.
          </p>
        </div>

        {mapPositions.length > 0 ? (
          <MapContainer
            key={`route-report-${reportId}-${route.id}`}
            center={mapPositions[0]}
            zoom={13}
            scrollWheelZoom
            className="h-[340px] w-full"
          >
            <MapTiles />
            <FitMapToPositions positions={mapPositions} />

            {linePositions.length >= 2 && (
              <>
                <Polyline
                  positions={linePositions}
                  pathOptions={{
                    color: "#ffffff",
                    weight: 12,
                    opacity: 0.95,
                  }}
                />
                <Polyline
                  positions={linePositions}
                  pathOptions={{
                    color: routeColor,
                    weight: 7,
                    opacity: 0.95,
                    ...(hasCalculatedGeometry ? {} : { dashArray: "7 8" }),
                  }}
                />
              </>
            )}

            {orderedLocations.map((point, index) => {
              const position = getPointCoordinates(point);
              if (!position) return null;

              const positionLabel = index === firstIndex
                ? "First route location"
                : index === lastIndex
                  ? "Final route location"
                  : null;
              const secondaryLabel = positionLabel
                ? `${positionLabel} · ${getPointTypeLabel(point)}`
                : getPointTypeLabel(point);
              const images = photoState.images[getPointImageKey(point.kind, point.ref_id)] ?? [];

              return (
                <Marker
                  key={`${point.kind}-${point.ref_id}-${point.stop_order}`}
                  position={position}
                  icon={getRouteOrderMapIcon(point.stop_order, routeColor)}
                  zIndexOffset={1000 + index}
                  riseOnHover
                  title={point.name}
                  alt={point.name}
                >
                  <Popup>
                    <strong>{point.name}</strong>
                    <br />
                    {secondaryLabel}
                    <PopupPointPhoto image={images[0]} placeName={point.name} />
                  </Popup>
                </Marker>
              );
            })}
          </MapContainer>
        ) : (
          <div className="px-4 py-8 text-center text-sm text-slate-500">
            No valid coordinates are available for this route's locations.
          </div>
        )}

        {geometryError && locationPositions.length >= 2 && (
          <p className="border-t border-amber-100 bg-amber-50 px-4 py-2.5 text-xs leading-5 text-amber-800">
            The detailed road path could not be loaded. The dashed line connects the saved route locations in order and is an approximate guide only.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h4 className="text-sm font-semibold text-[#102E4D]">
          Ordered route locations
        </h4>

        {orderedLocations.length > 0 ? (
          <ol className="mt-3 space-y-3">
            {orderedLocations.map((point, index) => {
              const positionLabel = index === firstIndex
                ? "First route location"
                : index === lastIndex
                  ? "Final route location"
                  : null;
              const secondaryLabel = positionLabel
                ? `${positionLabel} · ${getPointTypeLabel(point)}`
                : getPointTypeLabel(point);
              const images = photoState.images[getPointImageKey(point.kind, point.ref_id)] ?? [];

              return (
                <li
                  key={`${point.kind}-${point.ref_id}-${point.stop_order}`}
                  className="flex min-w-0 items-start gap-3"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EAF1F8] text-xs font-semibold text-[#102E4D]">
                    {point.stop_order}
                  </span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <p className="break-words text-sm font-medium text-slate-800">
                      {point.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {secondaryLabel}
                    </p>
                    <PointPhotoPreviews
                      placeName={point.name}
                      images={images}
                      loading={photoState.status === "loading"}
                      failed={photoState.status === "error"}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-2 text-sm text-slate-500">
            No ordered route locations are available.
          </p>
        )}
      </section>
    </div>
  );
}

export default function AdminMapReportPreview({ report }: AdminMapReportPreviewProps) {
  const [routePreview, setRoutePreview] = useState<RoutePreviewState>({
    status: "idle",
  });

  useEffect(() => {
    if (report.targetType !== "route") {
      setRoutePreview({ status: "idle" });
      return;
    }

    let active = true;

    async function loadRoutePreview() {
      setRoutePreview({ status: "loading" });

      try {
        const route = await getRouteDetails(report.targetId);

        let geometry: RouteGeometryResult | null = null;
        let geometryError: string | null = null;

        try {
          geometry = await getRouteGeometry(route);
        } catch (error: unknown) {
          geometryError = error instanceof Error
            ? error.message
            : "Unable to calculate the route geometry.";
        }

        if (active) {
          setRoutePreview({
            status: "ready",
            route,
            geometry,
            geometryError,
          });
        }
      } catch (error: unknown) {
        if (active) {
          setRoutePreview({
            status: "error",
            message: error instanceof Error
              ? error.message
              : "Unable to load this route's map information.",
          });
        }
      }
    }

    void loadRoutePreview();

    return () => {
      active = false;
    };
  }, [report.targetType, report.targetId]);

  if (report.targetType !== "route") {
    return <PointReportMap key={report.id} report={report} />;
  }

  if (routePreview.status === "loading" || routePreview.status === "idle") {
    return (
      <div role="status" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        Loading the reported route map and ordered locations...
      </div>
    );
  }

  if (routePreview.status === "error") {
    return (
      <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">
        The reported route map is unavailable. {routePreview.message}
      </div>
    );
  }

  if (routePreview.route.id !== report.targetId) {
    return (
      <div role="status" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
        Loading the reported route map and ordered locations...
      </div>
    );
  }

  return (
    <RouteReportMap
      reportId={report.id}
      route={routePreview.route}
      geometry={routePreview.geometry}
      geometryError={routePreview.geometryError}
    />
  );
}
