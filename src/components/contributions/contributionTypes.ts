
import type {
  ExistingPoint,
  PointKind,
  StopKind,
} from "@/lib/contributions";

import type { RoutePlacementPoint } from "@/lib/routePlacement";

export type Coordinates = [number, number];

export type FormAction =
  | "terminal"
  | "route"
  | "modify_route";

export interface PhotoItem {
  file: File;
  previewUrl: string;
}

export interface RouteChangePointEdit {
  name: string;
  photos: PhotoItem[];
  latitude?: number;
  longitude?: number;
}

export interface RoutePoint {
  key: string;
  kind: PointKind;
  existingId: number | null;
  name: string;
  description: string;
  stopType: StopKind;
  latitude: number;
  longitude: number;
  photos: PhotoItem[];

  /** Canonical order of the original route point replaced by this new point. */
  replacesPointKey?: string;
}

export interface AutomaticBasePoint extends RoutePlacementPoint {
  source: "base";
  kind: PointKind;
  existingId: number;
  point: ExistingPoint;
}

export interface AutomaticAdditionPoint extends RoutePlacementPoint {
  source: "addition";
  kind: PointKind;
  existingId: number | null;
  point: RoutePoint;
}

export type AutomaticRoutePoint =
  | AutomaticBasePoint
  | AutomaticAdditionPoint;

export const MAX_PHOTOS = 3;
export const MAX_ROUTE_POINTS = 60;
export const MAX_PROPOSED_ROUTE_POINTS = 100;
