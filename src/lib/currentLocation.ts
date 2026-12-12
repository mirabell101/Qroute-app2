import type { Coordinates } from "@/components/transit-map/useTransitMap";

export interface CurrentLocationFix {
  coordinates: Coordinates;
  accuracy: number;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

export type CurrentLocationFailureKind =
  | "denied"
  | "unavailable"
  | "error";

export interface CurrentLocationFailure {
  kind: CurrentLocationFailureKind;
  message: string;
}

type LocationSuccessHandler = (fix: CurrentLocationFix) => void;
type LocationErrorHandler = (failure: CurrentLocationFailure) => void;

const locationOptions: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 20000,
  maximumAge: 0,
};

function getLocationFailure(
  error: GeolocationPositionError,
): CurrentLocationFailure {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return {
        kind: "denied",
        message:
          "Location permission is denied. Enable location access in your browser's site settings, then try again.",
      };

    case error.POSITION_UNAVAILABLE:
      return {
        kind: "unavailable",
        message:
          "Your current location is unavailable. Check your device's location services and try again.",
      };

    case error.TIMEOUT:
      return {
        kind: "unavailable",
        message:
          "Locating your device timed out. Check your location services and try again.",
      };

    default:
      return {
        kind: "error",
        message: "Unable to determine your current location. Please try again.",
      };
  }
}

export function createCurrentLocationWatcher(
  geolocation:
    | Pick<Geolocation, "watchPosition" | "clearWatch">
    | null,
) {
  let watchId: number | null = null;

  const stop = (): void => {
    if (watchId !== null && geolocation) {
      geolocation.clearWatch(watchId);
      watchId = null;
    }
  };

  const start = (
    onSuccess: LocationSuccessHandler,
    onError: LocationErrorHandler,
  ): void => {
    stop();

    if (!geolocation) {
      onError({
        kind: "unavailable",
        message: "Your browser does not support location access.",
      });
      return;
    }

    try {
      watchId = geolocation.watchPosition(
        ({ coords, timestamp }) => {
          onSuccess({
            coordinates: [coords.latitude, coords.longitude],
            accuracy: coords.accuracy,
            heading: Number.isFinite(coords.heading)
              ? coords.heading
              : null,
            speed: Number.isFinite(coords.speed)
              ? coords.speed
              : null,
            timestamp,
          });
        },
        (error) => {
          onError(getLocationFailure(error));
        },
        locationOptions,
      );
    } catch (cause: unknown) {
      onError({
        kind: "error",
        message:
          cause instanceof Error
            ? cause.message
            : "Unable to start location tracking.",
      });
    }
  };

  return {
    start,
    stop,
  };
}