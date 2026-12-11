import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";

import ContributionPageContent from "@/components/contributions/ContributionPageContent";
import ContributionSuccessNotice from "@/components/contributions/ContributionSuccessNotice";
import ContributionFormModal from "@/components/contributions/ContributionFormModal";

import type {
  ContributionMapLine,
  ContributionMapMarker,
} from "@/components/contributions/ContributionMap";
import type {
  RouteSequenceEntry,
} from "@/components/contributions/RouteSequencePanel";
import type {
  PhotoPreview,
} from "@/components/contributions/PhotoUploadGrid";

import {
  existingPointTypeLabel,
  getCoordinates,
  getPointStopNumber,
  hasContributionModalRequest,
  parseRouteChangeProposalNotification,
  routePointTypeLabel,
  safeColor,
  toPhotoPreviews,
  toRoutePoint,
} from "@/components/contributions/contributionUtils";

import {
  MAX_PHOTOS,
  MAX_ROUTE_POINTS,
  MAX_PROPOSED_ROUTE_POINTS,
} from "@/components/contributions/contributionTypes";

import type {
  AutomaticBasePoint,
  AutomaticAdditionPoint,
  Coordinates,
  FormAction,
  PhotoItem,
  RouteChangePointEdit,
  RoutePoint,
} from "@/components/contributions/contributionTypes";

import {
  moderateAdminMapImage,
  updateRouteManagementRecord,
} from "@/lib/adminApi";

import {
  attachMapImage,
  attachMapImageWithId,
  validateImage,
} from "@/lib/mapImages";

import {
  attachRouteChangeProposalImage,
  submitRouteChangeProposalWithEdits,
} from "@/lib/routeChangeProposals";

import {
  getMyContributions,
  getTransitCatalog,
  getTransportOptions,
  pointKey,
  submitContribution,
} from "@/lib/contributions";

import type {
  ContributionInput,
  ExistingPoint,
  ExistingRoute,
  MyContribution,
  PointInput,
  PointKind,
  RouteChangePointInput,
  TransportTypeOption,
  TransportVariantOption,
} from "@/lib/contributions";

import {
  buildAutomaticRouteSequence,
  suggestExtendedRouteName,
} from "@/lib/routePlacement";

interface ContributionProps {
  isAdmin?: boolean;
  currentUserId: string;
  onLogout: () => void;
  modalOnly?: boolean;
  onModalOnlyClose?: () => void;
  onModalOnlySubmitted?: () => void;
}

export default function Contribution({
  currentUserId,
  isAdmin = false,
  onLogout,
  modalOnly = false,
  onModalOnlyClose,
  onModalOnlySubmitted,
}: ContributionProps) {
  // ==========================================================
  // ROUTER + NAVIGATION SHORTCUTS
  // ==========================================================

  const location = useLocation();
  const navigate = useNavigate();

  const notificationProposalId =
    parseRouteChangeProposalNotification(location.state);

  const notificationProposalAttemptKey =
    notificationProposalId !== null
      ? `${location.key}:route-change-proposal:${notificationProposalId}`
      : null;

  const openContributionModalRequested =
    hasContributionModalRequest(location.state);

  const contributionModalNavigationAttemptKey =
    openContributionModalRequested
      ? `${location.key}:open-contribution-modal`
      : null;

  // ==========================================================
  // PAGE AND MODAL STATE
  // ==========================================================

  const [showModal, setShowModal] = useState(modalOnly);
  const [showValidation, setShowValidation] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Draft mode and fields.
  const [formAction, setFormAction] =
    useState<FormAction>("terminal");

  const isRouteChange = formAction === "modify_route";
  const kind = formAction === "terminal" ? "terminal" : "route";

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [routeNameEdited, setRouteNameEdited] = useState(false);

  // Vehicle and route selection.
  const [vehicleTypeId, setVehicleTypeId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [selectedExistingRouteId, setSelectedExistingRouteId] =
    useState("");

  const [types, setTypes] = useState<TransportTypeOption[]>([]);
  const [variants, setVariants] = useState<TransportVariantOption[]>([]);
  const [optionsError, setOptionsError] = useState("");

  // Catalog is fetched only after a vehicle type is selected.
  const [existingPoints, setExistingPoints] = useState<ExistingPoint[]>([]);
  const [existingRoutes, setExistingRoutes] = useState<ExistingRoute[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [existingError, setExistingError] = useState("");

  const catalogRequestId = useRef(0);

  // Map and route draft.
  const [pin, setPin] = useState<Coordinates | null>(null);
  const [routePoints, setRoutePoints] = useState<RoutePoint[]>([]);

  // Draft-only edits for original points in the approved route.
  // Contributors keep these edits pending until approval.
  // Administrators apply these edits directly on submission.
  const [routeChangeEdits, setRouteChangeEdits] = useState<
    Record<string, RouteChangePointEdit>
  >({});

  // Original route points marked for removal or replacement.
  // Contributors keep these changes pending until approval.
  // Administrators apply the final route sequence directly.
  const [routeChangeRemovedKeys, setRouteChangeRemovedKeys] =
    useState<string[]>([]);

  const [routeChangeRemarks, setRouteChangeRemarks] = useState("");

  // When a contributor or administrator manually reorders or moves a marker,
  // preserve the visible sequence instead of letting coordinate-based
  // placement reset it.
  const [routeChangeOrder, setRouteChangeOrder] =
    useState<string[] | null>(null);

  const [currentPosition, setCurrentPosition] =
    useState<Coordinates | null>(null);

  const [focus, setFocus] = useState<Coordinates | null>(null);
  const [locationMessage, setLocationMessage] = useState("");

  const autoPinned = useRef(false);

  const [existingQuery, setExistingQuery] = useState("");
  const [inspectKey, setInspectKey] = useState<string | null>(null);
  const [selectedPointKey, setSelectedPointKey] =
    useState<string | null>(null);

  const [selectedPreviewRouteId, setSelectedPreviewRouteId] =
    useState<number | null>(null);

  // Terminal photos.
  const [photos, setPhotos] = useState<PhotoItem[]>([]);

  // ==========================================================
  // CONTRIBUTION HISTORY
  // ==========================================================

  const [mine, setMine] = useState<MyContribution[]>([]);
  const [mineLoading, setMineLoading] = useState(true);
  const [mineError, setMineError] = useState("");

  // Exact proposal opened from a notification.
  const [highlightedProposalId, setHighlightedProposalId] =
    useState<number | null>(null);

  const [notificationProposalError, setNotificationProposalError] =
    useState("");

  // Prevents the same navigation entries from being processed more than once.
  const handledNotificationProposal = useRef<string | null>(null);
  const handledContributionModalNavigation =
    useRef<string | null>(null);

  // ==========================================================
  // DERIVED SELECTIONS AND LOOKUPS
  // ==========================================================

  const selectedType = types.find(
    (type) => String(type.id) === vehicleTypeId
  );

  const typeVariants = variants.filter(
    (variant) => String(variant.transport_type_id) === vehicleTypeId
  );

  const selectedVariant = variants.find(
    (variant) => String(variant.id) === variantId
  );

  const routeColor = safeColor(selectedType?.color);

  const existingByKey = useMemo(
    () =>
      new Map(
        existingPoints.map((point) => [
          pointKey(point.kind, point.id),
          point,
        ] as const)
      ),
    [existingPoints]
  );

  const usedKeys = useMemo(
    () =>
      new Set(
        routePoints.flatMap((point) =>
          point.existingId === null
            ? []
            : [pointKey(point.kind, point.existingId)]
        )
      ),
    [routePoints]
  );

  const query = existingQuery.trim().toLowerCase();

  const matches = useCallback(
    (point: ExistingPoint) =>
      !query || point.name.toLowerCase().includes(query),
    [query]
  );

  const selectedExistingRoute = useMemo(
    () =>
      existingRoutes.find(
        (route) => String(route.id) === selectedExistingRouteId
      ) ?? null,
    [existingRoutes, selectedExistingRouteId]
  );

  const selectedExistingRouteVariant = selectedExistingRoute
    ? variants.find(
        (variant) => variant.id === selectedExistingRoute.variantId
      )
    : undefined;

  const selectedExistingRouteType = selectedExistingRoute
    ? types.find(
        (type) => type.id === selectedExistingRoute.transportTypeId
      )
    : undefined;

  const selectedExistingRouteColor = safeColor(
    selectedExistingRouteType?.color
  );

  const isRail = (
    isRouteChange
      ? selectedExistingRouteVariant?.fare_model
      : selectedVariant?.fare_model
  ) === "matrix";

  const selectedVehicleTypeName = isRouteChange
    ? selectedExistingRouteType?.name ?? ""
    : selectedType?.name ?? "";

  const activeRouteColor = isRouteChange
    ? selectedExistingRouteColor
    : routeColor;

  // ==========================================================
  // DATA LOADING
  // ==========================================================

  const loadMine = useCallback(async () => {
    setMineLoading(true);
    setMineError("");

    try {
      setMine(await getMyContributions(currentUserId));
    } catch (error: unknown) {
      setMineError(
        error instanceof Error
          ? error.message
          : "Unable to load your contributions."
      );
    } finally {
      setMineLoading(false);
    }
  }, [currentUserId]);

  const loadCatalogForVehicle = useCallback(
    async (transportTypeId: number) => {
      const requestId = ++catalogRequestId.current;

      setCatalogLoading(true);
      setExistingError("");
      setExistingPoints([]);
      setExistingRoutes([]);

      try {
        const catalog = await getTransitCatalog(
          currentUserId,
          transportTypeId
        );

        if (requestId !== catalogRequestId.current) return;

        setExistingPoints(catalog.points);
        setExistingRoutes(catalog.routes);
      } catch (error: unknown) {
        if (requestId !== catalogRequestId.current) return;

        setExistingError(
          error instanceof Error
            ? error.message
            : "Unable to load the selected vehicle's approved locations."
        );
      } finally {
        if (requestId === catalogRequestId.current) {
          setCatalogLoading(false);
        }
      }
    },
    [currentUserId]
  );

  // Do not load contribution history when this component is mounted
  // exclusively to display the contribution modal in Route Management.
  useEffect(() => {
    if (!modalOnly) {
      void loadMine();
    }
  }, [loadMine, modalOnly]);

  useEffect(
    () => () => {
      catalogRequestId.current += 1;
    },
    []
  );

  // ==========================================================
  // OPEN EXACT ROUTE-CHANGE PROPOSAL FROM NOTIFICATION
  // ==========================================================

  useEffect(() => {
    if (
      modalOnly ||
      notificationProposalId === null ||
      !notificationProposalAttemptKey ||
      mineLoading ||
      handledNotificationProposal.current === notificationProposalAttemptKey
    ) {
      return;
    }

    // Mark the navigation as handled before changing router state.
    handledNotificationProposal.current = notificationProposalAttemptKey;

    if (mineError) {
      // Do not claim that the proposal is unavailable when the history
      // request itself failed.
      setHighlightedProposalId(null);

      setNotificationProposalError(
        "Your contribution history could not be loaded. Reload the page to try again."
      );
    } else {
      // getMyContributions already retrieves only this contributor's own
      // route-change proposals. Do not use a notification ID to bypass
      // that existing ownership boundary.
      const matchingProposal = mine.find(
        (item) =>
          item.kind === "route_change" &&
          item.id === notificationProposalId
      );

      if (matchingProposal) {
        setHighlightedProposalId(matchingProposal.id);
        setNotificationProposalError("");
      } else {
        setHighlightedProposalId(null);

        setNotificationProposalError(
          "This route-change proposal is not available in your contribution history. It may have been removed or is no longer accessible."
        );
      }
    }

    // Consume the notification state so revisiting or refreshing this
    // history entry does not repeatedly reopen the same proposal.
    navigate(location.pathname, {
      replace: true,
      state: null,
    });
  }, [
    modalOnly,
    notificationProposalId,
    notificationProposalAttemptKey,
    mine,
    mineLoading,
    mineError,
    navigate,
    location.pathname,
  ]);

  // Load vehicle types and variants for both the normal contribution page
  // and the modal-only Route Management integration.
  useEffect(() => {
    let active = true;

    getTransportOptions(currentUserId)
      .then((options) => {
        if (!active) return;

        setTypes(options.types);
        setVariants(options.variants);
        setOptionsError("");
      })
      .catch((error: unknown) => {
        if (!active) return;

        setOptionsError(
          error instanceof Error
            ? error.message
            : "Unable to load vehicle types."
        );
      });

    return () => {
      active = false;
    };
  }, [currentUserId]);

  // Automatically dismiss the submission notice after six seconds.
  useEffect(() => {
    if (!notice) return;

    const timer = window.setTimeout(() => setNotice(""), 6000);

    return () => window.clearTimeout(timer);
  }, [notice]);

  // In modal-only mode, notify Route Management when the modal and its
  // success notice have both been dismissed.
  useEffect(() => {
    if (modalOnly && !showModal && !notice) {
      onModalOnlyClose?.();
    }
  }, [
    modalOnly,
    showModal,
    notice,
    onModalOnlyClose,
  ]);

  // ==========================================================
  // EXISTING LOCATIONS AVAILABLE WHEN CREATING A NEW ROUTE
  // ==========================================================

  const candidates = useMemo(() => {
    if (formAction !== "route" || !vehicleTypeId || !selectedVariant) {
      return [];
    }

    return existingPoints.filter((point) => {
      const key = pointKey(point.kind, point.id);

      if (
        String(point.transportTypeId) !== vehicleTypeId ||
        usedKeys.has(key)
      ) {
        return false;
      }

      if (selectedVariant.fare_model === "matrix") {
        return point.kind === "stop" && point.stopType === "train_station";
      }

      // A route may consist entirely of road stops. A catalog terminal may
      // be selected as the first point; the final point can be converted to
      // a terminal from the sequence editor.
      if (routePoints.length === 0 && point.kind === "terminal") {
        return true;
      }

      return point.kind === "stop" && point.stopType === "road_stop";
    });
  }, [
    formAction,
    vehicleTypeId,
    selectedVariant,
    existingPoints,
    usedKeys,
    routePoints.length,
  ]);

  const lastPoint = routePoints[routePoints.length - 1];

  const lastExisting =
    lastPoint?.existingId !== null && lastPoint?.existingId !== undefined
      ? existingByKey.get(
          pointKey(lastPoint.kind, lastPoint.existingId)
        )
      : undefined;

  const connectedKeys = useMemo(() => {
    if (!lastExisting) return new Set<string>();

    const routeIds = new Set(lastExisting.routeIds);

    return new Set(
      candidates
        .filter((point) =>
          point.routeIds.some((routeId) => routeIds.has(routeId))
        )
        .map((point) => pointKey(point.kind, point.id))
    );
  }, [lastExisting, candidates]);

  const connectedList = candidates.filter(
    (point) =>
      connectedKeys.has(pointKey(point.kind, point.id)) &&
      matches(point)
  );

  const otherTerminals = candidates.filter(
    (point) =>
      point.kind === "terminal" &&
      !connectedKeys.has(pointKey(point.kind, point.id)) &&
      matches(point)
  );

  const otherStops = candidates.filter(
    (point) =>
      point.kind === "stop" &&
      !connectedKeys.has(pointKey(point.kind, point.id)) &&
      matches(point)
  );

  // ==========================================================
  // EXISTING ROUTE'S APPROVED SEQUENCE
  // ==========================================================

  const routeChangeBasePoints = useMemo(
    () =>
      selectedExistingRoute
        ? selectedExistingRoute.keys.flatMap((key) => {
            const point = existingByKey.get(key);
            return point ? [point] : [];
          })
        : [],
    [selectedExistingRoute, existingByKey]
  );

  const routeChangeBaseKeys = useMemo(
    () => new Set(selectedExistingRoute?.keys ?? []),
    [selectedExistingRoute]
  );

  const selectedRouteFirstPoint = selectedExistingRoute
    ? existingByKey.get(selectedExistingRoute.keys[0] ?? "")
    : undefined;

  const selectedRouteLastPoint = selectedExistingRoute
    ? existingByKey.get(
        selectedExistingRoute.keys[
          selectedExistingRoute.keys.length - 1
        ] ?? ""
      )
    : undefined;

  // Do not fall back to the route's stored name here. The Modify Route
  // field is intentionally named from the actual first and last locations.
  // It stays blank until both endpoint records have loaded.
  const selectedRouteEndpointName = useMemo(() => {
    if (!selectedRouteFirstPoint || !selectedRouteLastPoint) {
      return "";
    }

    return (
      suggestExtendedRouteName([
        selectedRouteFirstPoint,
        selectedRouteLastPoint,
      ].map((point) => ({
        key: pointKey(point.kind, point.id),
        latitude: point.latitude,
        longitude: point.longitude,
        name: point.name,
      }))) ?? ""
    );
  }, [selectedRouteFirstPoint, selectedRouteLastPoint]);

  const routeChangeCandidates = useMemo(() => {
    if (!selectedExistingRoute || !selectedExistingRouteVariant) {
      return [];
    }

    return existingPoints.filter((point) => {
      if (
        point.kind !== "stop" ||
        point.transportTypeId !== selectedExistingRoute.transportTypeId
      ) {
        return false;
      }

      const key = pointKey(point.kind, point.id);

      if (routeChangeBaseKeys.has(key) || usedKeys.has(key)) {
        return false;
      }

      return selectedExistingRouteVariant.fare_model === "matrix"
        ? point.stopType === "train_station"
        : point.stopType === "road_stop";
    });
  }, [
    existingPoints,
    selectedExistingRoute,
    selectedExistingRouteVariant,
    routeChangeBaseKeys,
    usedKeys,
  ]);

  const matchingRouteChangeCandidates =
    routeChangeCandidates.filter(matches);

  // ==========================================================
  // AUTOMATIC ROUTE-CHANGE PLACEMENT
  // ==========================================================

  // Keep the coordinate-based placement as the legacy/base sequence.
  // Contributor submissions use this order for their original proposal
  // snapshot, while proposed_stop_order captures the final visible order.
  const automaticRouteChangePlacement = useMemo(() => {
    if (
      !isRouteChange ||
      !selectedExistingRoute ||
      routeChangeBasePoints.length !== selectedExistingRoute.keys.length
    ) {
      return null;
    }

    const basePoints: AutomaticBasePoint[] =
      routeChangeBasePoints.map((point) => {
        const key = pointKey(point.kind, point.id);
        const edit = routeChangeEdits[key];

        return {
          key,
          name: edit?.name ?? point.name,
          latitude: edit?.latitude ?? point.latitude,
          longitude: edit?.longitude ?? point.longitude,
          source: "base",
          kind: point.kind,
          existingId: point.id,
          point,
        };
      });

    const additionPoints: AutomaticAdditionPoint[] =
      routePoints.map((point) => ({
        key: point.key,
        name: point.name,
        latitude: point.latitude,
        longitude: point.longitude,
        source: "addition",
        kind: point.kind,
        existingId: point.existingId,
        point,
      }));

    // Metadata-only and removal-only changes both start from the
    // original canonical sequence.
    if (additionPoints.length === 0) {
      if (routeChangeRemovedKeys.length === 0) {
        return {
          status: "ready" as const,
          proposalType: "extend_route" as const,
          points: basePoints,
          placements: [],
        };
      }

      return {
        status: "ready" as const,
        proposalType: "remove_points" as const,
        points: basePoints,
        placements: [],
      };
    }

    return buildAutomaticRouteSequence(basePoints, additionPoints);
  }, [
    isRouteChange,
    selectedExistingRoute,
    routeChangeBasePoints,
    routePoints,
    routeChangeEdits,
    routeChangeRemovedKeys,
  ]);

  // Apply the manual order over the automatic placement. Newly added
  // points retain their calculated relative insertion when possible.
  const routeChangePlacement = useMemo(() => {
    const placement = automaticRouteChangePlacement;

    if (!placement || placement.status !== "ready") {
      return placement;
    }

    const removedKeys = new Set(routeChangeRemovedKeys);

    const activePoints = placement.points.filter(
      (point) => !removedKeys.has(point.key)
    );

    if (!routeChangeOrder?.length) {
      return { ...placement, points: activePoints };
    }

    const byKey = new Map(
      activePoints.map((point) => [point.key, point] as const)
    );

    const ordered = routeChangeOrder.flatMap((key) => {
      const point = byKey.get(key);
      return point ? [point] : [];
    });

    const seen = new Set(ordered.map((point) => point.key));

    for (let index = 0; index < activePoints.length; index += 1) {
      const point = activePoints[index];

      if (!point || seen.has(point.key)) continue;

      const nextKnownKey = activePoints
        .slice(index + 1)
        .find((candidate) => seen.has(candidate.key))?.key;

      if (nextKnownKey) {
        const insertAt = ordered.findIndex(
          (candidate) => candidate.key === nextKnownKey
        );

        ordered.splice(
          insertAt < 0 ? ordered.length : insertAt,
          0,
          point
        );
      } else {
        const previousKnownKey = activePoints
          .slice(0, index)
          .reverse()
          .find((candidate) => seen.has(candidate.key))?.key;

        const previousIndex = previousKnownKey
          ? ordered.findIndex(
              (candidate) => candidate.key === previousKnownKey
            )
          : -1;

        ordered.splice(
          previousIndex < 0 ? ordered.length : previousIndex + 1,
          0,
          point
        );
      }

      seen.add(point.key);
    }

    return { ...placement, points: ordered };
  }, [
    automaticRouteChangePlacement,
    routeChangeOrder,
    routeChangeRemovedKeys,
  ]);

  const newRouteNameSuggestion = useMemo(() => {
    if (formAction !== "route" || routePoints.length < 2) {
      return null;
    }

    const effectivePoints = routePoints.map((point) => ({
      key: point.key,
      latitude: point.latitude,
      longitude: point.longitude,
      name:
        point.existingId === null
          ? point.name
          : existingByKey.get(
              pointKey(point.kind, point.existingId)
            )?.name ?? point.name,
    }));

    return suggestExtendedRouteName(effectivePoints);
  }, [formAction, routePoints, existingByKey]);

  // The route-name suggestion follows the effective proposed sequence,
  // including manual ordering, conversions, removals, new points,
  // and draft edits to existing locations.
  const routeNameSuggestion = useMemo(() => {
    if (
      routeChangePlacement?.status !== "ready" ||
      routeChangePlacement.points.length < 2
    ) {
      return null;
    }

    const effectivePoints = routeChangePlacement.points.map((item) => ({
      key: item.key,
      latitude: item.latitude,
      longitude: item.longitude,
      name:
        item.source === "base"
          ? routeChangeEdits[item.key]?.name ?? item.name
          : item.name,
    }));

    return suggestExtendedRouteName(effectivePoints);
  }, [routeChangePlacement, routeChangeEdits]);

  useEffect(() => {
    if (routeNameEdited) return;

    if (formAction === "route") {
      setName(newRouteNameSuggestion ?? "");
      return;
    }

    if (isRouteChange) {
      const nextSuggestedName =
        routeChangePlacement?.status === "ready"
          ? routeNameSuggestion ?? ""
          : selectedRouteEndpointName;

      setName(nextSuggestedName);
    }
  }, [
    formAction,
    isRouteChange,
    routeNameEdited,
    newRouteNameSuggestion,
    routeNameSuggestion,
    routeChangePlacement?.status,
    selectedRouteEndpointName,
    selectedExistingRoute?.id,
  ]);

  // ==========================================================
  // EXISTING ROUTE INSPECTION
  // ==========================================================

  const inspectPoint = inspectKey
    ? existingByKey.get(inspectKey)
    : undefined;

  const inspectRoutes = useMemo(
    () =>
      inspectKey
        ? existingRoutes.filter(
            (route) =>
              String(route.transportTypeId) === vehicleTypeId &&
              route.keys.includes(inspectKey)
          )
        : [],
    [existingRoutes, inspectKey, vehicleTypeId]
  );

  const previewLines = useMemo<ContributionMapLine[]>(
    () =>
      inspectRoutes.map((route) => ({
        id: route.id,
        color: safeColor(
          types.find(
            (type) => type.id === route.transportTypeId
          )?.color
        ),
        positions: route.keys.flatMap((key): Coordinates[] => {
          const point = existingByKey.get(key);

          return point
            ? [[point.latitude, point.longitude]]
            : [];
        }),
      })),
    [inspectRoutes, existingByKey, types]
  );

  // ==========================================================
  // COMPLETE SEQUENCE SHOWN BELOW THE MAP
  // ==========================================================

  const routeSequenceEntries = useMemo<RouteSequenceEntry[]>(() => {
    if (isRouteChange) {
      const baseByKey = new Map(
        routeChangeBasePoints.map((point) => [
          pointKey(point.kind, point.id),
          point,
        ] as const)
      );

      const replacementKeys = new Set(
        routePoints.flatMap((point) =>
          point.replacesPointKey
            ? [point.replacesPointKey]
            : []
        )
      );

      const pendingRemovalEntries: RouteSequenceEntry[] =
        routeChangeRemovedKeys.flatMap((key) => {
          // Type conversions already have a replacement in the active
          // sequence. Show a restore row only for genuine removals.
          if (replacementKeys.has(key)) return [];

          const point = baseByKey.get(key);
          if (!point) return [];

          return [{
            key,
            kind: point.kind,
            name: point.name,
            stopNumber: null,
            typeLabel: existingPointTypeLabel(point),
            existing: true,
            editable: false,
            draftIndex: null,
            canMove: false,
            canConvertToStop: false,
            canConvertToTerminal: false,
            canRemove: false,
            canUpload: false,
            pendingRemoval: true,
            photos: [],
            photoLimit: MAX_PHOTOS,
            positionPending: false,
          }];
        });

      if (routeChangePlacement?.status === "ready") {
        let stopNumber = 0;

        const baseIndexes = routeChangePlacement.points.flatMap(
          (item, index) =>
            item.source === "base"
              ? [index]
              : []
        );

        const firstBaseIndex = baseIndexes[0] ?? 0;
        const lastBaseIndex =
          baseIndexes[baseIndexes.length - 1] ?? 0;

        const getSequencePositionLabel = (
          item: AutomaticBasePoint | AutomaticAdditionPoint,
          index: number
        ): string | undefined => {
          if (item.source !== "addition") return undefined;
          if (item.point.replacesPointKey) return "Type conversion";
          if (index < firstBaseIndex) return "Front extension";
          if (index > lastBaseIndex) return "Back extension";
          return "Middle insertion";
        };

        const activeEntries = routeChangePlacement.points.map(
          (item, index): RouteSequenceEntry => {
            if (item.source === "base") {
              const point = item.point;
              const edit = routeChangeEdits[item.key];

              if (point.kind === "stop") stopNumber += 1;

              return {
                key: item.key,
                kind: point.kind,
                name: edit?.name ?? point.name,
                stopNumber:
                  point.kind === "stop"
                    ? stopNumber
                    : null,
                typeLabel: existingPointTypeLabel(point),
                existing: true,
                editable: true,
                draftIndex: index,
                canMove: point.kind === "stop",
                canConvertToStop:
                  point.kind === "terminal" &&
                  selectedExistingRouteVariant?.fare_model === "distance",
                canConvertToTerminal:
                  point.kind === "stop" &&
                  point.stopType === "road_stop" &&
                  (
                    index === 0 ||
                    index === routeChangePlacement.points.length - 1
                  ) &&
                  selectedExistingRouteVariant?.fare_model === "distance",
                canRemove: true,
                canUpload: true,
                photos: toPhotoPreviews(edit?.photos ?? []),
                photoLimit: MAX_PHOTOS,
                positionPending: false,
              };
            }

            const point = item.point;
            const isExisting = point.existingId !== null;

            if (point.kind === "stop") stopNumber += 1;

            return {
              key: point.key,
              kind: point.kind,
              name: point.name,
              stopNumber:
                point.kind === "stop"
                  ? stopNumber
                  : null,
              typeLabel: routePointTypeLabel(point),
              existing: isExisting,
              editable: true,
              draftIndex: index,
              canMove: point.kind === "stop",
              canConvertToStop:
                point.kind === "terminal" &&
                selectedExistingRouteVariant?.fare_model === "distance",
              canConvertToTerminal:
                point.kind === "stop" &&
                point.stopType === "road_stop" &&
                (
                  index === 0 ||
                  index === routeChangePlacement.points.length - 1
                ) &&
                selectedExistingRouteVariant?.fare_model === "distance",
              canRemove: true,
              canUpload: true,
              photos: toPhotoPreviews(point.photos),
              photoLimit: MAX_PHOTOS,
              positionPending: true,
              sequencePositionLabel: getSequencePositionLabel(
                item,
                index
              ),
              vehicleTypeLabel:
                point.kind === "terminal"
                  ? selectedExistingRouteType?.name
                  : undefined,
            };
          }
        );

        return [
          ...activeEntries,
          ...pendingRemovalEntries,
        ];
      }

      const removedKeys = new Set(routeChangeRemovedKeys);

      const fallbackBasePoints = routeChangeOrder?.length
        ? [
            ...routeChangeOrder.flatMap((key) => {
              const point = baseByKey.get(key);

              return point && !removedKeys.has(key)
                ? [point]
                : [];
            }),
            ...routeChangeBasePoints.filter((point) => {
              const key = pointKey(point.kind, point.id);

              return (
                !removedKeys.has(key) &&
                !routeChangeOrder.includes(key)
              );
            }),
          ]
        : routeChangeBasePoints.filter(
            (point) =>
              !removedKeys.has(
                pointKey(point.kind, point.id)
              )
          );

      let stopNumber = 0;

      const entries: RouteSequenceEntry[] =
        fallbackBasePoints.map((point, index) => {
          const key = pointKey(point.kind, point.id);
          const edit = routeChangeEdits[key];

          if (point.kind === "stop") stopNumber += 1;

          return {
            key,
            kind: point.kind,
            name: edit?.name ?? point.name,
            stopNumber:
              point.kind === "stop"
                ? stopNumber
                : null,
            typeLabel: existingPointTypeLabel(point),
            existing: true,
            editable: true,
            draftIndex: index,
            canMove: point.kind === "stop",
            canConvertToStop:
              point.kind === "terminal" &&
              selectedExistingRouteVariant?.fare_model === "distance",
            canConvertToTerminal:
              point.kind === "stop" &&
              point.stopType === "road_stop" &&
              (
                index === 0 ||
                (
                  index === fallbackBasePoints.length - 1 &&
                  routePoints.length === 0
                )
              ) &&
              selectedExistingRouteVariant?.fare_model === "distance",
            canRemove: true,
            canUpload: true,
            photos: toPhotoPreviews(edit?.photos ?? []),
            photoLimit: MAX_PHOTOS,
            positionPending: false,
          };
        });

      for (const point of routePoints) {
        const isExisting = point.existingId !== null;
        const draftIndex = entries.length;

        entries.push({
          key: point.key,
          kind: point.kind,
          name: point.name,
          stopNumber: null,
          typeLabel: routePointTypeLabel(point),
          existing: isExisting,
          editable: true,
          draftIndex: draftIndex >= 0 ? draftIndex : null,
          canMove: point.kind === "stop",
          canConvertToStop:
            point.kind === "terminal" &&
            selectedExistingRouteVariant?.fare_model === "distance",
          canConvertToTerminal:
            point.kind === "stop" &&
            point.stopType === "road_stop" &&
            (
              draftIndex === 0 ||
              draftIndex ===
                fallbackBasePoints.length + routePoints.length - 1
            ) &&
            selectedExistingRouteVariant?.fare_model === "distance",
          canRemove: true,
          canUpload: true,
          photos: toPhotoPreviews(point.photos),
          photoLimit: MAX_PHOTOS,
          positionPending: true,
        });
      }

      return [
        ...entries,
        ...pendingRemovalEntries,
      ];
    }

    return routePoints.map((point, index): RouteSequenceEntry => ({
      key: point.key,
      kind: point.kind,
      name: point.name,
      stopNumber: getPointStopNumber(routePoints, index),
      typeLabel: routePointTypeLabel(point),
      existing: point.existingId !== null,
      editable: point.existingId === null,
      draftIndex: index,
      canMove: point.kind === "stop",
      canConvertToStop:
        point.kind === "terminal" &&
        (
          index === 0 ||
          index === routePoints.length - 1
        ) &&
        selectedVariant?.fare_model === "distance",
      canConvertToTerminal:
        point.kind === "stop" &&
        point.stopType === "road_stop" &&
        (
          index === 0 ||
          index === routePoints.length - 1
        ) &&
        selectedVariant?.fare_model === "distance",
      canRemove: true,
      canUpload:
        point.existingId === null &&
        point.kind === "stop",
      photos:
        point.existingId === null
          ? toPhotoPreviews(point.photos)
          : [],
      // Preserve the existing single-photo behavior for ordinary route drafts;
      // the three-photo feature is specific to route-change proposals.
      photoLimit: 1,
      positionPending: false,
    }));
  }, [
    isRouteChange,
    routeChangePlacement,
    routeChangeBasePoints,
    routePoints,
    routeChangeEdits,
    routeChangeOrder,
    routeChangeRemovedKeys,
    selectedExistingRouteVariant,
    selectedExistingRouteType,
    selectedVariant,
  ]);

  // Pending-removal rows are visible in the editor, but are not part of the
  // active proposed route and therefore must not be sent to the map or line.
  const activeRouteSequenceEntries = useMemo(
    () =>
      routeSequenceEntries.filter(
        (entry) => !entry.pendingRemoval
      ),
    [routeSequenceEntries]
  );

  const routeMarkers = useMemo<ContributionMapMarker[]>(
    () =>
      activeRouteSequenceEntries.map((entry) => {
        const draftPoint = isRouteChange
          ? routePoints.find(
              (point) => point.key === entry.key
            )
          : entry.draftIndex !== null
            ? routePoints[entry.draftIndex]
            : undefined;

        const existingPoint = existingByKey.get(entry.key);
        const edit = routeChangeEdits[entry.key];

        const latitude =
          draftPoint?.latitude ??
          edit?.latitude ??
          existingPoint?.latitude ??
          0;

        const longitude =
          draftPoint?.longitude ??
          edit?.longitude ??
          existingPoint?.longitude ??
          0;

        return {
          key: entry.key,
          kind: entry.kind,
          name: entry.name,
          latitude,
          longitude,
          stopNumber: entry.stopNumber,

          // In route-change mode this index represents the complete proposed
          // sequence (not only the additions array), so original markers can move.
          draftIndex: entry.draftIndex,

          draggable: isRouteChange
            ? true
            : entry.draftIndex !== null && !entry.existing,

          isNewPoint:
            draftPoint !== undefined &&
            draftPoint.existingId === null,
        };
      }),
    [
      isRouteChange,
      activeRouteSequenceEntries,
      routePoints,
      existingByKey,
      routeChangeEdits,
    ]
  );

  const routeLinePositions = useMemo<Coordinates[]>(() => {
    if (isRouteChange) {
      return activeRouteSequenceEntries.flatMap(
        (entry): Coordinates[] => {
          const draftPoint = routePoints.find(
            (point) => point.key === entry.key
          );

          const existingPoint = existingByKey.get(entry.key);
          const edit = routeChangeEdits[entry.key];

          const latitude =
            draftPoint?.latitude ??
            edit?.latitude ??
            existingPoint?.latitude;

          const longitude =
            draftPoint?.longitude ??
            edit?.longitude ??
            existingPoint?.longitude;

          return latitude === undefined || longitude === undefined
            ? []
            : [[latitude, longitude]];
        }
      );
    }

    if (formAction === "route") {
      return getCoordinates(routePoints);
    }

    return [];
  }, [
    isRouteChange,
    activeRouteSequenceEntries,
    routePoints,
    existingByKey,
    routeChangeEdits,
    formAction,
  ]);

  const mapCandidates =
    formAction === "route"
      ? candidates
      : [];

  const mapConnectedKeys =
    formAction === "route"
      ? connectedKeys
      : new Set<string>();

  const mapPreviewLines =
    formAction === "route"
      ? previewLines
      : [];

  // ==========================================================
  // ROUTE-CHANGE ORDER HELPERS
  // ==========================================================

  const getFullRouteChangeOrder = (
    activeKeys: string[]
  ): string[] => {
    const pendingKeys = routeSequenceEntries
      .filter((entry) => entry.pendingRemoval)
      .map((entry) => entry.key);

    const allowedKeys = new Set([
      ...activeKeys,
      ...pendingKeys,
    ]);

    const fullOrder = routeChangeOrder?.length
      ? routeChangeOrder.filter(
          (key) => allowedKeys.has(key)
        )
      : [...activeKeys];

    // A previously saved manual order may not include a location that was
    // added afterwards. Reinsert those active keys at their current visible
    // position rather than appending them to the end of the route.
    for (let index = 0; index < activeKeys.length; index += 1) {
      const key = activeKeys[index];

      if (!key || fullOrder.includes(key)) continue;

      const nextKey = activeKeys
        .slice(index + 1)
        .find((candidate) => fullOrder.includes(candidate));

      if (nextKey) {
        const insertAt = fullOrder.indexOf(nextKey);

        fullOrder.splice(
          insertAt < 0 ? fullOrder.length : insertAt,
          0,
          key
        );

        continue;
      }

      const previousKey = activeKeys
        .slice(0, index)
        .reverse()
        .find((candidate) => fullOrder.includes(candidate));

      const previousIndex = previousKey
        ? fullOrder.indexOf(previousKey)
        : -1;

      fullOrder.splice(
        previousIndex < 0 ? fullOrder.length : previousIndex + 1,
        0,
        key
      );
    }

    if (pendingKeys.length > 0) {
      const canonicalPoints =
        automaticRouteChangePlacement?.status === "ready"
          ? automaticRouteChangePlacement.points
          : [];

      // Preserve existing saved positions. Only keys not present in the
      // current manual order need to be inserted beside their nearest active
      // canonical neighbor.
      for (const key of pendingKeys) {
        if (fullOrder.includes(key)) continue;

        const canonicalIndex = canonicalPoints.findIndex(
          (point) => point.key === key
        );

        const nextKey =
          canonicalIndex >= 0
            ? canonicalPoints
                .slice(canonicalIndex + 1)
                .find((point) =>
                  fullOrder.includes(point.key)
                )?.key
            : undefined;

        if (nextKey) {
          const insertAt = fullOrder.indexOf(nextKey);

          fullOrder.splice(
            insertAt < 0 ? fullOrder.length : insertAt,
            0,
            key
          );

          continue;
        }

        const previousKey =
          canonicalIndex >= 0
            ? canonicalPoints
                .slice(0, canonicalIndex)
                .reverse()
                .find((point) =>
                  fullOrder.includes(point.key)
                )?.key
            : undefined;

        const previousIndex = previousKey
          ? fullOrder.indexOf(previousKey)
          : -1;

        fullOrder.splice(
          previousIndex < 0 ? fullOrder.length : previousIndex + 1,
          0,
          key
        );
      }
    }

    return fullOrder;
  };

  const saveActiveRouteChangeOrder = (
    nextActiveKeys: string[]
  ) => {
    const currentActiveKeys = activeRouteSequenceEntries.map(
      (entry) => entry.key
    );

    const currentActiveSet = new Set(currentActiveKeys);
    const fullOrder = getFullRouteChangeOrder(currentActiveKeys);

    let nextIndex = 0;

    const nextFullOrder = fullOrder.map((key) => {
      if (!currentActiveSet.has(key)) {
        return key;
      }

      const replacementKey = nextActiveKeys[nextIndex];
      nextIndex += 1;

      return replacementKey ?? key;
    });

    while (nextIndex < nextActiveKeys.length) {
      const key = nextActiveKeys[nextIndex];

      if (key) {
        nextFullOrder.push(key);
      }

      nextIndex += 1;
    }

    setRouteChangeOrder(nextFullOrder);
  };

  // ==========================================================
  // LOCATION AND MAP INTERACTION
  // ==========================================================

  const locate = useCallback((pinOnSuccess = false) => {
    if (!navigator.geolocation) {
      setLocationMessage(
        "Your browser does not support location access."
      );
      return;
    }

    setLocationMessage("Finding your location...");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next: Coordinates = [
          position.coords.latitude,
          position.coords.longitude,
        ];

        setCurrentPosition(next);
        setFocus(null);
        setLocationMessage("");

        if (pinOnSuccess && !autoPinned.current) {
          autoPinned.current = true;
          setPin(next);
          setSelectedPointKey("terminal-pin");
        }
      },
      (error) => {
        setLocationMessage(
          error.code === error.PERMISSION_DENIED
            ? "Location permission denied. Tap the map to place your pin."
            : "Could not get your location. Tap the map to place your pin."
        );
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      }
    );
  }, []);

  // In modal-only mode, request the user's position after the existing
  // contribution modal has mounted. This hook must remain outside locate().
  useEffect(() => {
    if (modalOnly) {
      locate(true);
    }
  }, [modalOnly, locate]);

  // ==========================================================
  // DRAFT CLEANUP AND MODAL CONTROLS
  // ==========================================================

  const revokePointPhotos = (points: RoutePoint[]) => {
    points.forEach((point) => {
      point.photos.forEach((photo) => {
        URL.revokeObjectURL(photo.previewUrl);
      });
    });
  };

  const revokeRouteChangeEditPhotos = (
    edits: Record<string, RouteChangePointEdit>
  ) => {
    Object.values(edits).forEach((edit) => {
      edit.photos.forEach((photo) => {
        URL.revokeObjectURL(photo.previewUrl);
      });
    });
  };

  const clearDraft = (nextAction: FormAction) => {
    revokePointPhotos(routePoints);
    revokeRouteChangeEditPhotos(routeChangeEdits);

    photos.forEach((photo) => {
      URL.revokeObjectURL(photo.previewUrl);
    });

    catalogRequestId.current += 1;

    setFormAction(nextAction);
    setName("");
    setDescription("");
    setRouteNameEdited(false);
    setPin(null);
    setRoutePoints([]);
    setRouteChangeEdits({});
    setRouteChangeRemovedKeys([]);
    setRouteChangeRemarks("");
    setRouteChangeOrder(null);
    setPhotos([]);
    setVehicleTypeId("");
    setVariantId("");
    setSelectedExistingRouteId("");
    setExistingPoints([]);
    setExistingRoutes([]);
    setCatalogLoading(false);
    setExistingError("");
    setExistingQuery("");
    setInspectKey(null);
    setSelectedPointKey(null);
    setSelectedPreviewRouteId(null);
    setCurrentPosition(null);
    setFocus(null);
    setLocationMessage("");
    setShowValidation(false);
    setFormError("");
    autoPinned.current = false;
  };

  const resetForm = () => {
    clearDraft("terminal");
  };

  const switchFormAction = (action: FormAction) => {
    if (submitting || action === formAction) return;

    clearDraft(action);
  };

  // Intentionally not memoized: resetForm reads the current draft state.
  // This avoids retaining the initial render's photo and route-point arrays.
  const openModal = () => {
    resetForm();
    setShowModal(true);
    locate(true);
  };

  const closeModal = () => {
    if (submitting) return;

    setShowModal(false);
    resetForm();
  };

  // ==========================================================
  // OPEN CONTRIBUTION MODAL FROM EXISTING NAVIGATION SHORTCUT
  // ==========================================================

  useEffect(() => {
    if (
      !openContributionModalRequested ||
      !contributionModalNavigationAttemptKey ||
      !isAdmin ||
      handledContributionModalNavigation.current ===
        contributionModalNavigationAttemptKey
    ) {
      return;
    }

    // Mark the navigation entry before opening the modal. This prevents
    // React Strict Mode or a subsequent render from opening it twice.
    handledContributionModalNavigation.current =
      contributionModalNavigationAttemptKey;

    openModal();

    // Consume the one-time instruction. Refreshing the contribution page
    // will therefore not automatically open the modal again.
    navigate(location.pathname, {
      replace: true,
      state: null,
    });
  }, [
    openContributionModalRequested,
    contributionModalNavigationAttemptKey,
    isAdmin,
    openModal,
    navigate,
    location.pathname,
  ]);

  // ==========================================================
  // VEHICLE TYPE AND EXISTING ROUTE SELECTION
  // ==========================================================

  const handleVehicleTypeChange = (value: string) => {
    setVehicleTypeId(value);
    setVariantId("");
    setSelectedExistingRouteId("");
    setName("");
    setRouteNameEdited(false);
    setExistingQuery("");
    setInspectKey(null);
    setSelectedPointKey(null);
    setSelectedPreviewRouteId(null);

    revokePointPhotos(routePoints);
    revokeRouteChangeEditPhotos(routeChangeEdits);

    setRoutePoints([]);
    setRouteChangeEdits({});
    setRouteChangeRemovedKeys([]);
    setRouteChangeRemarks("");
    setRouteChangeOrder(null);

    if (!value) {
      catalogRequestId.current += 1;
      setExistingPoints([]);
      setExistingRoutes([]);
      setExistingError("");
      setCatalogLoading(false);
      return;
    }

    if (formAction === "terminal") {
      catalogRequestId.current += 1;
      setExistingPoints([]);
      setExistingRoutes([]);
      setCatalogLoading(false);
      return;
    }

    void loadCatalogForVehicle(Number(value));
  };

  const handleExistingRouteChange = (value: string) => {
    revokePointPhotos(routePoints);
    revokeRouteChangeEditPhotos(routeChangeEdits);

    setRouteChangeEdits({});
    setRouteChangeRemovedKeys([]);
    setRouteChangeRemarks("");
    setRouteChangeOrder(null);
    setSelectedExistingRouteId(value);
    setRoutePoints([]);
    setName("");
    setRouteNameEdited(false);
    setExistingQuery("");
    setInspectKey(null);
    setSelectedPointKey(null);
    setFormError("");
    setShowValidation(false);
    setSelectedPreviewRouteId(null);

    if (!value) {
      setVariantId("");
      setFocus(null);
      return;
    }

    const route = existingRoutes.find(
      (item) => String(item.id) === value
    );

    if (!route) {
      setVariantId("");
      setFocus(null);
      setFormError(
        "The selected route is no longer available. Reload the vehicle catalog and try again."
      );
      return;
    }

    setVariantId(String(route.variantId));

    // Let the endpoint-based name effect populate the field after the
    // selected route's first and last location records are available.
    setName("");
    setRouteNameEdited(false);

    const firstPoint = existingByKey.get(route.keys[0] ?? "");

    if (firstPoint) {
      setFocus([
        firstPoint.latitude,
        firstPoint.longitude,
      ]);
    } else {
      setFocus(null);
      setFormError(
        "The selected route's starting location could not be loaded."
      );
    }
  };

  const handleMapPick = (position: Coordinates) => {
    if (formAction === "terminal") {
      setPin(position);
      setSelectedPointKey("terminal-pin");
      setFormError("");
      return;
    }

    if (!vehicleTypeId || (formAction === "route" && !variantId)) {
      setFormError(
        "Choose a vehicle type and variant before adding route locations."
      );
      return;
    }

    if (isRouteChange) {
      if (!selectedExistingRoute) {
        setFormError(
          "Select an approved route before adding locations."
        );
        return;
      }

      if (
        catalogLoading ||
        routeChangeBasePoints.length !== selectedExistingRoute.keys.length
      ) {
        setFormError(
          "Wait for the complete approved route to load before adding a stop."
        );
        return;
      }

      if (
        routeChangeBasePoints.length + routePoints.length >=
        MAX_PROPOSED_ROUTE_POINTS
      ) {
        setFormError(
          "The proposed route cannot contain more than 100 locations."
        );
        return;
      }
    } else if (routePoints.length >= MAX_ROUTE_POINTS) {
      setFormError(
        "A new route cannot contain more than 60 locations."
      );
      return;
    }

    const pointKind: PointKind = "stop";

    const point: RoutePoint = {
      key: crypto.randomUUID(),
      kind: pointKind,
      existingId: null,
      name: "",
      description: "",
      stopType: isRail ? "train_station" : "road_stop",
      latitude: position[0],
      longitude: position[1],
      photos: [],
    };

    setRoutePoints((previous) => [
      ...previous,
      point,
    ]);

    setSelectedPointKey(point.key);
    setFormError("");
  };

  // ==========================================================
  // ADD APPROVED POINTS TO A NEW ROUTE
  // ==========================================================

  const addExistingKeys = (keys: string[]) => {
    const next = [...routePoints];

    const used = new Set(
      next.flatMap((point) =>
        point.existingId === null
          ? []
          : [pointKey(point.kind, point.existingId)]
      )
    );

    let lastAdded: ExistingPoint | null = null;

    for (
      let keyIndex = 0;
      keyIndex < keys.length;
      keyIndex += 1
    ) {
      const key = keys[keyIndex];

      if (!key) continue;

      const point = existingByKey.get(key);

      if (!point || used.has(key)) continue;

      if (next.length >= MAX_ROUTE_POINTS) {
        setFormError(
          "A new route cannot contain more than 60 locations."
        );
        break;
      }

      // Distance-based routes may begin and/or end with a terminal, but a
      // terminal must never be inserted between road stops.
      const terminalIsEndpoint =
        point.kind === "terminal" &&
        (next.length === 0 || keyIndex === keys.length - 1);

      const valid = isRail
        ? point.kind === "stop" &&
          point.stopType === "train_station"
        : point.kind === "terminal"
          ? terminalIsEndpoint
          : point.kind === "stop" &&
            point.stopType === "road_stop";

      if (!valid) continue;

      next.push(toRoutePoint(point));
      used.add(key);
      lastAdded = point;
    }

    if (next.length !== routePoints.length) {
      setRoutePoints(next);
    }

    if (lastAdded) {
      setFocus([
        lastAdded.latitude,
        lastAdded.longitude,
      ]);

      setSelectedPointKey(
        pointKey(lastAdded.kind, lastAdded.id)
      );
    }
  };

  const addExistingPoint = (point: ExistingPoint) => {
    const key = pointKey(point.kind, point.id);

    addExistingKeys([key]);
    setInspectKey(key);
    setSelectedPreviewRouteId(null);
  };

  const addRouteChangeExistingPoint = (point: ExistingPoint) => {
    if (!selectedExistingRoute) {
      setFormError("Select an approved route first.");
      return;
    }

    if (point.kind !== "stop") {
      setFormError(
        "Only existing stops can be added through this workflow. Terminal relocation is handled separately."
      );
      return;
    }

    const key = pointKey(point.kind, point.id);

    if (routeChangeBaseKeys.has(key)) {
      setFormError(
        "This stop is already part of the selected route."
      );
      return;
    }

    if (usedKeys.has(key)) {
      setFormError(
        "This stop has already been added to your proposal."
      );
      return;
    }

    if (point.transportTypeId !== selectedExistingRoute.transportTypeId) {
      setFormError(
        "This stop is not compatible with the selected route's vehicle type."
      );
      return;
    }

    if (
      selectedExistingRouteVariant?.fare_model === "matrix" &&
      point.stopType !== "train_station"
    ) {
      setFormError(
        "This route can only use train stations."
      );
      return;
    }

    if (
      selectedExistingRouteVariant?.fare_model === "distance" &&
      point.stopType !== "road_stop"
    ) {
      setFormError(
        "This route can only use road stops."
      );
      return;
    }

    if (
      routeChangeBasePoints.length + routePoints.length >=
      MAX_PROPOSED_ROUTE_POINTS
    ) {
      setFormError(
        "The proposed route cannot contain more than 100 locations."
      );
      return;
    }

    const routePoint = toRoutePoint(point);

    setRoutePoints((previous) => [
      ...previous,
      routePoint,
    ]);

    setSelectedPointKey(routePoint.key);
    setFocus([
      point.latitude,
      point.longitude,
    ]);
    setFormError("");
  };

  const updateRoutePoint = (
    key: string,
    updates: Partial<RoutePoint>
  ) => {
    setRoutePoints((previous) =>
      previous.map((point) =>
        point.key === key
          ? { ...point, ...updates }
          : point
      )
    );
  };

  // ==========================================================
  // ROUTE REORDERING
  // ==========================================================

  const moveRoutePoint = (
    index: number,
    direction: -1 | 1
  ) => {
    if (isRouteChange) {
      const currentEntries = activeRouteSequenceEntries;
      const target = index + direction;
      const moving = currentEntries[index];
      const neighbor = currentEntries[target];

      // Reorder stops only. Terminals remain fixed as route endpoints.
      if (
        !moving ||
        !neighbor ||
        moving.kind !== "stop" ||
        neighbor.kind !== "stop"
      ) {
        return;
      }

      const nextOrder = currentEntries.map(
        (entry) => entry.key
      );

      [
        nextOrder[index],
        nextOrder[target],
      ] = [
        nextOrder[target],
        nextOrder[index],
      ];

      saveActiveRouteChangeOrder(nextOrder);
      setSelectedPointKey(moving.key);
      return;
    }

    setRoutePoints((previous) => {
      const target = index + direction;

      if (target < 0 || target >= previous.length) {
        return previous;
      }

      const next = [...previous];

      [
        next[index],
        next[target],
      ] = [
        next[target],
        next[index],
      ];

      return next;
    });
  };

  const moveRoutePointTo = (
    fromIndex: number,
    toIndex: number
  ) => {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0
    ) {
      return;
    }

    if (isRouteChange) {
      const currentEntries = activeRouteSequenceEntries;
      const moving = currentEntries[fromIndex];
      const target = currentEntries[toIndex];

      // Reordering is limited to stops. Terminals remain fixed at the route ends.
      if (
        !moving ||
        !target ||
        moving.kind !== "stop" ||
        target.kind !== "stop"
      ) {
        return;
      }

      const nextOrder = currentEntries.map(
        (entry) => entry.key
      );

      const [movedKey] = nextOrder.splice(fromIndex, 1);

      if (!movedKey) return;

      nextOrder.splice(toIndex, 0, movedKey);

      saveActiveRouteChangeOrder(nextOrder);
      setSelectedPointKey(moving.key);
      return;
    }

    if (
      fromIndex >= routePoints.length ||
      toIndex >= routePoints.length
    ) {
      return;
    }

    const movedPoint = routePoints[fromIndex];

    if (!movedPoint) return;

    setRoutePoints((previous) => {
      if (
        fromIndex >= previous.length ||
        toIndex >= previous.length ||
        fromIndex === toIndex
      ) {
        return previous;
      }

      const next = [...previous];
      const [moved] = next.splice(fromIndex, 1);

      if (!moved) return previous;

      next.splice(toIndex, 0, moved);

      return next;
    });

    setSelectedPointKey(movedPoint.key);
  };

  const moveRouteChangePointOnMap = (
    sequenceIndex: number,
    position: Coordinates
  ) => {
    const entry = activeRouteSequenceEntries[sequenceIndex];

    if (!entry) return;

    saveActiveRouteChangeOrder(
      activeRouteSequenceEntries.map(
        (item) => item.key
      )
    );

    const draftPoint = routePoints.find(
      (point) => point.key === entry.key
    );

    if (draftPoint) {
      updateRoutePoint(entry.key, {
        latitude: position[0],
        longitude: position[1],
      });

      return;
    }

    const original = existingByKey.get(entry.key);

    if (!original) return;

    setRouteChangeEdits((current) => ({
      ...current,
      [entry.key]: {
        name: current[entry.key]?.name ?? original.name,
        photos: current[entry.key]?.photos ?? [],
        latitude: position[0],
        longitude: position[1],
      },
    }));

    setSelectedPointKey(entry.key);
    setFormError("");
  };

  // ==========================================================
  // POINT CONVERSION
  // ==========================================================

  const convertRoutePointKind = (
    key: string,
    targetKind: PointKind
  ) => {
    const sequenceIndex = activeRouteSequenceEntries.findIndex(
      (entry) => entry.key === key
    );

    const sequenceEntry =
      activeRouteSequenceEntries[sequenceIndex];

    if (!sequenceEntry) return;

    const isEndpoint =
      sequenceIndex === 0 ||
      sequenceIndex === activeRouteSequenceEntries.length - 1;

    if (targetKind === "terminal" && !isEndpoint) {
      setFormError(
        "A terminal can only be placed at the beginning or end of a route. Convert an interior terminal to a stop instead."
      );
      return;
    }

    if (isRouteChange) {
      if (selectedExistingRouteVariant?.fare_model !== "distance") {
        setFormError(
          "Only distance-based routes can use terminals. Rail routes must use stations."
        );
        return;
      }

      const draft = routePoints.find(
        (point) => point.key === key
      );

      const originalForConversion = existingByKey.get(key);

      const sourceStopType =
        draft?.stopType ??
        originalForConversion?.stopType;

      if (
        targetKind === "terminal" &&
        sequenceEntry.kind === "stop" &&
        sourceStopType !== "road_stop"
      ) {
        setFormError(
          "Only a road stop at a distance-based route endpoint can be converted into a terminal."
        );
        return;
      }

      // Converting a replacement back to its original type restores
      // the original shared point and preserves its pending edits.
      if (draft?.replacesPointKey) {
        const original = existingByKey.get(
          draft.replacesPointKey
        );

        if (original?.kind === targetKind) {
          const originalKey = draft.replacesPointKey;
          const originalPoint = existingByKey.get(originalKey);

          setRouteChangeRemovedKeys((previous) =>
            previous.filter(
              (item) => item !== originalKey
            )
          );

          saveActiveRouteChangeOrder(
            activeRouteSequenceEntries.map((entry) =>
              entry.key === key
                ? originalKey
                : entry.key
            )
          );

          setRouteChangeEdits((previous) => ({
            ...previous,
            [originalKey]: {
              name:
                draft.name ||
                previous[originalKey]?.name ||
                originalPoint?.name ||
                "",
              latitude: draft.latitude,
              longitude: draft.longitude,
              photos:
                draft.photos ??
                previous[originalKey]?.photos ??
                [],
            },
          }));

          setRoutePoints((previous) =>
            previous.filter(
              (point) => point.key !== key
            )
          );

          setSelectedPointKey(originalKey);
          setFormError("");
          return;
        }

        if (draft.kind === targetKind) return;

        updateRoutePoint(key, {
          kind: targetKind,
          existingId: null,
          stopType: "road_stop",
        });

        setSelectedPointKey(key);
        setFormError("");
        return;
      }

      // A newly placed or reused point that is not part of the original
      // route can be represented as a new point of the other kind.
      if (draft) {
        if (draft.kind === targetKind) return;

        updateRoutePoint(key, {
          kind: targetKind,
          existingId: null,
          stopType: "road_stop",
        });

        setSelectedPointKey(key);
        setFormError("");
        return;
      }

      const original = existingByKey.get(key);

      if (!original || !routeChangeBaseKeys.has(key)) {
        setFormError(
          "The selected route location is no longer available."
        );
        return;
      }

      if (original.kind === targetKind) return;

      if (
        routeChangeBasePoints.length + routePoints.length >=
        MAX_PROPOSED_ROUTE_POINTS
      ) {
        setFormError(
          "The proposed route cannot contain more than 100 locations."
        );
        return;
      }

      const originalEdit = routeChangeEdits[key];

      const replacementKey =
        `replacement-${original.kind}-${original.id}-${crypto.randomUUID()}`;

      const replacement: RoutePoint = {
        key: replacementKey,
        kind: targetKind,
        existingId: null,
        name: originalEdit?.name ?? original.name,
        description: "",
        stopType: "road_stop",
        latitude: originalEdit?.latitude ?? original.latitude,
        longitude: originalEdit?.longitude ?? original.longitude,
        photos: originalEdit?.photos ?? [],
        replacesPointKey: key,
      };

      setRoutePoints((previous) => [
        ...previous,
        replacement,
      ]);

      setRouteChangeRemovedKeys((previous) =>
        previous.includes(key)
          ? previous
          : [...previous, key]
      );

      setRouteChangeEdits((previous) => {
        if (!previous[key]) return previous;

        return {
          ...previous,
          [key]: {
            ...previous[key],
            photos: [],
          },
        };
      });

      const nextOrder = activeRouteSequenceEntries.map(
        (entry) =>
          entry.key === key
            ? replacementKey
            : entry.key
      );

      saveActiveRouteChangeOrder(nextOrder);
      setSelectedPointKey(replacementKey);
      setFocus([
        replacement.latitude,
        replacement.longitude,
      ]);
      setFormError("");
      return;
    }

    if (
      formAction !== "route" ||
      selectedVariant?.fare_model !== "distance"
    ) {
      setFormError(
        "Only distance-based route endpoints can be converted to terminals or stops."
      );
      return;
    }

    const draft = routePoints.find(
      (point) => point.key === key
    );

    if (
      targetKind === "terminal" &&
      draft?.kind === "stop" &&
      draft.stopType !== "road_stop"
    ) {
      setFormError(
        "Only a road stop can be converted into a terminal."
      );
      return;
    }

    if (!draft) return;
    if (draft.kind === targetKind) return;

    updateRoutePoint(key, {
      kind: targetKind,
      existingId: null,
      stopType: "road_stop",
    });

    setSelectedPointKey(key);
    setFormError("");
  };

  // ==========================================================
  // REMOVE / RESTORE ROUTE POINTS
  // ==========================================================

  const removeRoutePoint = (key: string) => {
    const target = routePoints.find(
      (point) => point.key === key
    );

    // Original approved route locations are not deleted immediately.
    // They are removed from the final sequence.
    if (
      isRouteChange &&
      !target &&
      routeChangeBaseKeys.has(key)
    ) {
      if (routeChangeRemovedKeys.includes(key)) return;

      setRouteChangeRemovedKeys((previous) =>
        previous.includes(key)
          ? previous
          : [...previous, key]
      );

      if (selectedPointKey === key) {
        setSelectedPointKey(null);
      }

      setFormError("");
      return;
    }

    const isRoutePointReplacement =
      isRouteChange && !!target?.replacesPointKey;

    // A converted point's photo is transferred back to the original
    // shared point when the conversion is undone.
    if (target && !isRoutePointReplacement) {
      target.photos.forEach((photo) => {
        URL.revokeObjectURL(photo.previewUrl);
      });
    }

    if (selectedPointKey === key) {
      setSelectedPointKey(null);
    }

    if (isRoutePointReplacement && target?.replacesPointKey) {
      const originalKey = target.replacesPointKey;
      const originalPoint = existingByKey.get(originalKey);

      setRouteChangeRemovedKeys((previous) =>
        previous.filter(
          (item) => item !== originalKey
        )
      );

      saveActiveRouteChangeOrder(
        activeRouteSequenceEntries.map((entry) =>
          entry.key === key
            ? originalKey
            : entry.key
        )
      );

      setRouteChangeEdits((previous) => ({
        ...previous,
        [originalKey]: {
          name:
            target.name ||
            previous[originalKey]?.name ||
            originalPoint?.name ||
            "",
          latitude: target.latitude,
          longitude: target.longitude,
          photos:
            target.photos ??
            previous[originalKey]?.photos ??
            [],
        },
      }));
    } else if (isRouteChange) {
      const currentActiveKeys = activeRouteSequenceEntries.map(
        (entry) => entry.key
      );

      const nextOrder = getFullRouteChangeOrder(
        currentActiveKeys
      ).filter((item) => item !== key);

      setRouteChangeOrder(nextOrder);
    }

    setRoutePoints((previous) =>
      previous.filter(
        (point) => point.key !== key
      )
    );
  };

  const restoreRoutePoint = (key: string) => {
    if (
      !isRouteChange ||
      !routeChangeRemovedKeys.includes(key) ||
      !routeChangeBaseKeys.has(key)
    ) {
      return;
    }

    setRouteChangeRemovedKeys((previous) =>
      previous.filter(
        (item) => item !== key
      )
    );

    setSelectedPointKey(key);
    setFormError("");
  };

  // ==========================================================
  // PHOTO HANDLING
  // ==========================================================

  const addTerminalPhotos = (files: File[]) => {
    const validFiles: File[] = [];
    let validationMessage = "";

    for (const file of files) {
      const problem = validateImage(file);

      if (problem) {
        validationMessage ||= problem;
        continue;
      }

      validFiles.push(file);
    }

    const room = Math.max(
      0,
      MAX_PHOTOS - photos.length
    );

    const acceptedFiles = validFiles.slice(0, room);

    const accepted: PhotoItem[] = acceptedFiles.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));

    setPhotos((previous) => [
      ...previous,
      ...accepted,
    ]);

    if (validationMessage) {
      setFormError(validationMessage);
    } else if (validFiles.length > room) {
      setFormError(
        `A maximum of ${MAX_PHOTOS} photos can be attached to a terminal.`
      );
    } else {
      setFormError("");
    }
  };

  const removeTerminalPhoto = (index: number) => {
    const target = photos[index];

    if (target) {
      URL.revokeObjectURL(target.previewUrl);
    }

    setPhotos((previous) =>
      previous.filter(
        (_, photoIndex) => photoIndex !== index
      )
    );
  };

  const addPointPhotos = (
    key: string,
    files: File[]
  ) => {
    const routePoint = routePoints.find(
      (point) => point.key === key
    );

    const existing = isRouteChange
      ? existingByKey.get(key)
      : undefined;

    if (
      !routePoint &&
      (!existing || !routeChangeBaseKeys.has(key))
    ) {
      return;
    }

    const validFiles: File[] = [];
    let validationMessage = "";

    for (const file of files) {
      const problem = validateImage(file);

      if (problem) {
        validationMessage ||= problem;
        continue;
      }

      validFiles.push(file);
    }

    const currentPhotos =
      routePoint?.photos ??
      routeChangeEdits[key]?.photos ??
      [];

    const photoLimit = isRouteChange
      ? MAX_PHOTOS
      : 1;

    const remaining = Math.max(
      0,
      photoLimit - currentPhotos.length
    );

    if (remaining === 0) {
      setFormError(
        validationMessage ||
          `Each ${isRouteChange ? "proposed route" : "route"} location can have up to ${photoLimit} photo${photoLimit === 1 ? "" : "s"}.`
      );
      return;
    }

    const acceptedFiles = validFiles.slice(0, remaining);

    const accepted: PhotoItem[] = acceptedFiles.map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));

    if (accepted.length > 0) {
      if (routePoint) {
        updateRoutePoint(key, {
          photos: [
            ...routePoint.photos,
            ...accepted,
          ],
        });
      } else if (existing) {
        setRouteChangeEdits((current) => ({
          ...current,
          [key]: {
            name: current[key]?.name ?? existing.name,
            photos: [
              ...(current[key]?.photos ?? []),
              ...accepted,
            ],
            latitude: current[key]?.latitude,
            longitude: current[key]?.longitude,
          },
        }));
      }
    }

    if (validationMessage) {
      setFormError(validationMessage);
    } else if (validFiles.length > remaining) {
      setFormError(
        `A maximum of ${photoLimit} photo${photoLimit === 1 ? "" : "s"} can be attached to each ${isRouteChange ? "proposed route" : "route"} location.`
      );
    } else {
      setFormError("");
    }
  };

  const removePointPhoto = (
    key: string,
    photoIndex: number
  ) => {
    const routePoint = routePoints.find(
      (point) => point.key === key
    );

    if (routePoint) {
      const target = routePoint.photos[photoIndex];

      if (!target) return;

      URL.revokeObjectURL(target.previewUrl);

      updateRoutePoint(key, {
        photos: routePoint.photos.filter(
          (_, index) => index !== photoIndex
        ),
      });

      return;
    }

    const previous = routeChangeEdits[key];
    const target = previous?.photos[photoIndex];

    if (!target) return;

    URL.revokeObjectURL(target.previewUrl);

    const original = existingByKey.get(key);

    if (!original) return;

    setRouteChangeEdits((current) => ({
      ...current,
      [key]: {
        name: current[key]?.name ?? original.name,
        photos: (current[key]?.photos ?? []).filter(
          (_, index) => index !== photoIndex
        ),
        latitude: current[key]?.latitude,
        longitude: current[key]?.longitude,
      },
    }));
  };

  const handleRoutePointNameChange = (
    key: string,
    value: string
  ) => {
    const routePoint = routePoints.find(
      (point) => point.key === key
    );

    if (routePoint) {
      updateRoutePoint(key, { name: value });
      return;
    }

    if (!isRouteChange || !routeChangeBaseKeys.has(key)) {
      return;
    }

    const original = existingByKey.get(key);

    if (!original) return;

    setRouteChangeEdits((current) => ({
      ...current,
      [key]: {
        name: value,
        photos: current[key]?.photos ?? [],
        latitude: current[key]?.latitude,
        longitude: current[key]?.longitude,
      },
    }));
  };

  // ==========================================================
  // VALIDATION
  // ==========================================================

  const validateNormalContribution = (): string | null => {
    if (!vehicleTypeId) {
      return "Choose the type of vehicle.";
    }

    if (kind === "terminal") {
      if (!name.trim()) {
        return "Give this terminal a name.";
      }

      if (!pin) {
        return "Tap the map to place the terminal pin.";
      }

      return null;
    }

    if (!name.trim()) {
      return "Give the route a name.";
    }

    if (!variantId) {
      return "Choose the vehicle variant.";
    }

    if (routePoints.length < 2) {
      return "Add at least two route locations.";
    }

    if (routePoints.some((point) => !point.name.trim())) {
      return "Every route location needs a name.";
    }

    if (isRail) {
      if (
        routePoints.some(
          (point) =>
            point.kind !== "stop" ||
            point.stopType !== "train_station"
        )
      ) {
        return "Rail routes can only use train stations.";
      }

      return null;
    }

    if (
      routePoints.some(
        (point) =>
          point.kind === "stop" &&
          point.stopType !== "road_stop"
      )
    ) {
      return "Distance-based routes can only use road locations.";
    }

    if (
      routePoints
        .slice(1, -1)
        .some((point) => point.kind === "terminal")
    ) {
      return "Terminals can only appear at the beginning or end of a route.";
    }

    return null;
  };

  const validateRouteChangeProposal = (): string | null => {
    if (!vehicleTypeId) {
      return "Choose the vehicle type first.";
    }

    if (!selectedExistingRoute) {
      return "Choose an approved route to modify.";
    }

    if (
      routeChangeBasePoints.length !==
      selectedExistingRoute.keys.length
    ) {
      return "The selected route could not be loaded completely. Reload the vehicle catalog and try again.";
    }

    if (!selectedExistingRouteVariant) {
      return "The selected route's variant is unavailable.";
    }

    const hasStructuralRouteChange =
      routePoints.length > 0 ||
      routeChangeRemovedKeys.length > 0;

    const hasExplicitRouteNameChange =
      routeNameEdited &&
      name.trim().length > 0 &&
      name.trim() !== selectedExistingRoute.name;

    const hasRouteChangePhotos =
      routePoints.some((point) => point.photos.length > 0) ||
      Object.values(routeChangeEdits).some(
        (edit) => edit.photos.length > 0
      );

    if (
      !hasStructuralRouteChange &&
      !hasExplicitRouteNameChange &&
      !hasRouteChangePhotos
    ) {
      return "Make a route change before submitting. You can add a location, convert or remove an existing location, rename the route, or add a photo.";
    }

    if (
      routeChangeBasePoints.length + routePoints.length >
      MAX_PROPOSED_ROUTE_POINTS
    ) {
      return "A proposed route cannot contain more than 100 locations.";
    }

    if (routePoints.some((point) => !point.name.trim())) {
      return "Every new route location needs a name.";
    }

    if (routeChangeRemarks.trim().length > 1000) {
      return "Contributor remarks cannot exceed 1,000 characters.";
    }

    const replacementKeys = routePoints
      .map((point) => point.replacesPointKey)
      .filter((value): value is string => !!value);

    if (new Set(replacementKeys).size !== replacementKeys.length) {
      return "An original route location cannot be replaced more than once.";
    }

    if (
      replacementKeys.some(
        (key) => !routeChangeRemovedKeys.includes(key)
      )
    ) {
      return "Every converted original route location must be marked for removal.";
    }

    if (
      routeChangeRemovedKeys.some(
        (key) => !routeChangeBaseKeys.has(key)
      )
    ) {
      return "A removal request refers to a location outside the selected route.";
    }

    if (routeChangePlacement?.status !== "ready") {
      return (
        routeChangePlacement?.message ??
        "The automatic route position could not be determined."
      );
    }

    if (routeChangePlacement.points.length < 2) {
      return "A route must retain at least two locations. Restore one or more locations before submitting this removal request.";
    }

    const unnamedPoint = routeChangePlacement.points.some((item) => {
      const pointName =
        item.source === "base"
          ? routeChangeEdits[item.key]?.name ?? item.point.name
          : item.point.name;

      return !pointName.trim();
    });

    if (unnamedPoint) {
      return "Every terminal and stop in the proposed route needs a name.";
    }

    if (!name.trim()) {
      return "Give the proposed route a name.";
    }

    if (name.trim().length > 180) {
      return "The route name cannot exceed 180 characters.";
    }

    const finalPoints = routeChangePlacement.points;

    if (
      finalPoints
        .slice(1, -1)
        .some((point) => point.kind === "terminal")
    ) {
      return "Terminals can only appear at the beginning or end of a route.";
    }

    const seen = new Set<string>();

    for (const point of routePoints) {
      if (selectedExistingRouteVariant.fare_model === "matrix") {
        if (
          point.kind !== "stop" ||
          point.stopType !== "train_station"
        ) {
          return "Rail route proposals can only contain train stations.";
        }
      } else if (
        point.kind === "stop" &&
        point.stopType !== "road_stop"
      ) {
        return "This route can only use road stops.";
      }

      if (point.existingId === null) continue;

      const key = pointKey(point.kind, point.existingId);

      if (routeChangeBaseKeys.has(key)) {
        return "A location already in the route cannot be added again.";
      }

      if (seen.has(key)) {
        return "The same existing location cannot be added more than once.";
      }

      seen.add(key);

      const existing = existingByKey.get(key);

      if (!existing) {
        return "One of the selected locations is unavailable. Remove it and select another.";
      }

      if (
        existing.transportTypeId !==
        selectedExistingRoute.transportTypeId
      ) {
        return "An existing location is incompatible with the selected route.";
      }

      if (
        selectedExistingRouteVariant.fare_model === "matrix" &&
        (
          existing.kind !== "stop" ||
          existing.stopType !== "train_station"
        )
      ) {
        return "This rail route can only use train stations.";
      }

      if (
        selectedExistingRouteVariant.fare_model === "distance" &&
        existing.kind === "stop" &&
        existing.stopType !== "road_stop"
      ) {
        return "This route can only use road stops.";
      }
    }

    return null;
  };

  const validate = () =>
    isRouteChange
      ? validateRouteChangeProposal()
      : validateNormalContribution();

  // ==========================================================
  // SUBMISSION PAYLOADS
  // ==========================================================

  const buildInput = (): ContributionInput | null => {
    if (kind === "terminal") {
      if (!pin) return null;

      return {
        kind: "terminal",
        transportTypeId: Number(vehicleTypeId),
        name: name.trim(),
        description: description.trim(),
        stopType: "road_stop",
        latitude: pin[0],
        longitude: pin[1],
      };
    }

    const points: PointInput[] = routePoints.map((point) => ({
      kind: point.kind,
      existingId: point.existingId,
      name: point.name.trim(),
      description:
        point.existingId !== null
          ? ""
          : point.description.trim(),
      stopType: point.stopType,
      latitude: point.latitude,
      longitude: point.longitude,
    }));

    return {
      kind: "route",
      name: name.trim(),
      variantId: Number(variantId),
      points,
    };
  };

  const buildRouteChangePoint = (
    point: RoutePoint
  ): RouteChangePointInput => {
    if (point.existingId !== null) {
      return {
        kind: point.kind,
        existingId: point.existingId,
      };
    }

    if (point.kind === "terminal") {
      return {
        kind: "terminal",
        existingId: null,
        name: point.name.trim(),
        latitude: point.latitude,
        longitude: point.longitude,
      };
    }

    return {
      kind: "stop",
      existingId: null,
      name: point.name.trim(),
      description: point.description.trim(),
      stopType: point.stopType,
      latitude: point.latitude,
      longitude: point.longitude,
    };
  };

  const buildRouteChangeInput = () => {
    const automatic = automaticRouteChangePlacement;
    const proposed = routeChangePlacement;

    if (
      !selectedExistingRoute ||
      automatic?.status !== "ready" ||
      proposed?.status !== "ready"
    ) {
      return null;
    }

    // The base proposal RPC validates a canonical list that must contain
    // every original route location in its original relative order. Do not
    // use the final editor order for this list: removals and manual reorders
    // are represented separately by pointEdits.proposedStopOrder and
    // pointEdits.removeFromRoute.
    //
    // Rebuild that canonical list from the selected route's ordered keys,
    // then place only the additions around/between those base points using
    // the automatic placement metadata. This makes it impossible for a
    // manual editor reorder or a removal to omit/reorder an original point
    // in the legacy `points` payload.
    const canonicalBasePoints: AutomaticBasePoint[] =
      routeChangeBasePoints.map((point) => {
        const key = pointKey(point.kind, point.id);
        const edit = routeChangeEdits[key];

        return {
          key,
          name: edit?.name ?? point.name,
          latitude: edit?.latitude ?? point.latitude,
          longitude: edit?.longitude ?? point.longitude,
          source: "base",
          kind: point.kind,
          existingId: point.id,
          point,
        };
      });

    const automaticAdditions = automatic.points.filter(
      (item): item is AutomaticAdditionPoint => item.source === "addition"
    );

    if (automaticAdditions.length !== routePoints.length) {
      throw new Error(
        "The added locations could not be matched to the selected route sequence. Reload the route and try again."
      );
    }

    const placementByKey = new Map(
      automatic.placements.map((placement) => [
        placement.pointKey,
        placement,
      ] as const)
    );

    const frontAdditions: AutomaticAdditionPoint[] = [];
    const middleAdditions = new Map<number, AutomaticAdditionPoint[]>();
    const backAdditions: AutomaticAdditionPoint[] = [];

    // `automaticAdditions` is already in deterministic coordinate order
    // within each segment. Keep that order when regrouping the additions.
    for (const addition of automaticAdditions) {
      const placement = placementByKey.get(addition.key);

      if (!placement) {
        throw new Error(
          "A new location is missing its calculated route position. Reposition it and try again."
        );
      }

      if (placement.position === "front") {
        frontAdditions.push(addition);
      } else if (placement.position === "back") {
        backAdditions.push(addition);
      } else {
        const segmentIndex = placement.afterBasePointIndex;
        if (
          !Number.isInteger(segmentIndex) ||
          segmentIndex < 0 ||
          segmentIndex >= canonicalBasePoints.length - 1
        ) {
          throw new Error(
            "A new location refers to an invalid original route segment. Reposition it and try again."
          );
        }

        const segmentAdditions = middleAdditions.get(segmentIndex) ?? [];
        segmentAdditions.push(addition);
        middleAdditions.set(segmentIndex, segmentAdditions);
      }
    }

    const canonicalPoints: Array<AutomaticBasePoint | AutomaticAdditionPoint> = [
      ...frontAdditions,
    ];

    for (let index = 0; index < canonicalBasePoints.length; index += 1) {
      const basePoint = canonicalBasePoints[index];
      if (!basePoint) continue;

      canonicalPoints.push(basePoint);
      canonicalPoints.push(...(middleAdditions.get(index) ?? []));
    }

    canonicalPoints.push(...backAdditions);

    // Fail in the UI rather than sending a malformed proposal if any base
    // location is missing, duplicated, or out of its original relative order.
    const expectedBaseKeys = selectedExistingRoute.keys;
    const submittedBaseKeys = canonicalPoints
      .filter((item): item is AutomaticBasePoint => item.source === "base")
      .map((item) => item.key);

    if (
      submittedBaseKeys.length !== expectedBaseKeys.length ||
      submittedBaseKeys.some((key, index) => key !== expectedBaseKeys[index])
    ) {
      throw new Error(
        "The selected route's original locations could not be preserved in order. Reload the route before submitting this proposal."
      );
    }

    const canonicalKeys = canonicalPoints.map((item) => item.key);
    if (new Set(canonicalKeys).size !== canonicalKeys.length) {
      throw new Error(
        "The proposed route contains a repeated location. Remove the duplicate and try again."
      );
    }

    const points: RouteChangePointInput[] = canonicalPoints.map((item) => {
      if (item.source === "base") {
        return {
          kind: item.point.kind,
          existingId: item.point.id,
        };
      }

      return buildRouteChangePoint(item.point);
    });

    const proposedOrderByKey = new Map(
      proposed.points.map((item, index) => [
        item.key,
        index + 1,
      ] as const)
    );

    const finalPointCount = proposed.points.length;
    let removedOrderIndex = 0;

    const pointEdits = canonicalPoints.map((item, index) => {
      const isRemoved =
        item.source === "base" &&
        routeChangeRemovedKeys.includes(item.key);

      const proposedStopOrder = isRemoved
        ? finalPointCount + (++removedOrderIndex)
        : proposedOrderByKey.get(item.key);

      if (!proposedStopOrder) {
        throw new Error(
          "The proposed route sequence is incomplete. Restore missing locations or rebuild the final order before submitting."
        );
      }

      if (isRemoved) {
        return {
          stopOrder: index + 1,
          proposedStopOrder,
          removeFromRoute: true,
        };
      }

      if (item.source === "base") {
        const original = item.point;
        const edit = routeChangeEdits[item.key];

        const proposedName = (
          edit?.name ?? original.name
        ).trim();

        const latitude =
          edit?.latitude ?? original.latitude;

        const longitude =
          edit?.longitude ?? original.longitude;

        const nameChanged =
          proposedName !== original.name;

        const coordinatesChanged =
          latitude !== original.latitude ||
          longitude !== original.longitude;

        return {
          stopOrder: index + 1,
          proposedStopOrder,
          ...(nameChanged ? { proposedName } : {}),
          ...(coordinatesChanged
            ? { latitude, longitude }
            : {}),
        };
      }

      if (item.point.existingId === null) {
        const replacesStopOrder = item.point.replacesPointKey
          ? canonicalPoints.findIndex(
              (candidate) =>
                candidate.key === item.point.replacesPointKey
            ) + 1
          : undefined;

        return {
          stopOrder: index + 1,
          proposedStopOrder,
          ...(replacesStopOrder && replacesStopOrder > 0
            ? { replacesStopOrder }
            : {}),
        };
      }

      const original = existingByKey.get(
        pointKey(item.point.kind, item.point.existingId)
      );

      const proposedName = item.point.name.trim();

      const nameChanged =
        !!original &&
        proposedName !== original.name;

      const coordinatesChanged = !!original && (
        item.point.latitude !== original.latitude ||
        item.point.longitude !== original.longitude
      );

      return {
        stopOrder: index + 1,
        proposedStopOrder,
        ...(nameChanged ? { proposedName } : {}),
        ...(coordinatesChanged
          ? {
              latitude: item.point.latitude,
              longitude: item.point.longitude,
            }
          : {}),
      };
    });

    const hasStructuralRouteChange =
      routePoints.length > 0 ||
      routeChangeRemovedKeys.length > 0;

    const hasRouteChangePhotos =
      routePoints.some((point) => point.photos.length > 0) ||
      Object.values(routeChangeEdits).some(
        (edit) => edit.photos.length > 0
      );

    // An automatically suggested endpoint name must not silently rename
    // the route during a photo-only proposal.
    const shouldSubmitProposedName =
      name.trim().length > 0 &&
      name.trim() !== selectedExistingRoute.name &&
      (routeNameEdited || hasStructuralRouteChange);

    return {
      routeId: selectedExistingRoute.id,
      proposalType: automatic.proposalType,
      proposedName: shouldSubmitProposedName
        ? name.trim()
        : undefined,
      hasPhotoChanges: hasRouteChangePhotos,
      points,
      pointEdits,
      contributorRemarks: routeChangeRemarks.trim(),
    };
  };

  // ==========================================================
  // PHOTO UPLOADS
  // ==========================================================

  const uploadRoutePointImages = async (
    resultPoints: { kind: PointKind; id: number }[],
    files: (File | null)[]
  ) => {
    let failures = 0;

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      const saved = resultPoints[index];

      if (!file || !saved) continue;

      if (await attachMapImage(saved.kind, saved.id, file)) {
        failures += 1;
      }
    }

    return failures;
  };

  const uploadRouteProposalImages = async (
    proposalId: number,
    placementPoints: (
      | AutomaticBasePoint
      | AutomaticAdditionPoint
    )[]
  ) => {
    let failures = 0;

    for (
      let index = 0;
      index < placementPoints.length;
      index += 1
    ) {
      const item = placementPoints[index];

      if (!item) continue;

      const pointPhotos =
        item.source === "base"
          ? routeChangeEdits[item.key]?.photos ?? []
          : item.point.photos;

      // The image RPC uses proposed_stop_order, so upload photos in the
      // final visible sequence rather than canonical snapshot order.
      for (const photo of pointPhotos.slice(0, MAX_PHOTOS)) {
        const uploadError = await attachRouteChangeProposalImage(
          proposalId,
          index + 1,
          photo.file
        );

        if (uploadError) {
          failures += 1;
        }
      }
    }

    return failures;
  };

  // ==========================================================
  // DIRECT ADMIN ROUTE MODIFICATION
  // ==========================================================

  /**
   * Uploads administrator route-change photos to the selected existing
   * location, identifies the image created by this upload, and approves it.
   *
   * The image is only approved when its new image record can be identified
   * uniquely and its creator matches the current administrator.
   */
  const uploadAdminRouteChangeImages = async (
    placementPoints: (
      | AutomaticBasePoint
      | AutomaticAdditionPoint
    )[],
    createdPointIds: Map<
      string,
      { kind: PointKind; id: number }
    >
  ): Promise<number> => {
    let failures = 0;

    for (const item of placementPoints) {
      let pointReference: {
        kind: PointKind;
        id: number;
      };

      if (item.source === "base") {
        pointReference = {
          kind: item.point.kind,
          id: item.point.id,
        };
      } else if (item.point.existingId !== null) {
        pointReference = {
          kind: item.point.kind,
          id: item.point.existingId,
        };
      } else {
        const created = createdPointIds.get(item.key);

        if (!created) {
          failures += item.point.photos.length;
          continue;
        }

        pointReference = created;
      }

      const pointPhotos =
        item.source === "base"
          ? routeChangeEdits[item.key]?.photos ?? []
          : item.point.photos;

      for (const photo of pointPhotos.slice(0, MAX_PHOTOS)) {
        try {
          // The upload helper returns the exact map_images row ID created by
          // this request. Do not identify it through a before/after list or
          // createdBy: admins can legitimately have NULL created_by under
          // the existing database trigger's trusted-moderator branch.
          const uploadResult = await attachMapImageWithId(
            pointReference.kind,
            pointReference.id,
            photo.file
          );

          if (uploadResult.error || uploadResult.id === null) {
            failures += 1;
            continue;
          }

          // Moderation uses the exact ID returned by the INSERT. The backend
          // then publishes the approved private image to public Storage.
          await moderateAdminMapImage(
            currentUserId,
            uploadResult.id,
            "approve"
          );
        } catch {
          failures += 1;
        }
      }
    }

    return failures;
  };

  /**
   * Applies an administrator's existing-route changes directly.
   *
   * It does not create a route-change proposal.
   *
   * New locations are submitted through the existing contribution RPC,
   * which performs administrator auto-approval. Existing locations and
   * the target route are then updated through the protected Route
   * Management API.
   */
  const submitAdminRouteChangeDirectly = async (
    placementPoints: (
      | AutomaticBasePoint
      | AutomaticAdditionPoint
    )[]
  ): Promise<number> => {
    if (!isAdmin) {
      throw new Error(
        "Administrator access is required to apply route changes directly."
      );
    }

    if (!selectedExistingRoute) {
      throw new Error(
        "Choose an approved route before saving changes."
      );
    }

    const createdPointIds = new Map<
      string,
      { kind: PointKind; id: number }
    >();

    // --------------------------------------------------------
    // 1. CREATE NEW LOCATIONS
    // --------------------------------------------------------
    // The existing submit_contribution RPC automatically
    // approves newly created locations for administrators.
    // --------------------------------------------------------

    for (const point of routePoints) {
      if (point.existingId !== null) {
        continue;
      }

      let input: ContributionInput;

      if (point.kind === "terminal") {
        input = {
          kind: "terminal",
          existingId: null,
          transportTypeId:
            selectedExistingRoute.transportTypeId,
          name: point.name.trim(),
          description: "",
          stopType: point.stopType,
          latitude: point.latitude,
          longitude: point.longitude,
        };
      } else {
        input = {
          kind: "stop",
          existingId: null,
          transportTypeId:
            selectedExistingRoute.transportTypeId,
          name: point.name.trim(),
          description: point.description.trim(),
          stopType: point.stopType,
          latitude: point.latitude,
          longitude: point.longitude,
        };
      }

      const result = await submitContribution(input);

      if (result.moderationStatus !== "approved") {
        throw new Error(
          "A new route location was not automatically approved. The route was not updated. Verify the administrator role before trying again."
        );
      }

      const created = result.points.find(
        (saved) => saved.kind === point.kind
      );

      if (!created) {
        throw new Error(
          `Unable to retrieve the newly created ${point.kind}.`
        );
      }

      createdPointIds.set(point.key, {
        kind: created.kind,
        id: created.id,
      });
    }

    // --------------------------------------------------------
    // 2. RESOLVE THE COMPLETE FINAL ROUTE SEQUENCE
    // --------------------------------------------------------

    const finalStops = placementPoints.map((item) => {
      if (item.source === "base") {
        return {
          kind: item.point.kind,
          id: item.point.id,
        };
      }

      if (item.point.existingId !== null) {
        return {
          kind: item.point.kind,
          id: item.point.existingId,
        };
      }

      const created = createdPointIds.get(item.key);

      if (!created) {
        throw new Error(
          `Unable to resolve the newly created location "${item.name}".`
        );
      }

      return created;
    });

    if (finalStops.length < 2 || finalStops.length > 100) {
      throw new Error(
        "The final route must contain between 2 and 100 locations."
      );
    }

    // --------------------------------------------------------
    // 3. APPLY EXISTING LOCATION NAME / COORDINATE EDITS
    // --------------------------------------------------------
    // Existing shared locations are updated as records.
    // This does not create a route-change proposal.
    // --------------------------------------------------------

    for (const item of placementPoints) {
      let original: ExistingPoint | undefined;
      let nextName = "";
      let nextLatitude = 0;
      let nextLongitude = 0;

      if (item.source === "base") {
        original = item.point;

        const edit = routeChangeEdits[item.key];

        nextName = (edit?.name ?? original.name).trim();
        nextLatitude =
          edit?.latitude ?? original.latitude;
        nextLongitude =
          edit?.longitude ?? original.longitude;
      } else {
        if (item.point.existingId === null) {
          // Newly created locations already contain their draft
          // name and coordinates.
          continue;
        }

        original = existingByKey.get(
          pointKey(item.point.kind, item.point.existingId)
        );

        if (!original) {
          throw new Error(
            "An existing route location could not be loaded."
          );
        }

        nextName = item.point.name.trim();
        nextLatitude = item.point.latitude;
        nextLongitude = item.point.longitude;
      }

      if (!original) {
        throw new Error(
          "An existing route location could not be resolved."
        );
      }

      if (
        !Number.isFinite(nextLatitude) ||
        nextLatitude < -90 ||
        nextLatitude > 90 ||
        !Number.isFinite(nextLongitude) ||
        nextLongitude < -180 ||
        nextLongitude > 180
      ) {
        throw new Error(
          `The coordinates for "${nextName}" are invalid.`
        );
      }

      const updates: Record<string, unknown> = {};

      if (nextName !== original.name) {
        updates.name = nextName;
      }

      if (nextLatitude !== original.latitude) {
        updates.latitude = nextLatitude;
      }

      if (nextLongitude !== original.longitude) {
        updates.longitude = nextLongitude;
      }

      if (Object.keys(updates).length > 0) {
        await updateRouteManagementRecord(
          currentUserId,
          original.kind,
          original.id,
          updates
        );
      }
    }

    // --------------------------------------------------------
    // 4. DETERMINE THE ROUTE NAME
    // --------------------------------------------------------
    // A photo-only change must not accidentally rename the route
    // because the automatically suggested endpoint name differs
    // from its currently saved name.
    // --------------------------------------------------------

    const hasStructuralRouteChange =
      routePoints.length > 0 ||
      routeChangeRemovedKeys.length > 0;

    const hasExplicitRouteNameChange =
      routeNameEdited &&
      name.trim().length > 0 &&
      name.trim() !== selectedExistingRoute.name;

    const shouldUpdateRouteName =
      name.trim().length > 0 &&
      name.trim() !== selectedExistingRoute.name &&
      (hasExplicitRouteNameChange || hasStructuralRouteChange);

    const finalRouteName = shouldUpdateRouteName
      ? name.trim()
      : selectedExistingRoute.name;

    // --------------------------------------------------------
    // 5. UPDATE THE EXISTING ROUTE DIRECTLY
    // --------------------------------------------------------
    // Preserve the existing route ID and replace only its
    // configuration and ordered route_stops sequence.
    // --------------------------------------------------------

    await updateRouteManagementRecord(
      currentUserId,
      "route",
      selectedExistingRoute.id,
      {
        name: finalRouteName,
        transport_type_id:
          selectedExistingRoute.transportTypeId,
        variant_id: selectedExistingRoute.variantId,
        stops: finalStops,
      }
    );

    // --------------------------------------------------------
    // 6. UPLOAD AND APPROVE ADMIN-ATTACHED PHOTOS
    // --------------------------------------------------------

    return uploadAdminRouteChangeImages(
      placementPoints,
      createdPointIds
    );
  };

  // ==========================================================
  // SUBMIT CONTRIBUTION
  // ==========================================================

  const handleSubmit = async () => {
    if (submitting) return;

    setShowValidation(true);

    const problem = validate();

    if (problem) {
      setFormError(problem);
      return;
    }

    setFormError("");
    setSubmitting(true);

    try {
      if (isRouteChange) {
        const placement = routeChangePlacement;

        if (!placement || placement.status !== "ready") {
          throw new Error(
            "The automatic route sequence is not ready."
          );
        }

        // ----------------------------------------------------
        // ADMIN DIRECT-SAVE PATH
        // ----------------------------------------------------
        // Administrators must not create pending route-change
        // proposals for their own modifications.
        // ----------------------------------------------------

        if (isAdmin) {
          const photoFailures =
            await submitAdminRouteChangeDirectly(
              placement.points as (
                | AutomaticBasePoint
                | AutomaticAdditionPoint
              )[]
            );

          setShowModal(false);
          resetForm();

          if (!modalOnly) {
            void loadMine();
          }

          setNotice(
            photoFailures > 0
              ? `The route was updated successfully, but ${photoFailures} photo(s) could not be uploaded or approved. Check Map Image Review.`
              : "Route updated successfully. The administrator's changes were applied directly without pending review."
          );

          // Refresh Route Management after the direct update succeeds.
          if (modalOnly) {
            onModalOnlySubmitted?.();
          }

          return;
        }

        // ----------------------------------------------------
        // REGULAR CONTRIBUTOR PROPOSAL PATH
        // ----------------------------------------------------
        // This is unchanged: non-admin contributors create
        // proposals that remain pending until admin review.
        // ----------------------------------------------------

        const proposalInput = buildRouteChangeInput();

        if (!proposalInput) {
          throw new Error(
            "Unable to construct the proposed route sequence."
          );
        }

        // Capture the selected route after an explicit null check. Keeping
        // this stable local reference also preserves TypeScript's narrowing
        // across the asynchronous catalog refresh below.
        const routeBeingModified = selectedExistingRoute;

        if (!routeBeingModified) {
          throw new Error(
            "Choose an approved route to modify before submitting."
          );
        }

        // The proposal's canonical base list must match the currently saved
        // route sequence. Refresh the catalog immediately before submission
        // so an edit opened before another moderator/user changed the route
        // cannot send a stale original sequence to the database.
        const latestCatalog = await getTransitCatalog(
          currentUserId,
          routeBeingModified.transportTypeId
        );
        const latestRoute = latestCatalog.routes.find(
          (route) => route.id === routeBeingModified.id
        );

        if (!latestRoute) {
          throw new Error(
            "This route is no longer available for modification. Reload the vehicle catalog and choose an active approved route."
          );
        }

        const routeSequenceChanged =
          latestRoute.keys.length !== routeBeingModified.keys.length ||
          latestRoute.keys.some(
            (key, index) => key !== routeBeingModified.keys[index]
          );

        if (routeSequenceChanged) {
          throw new Error(
            "This route's approved locations changed while the form was open. Close Modify Route, reload the vehicle catalog, and reopen the route before submitting."
          );
        }

        const result =
          await submitRouteChangeProposalWithEdits(proposalInput);

        const photoFailures = await uploadRouteProposalImages(
          result.proposalId,
          placement.points as (
            | AutomaticBasePoint
            | AutomaticAdditionPoint
          )[]
        );

        setShowModal(false);
        resetForm();

        if (!modalOnly) {
          void loadMine();
        }

        setNotice(
          photoFailures > 0
            ? `Route-change proposal #${result.proposalId} submitted, but ${photoFailures} photo(s) could not be uploaded.`
            : `Route-change proposal #${result.proposalId} submitted for admin review. The approved route remains unchanged until approval.`
        );

        // Route Management refreshes its pending-review queue only after
        // the proposal itself has actually been submitted successfully.
        if (modalOnly) {
          onModalOnlySubmitted?.();
        }

        return;
      }

      // ======================================================
      // NORMAL CONTRIBUTION SUBMISSION
      // ======================================================

      const input = buildInput();

      if (!input) {
        throw new Error(
          "Unable to construct the contribution. Check the selected location."
        );
      }

      const pointFiles = routePoints.map(
        (point) => point.photos[0]?.file ?? null
      );

      const terminalFiles = photos.map(
        (photo) => photo.file
      );

      const result = await submitContribution(input);

      let photoFailures = 0;

      if (input.kind === "route") {
        photoFailures += await uploadRoutePointImages(
          result.points,
          pointFiles
        );
      } else if (result.points[0]) {
        for (const file of terminalFiles) {
          if (
            await attachMapImage(
              result.points[0].kind,
              result.points[0].id,
              file
            )
          ) {
            photoFailures += 1;
          }
        }
      }

      setShowModal(false);
      resetForm();

      if (!modalOnly) {
        void loadMine();
      }

      const autoApproved =
        result.moderationStatus === "approved";

      setNotice(
        photoFailures > 0
          ? autoApproved
            ? `Submitted and approved, but ${photoFailures} photo(s) could not be uploaded.`
            : `Submitted for admin review, but ${photoFailures} photo(s) could not be uploaded.`
          : autoApproved
            ? "Submitted and approved. It can now appear on the map."
            : "Submitted! An admin will review it before it appears on the map."
      );

      // Notify Route Management after the normal route or terminal
      // contribution has been created successfully.
      if (modalOnly) {
        onModalOnlySubmitted?.();
      }
    } catch (error: unknown) {
      setFormError(
        error instanceof Error
          ? error.message
          : "Unable to submit. Try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  // ==========================================================
  // NAVIGATION AND DISPLAY DATA
  // ==========================================================

  const terminalPhotoPreviews: PhotoPreview[] =
    toPhotoPreviews(photos);

  const highlightedContributionKey =
    highlightedProposalId !== null
      ? `route-change-${highlightedProposalId}`
      : null;

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <main
      className={
        modalOnly
          ? "relative"
          : "relative h-screen w-screen overflow-hidden bg-[#f7f7f7]"
      }
    >
      {!modalOnly && (
        <ContributionPageContent
          currentUserId={currentUserId}
          isAdmin={isAdmin}
          onLogout={onLogout}
          onOpenModal={openModal}
          contributions={mine}
          loading={mineLoading}
          error={mineError}
          notificationProposalError={notificationProposalError}
          highlightedContributionKey={highlightedContributionKey}
        />
      )}

      {/* The same existing contribution modal is used by both the regular
          Contribution page and the modal-only Route Management integration. */}
      {showModal && (
        <ContributionFormModal
          state={{
            formAction,
            submitting,
            showValidation,
            formError,
            vehicleTypeId,
            variantId,
            selectedExistingRouteId,
            name,
            description,
            existingQuery,
            selectedPointKey,
            selectedPreviewRouteId,
            pin,
            currentPosition,
            focus,
            locationMessage,
            routeChangeRemarks,
            routePointCount: routePoints.length,
            terminalPhotos: terminalPhotoPreviews,
          }}
          data={{
            types,
            typeVariants,
            existingByKey,
            existingRoutes,
            catalogLoading,
            existingError,
            optionsError,
            selectedExistingRoute,
            selectedRouteFirstPoint,
            selectedRouteLastPoint,
            selectedExistingRouteType,
            selectedExistingRouteVariant,
            selectedVehicleTypeName,
            activeRouteColor,
            routeMarkers,
            candidatePoints: mapCandidates,
            connectedKeys: mapConnectedKeys,
            linePositions: routeLinePositions,
            previewLines: mapPreviewLines,
            routeSequenceEntries,
            routeChangePlacement,
            connectedList,
            otherTerminals,
            otherStops,
            lastExistingPoint: lastExisting,
            matchingRouteChangeCandidates,
            inspectKey,
            inspectPoint,
            inspectRoutes,
          }}
          actions={{
            onClose: closeModal,
            onDismissError: () => setFormError(""),
            onSwitchAction: switchFormAction,
            onVehicleTypeChange: handleVehicleTypeChange,
            onVariantChange: setVariantId,
            onExistingRouteChange: handleExistingRouteChange,
            onLocate: () => locate(),
            onMapPick: handleMapPick,
            onPickExisting: isRouteChange
              ? addRouteChangeExistingPoint
              : addExistingPoint,
            onAddExistingPoint: addExistingPoint,
            onAddRouteChangeExistingPoint: addRouteChangeExistingPoint,
            onAddExistingKeys: addExistingKeys,
            onSelectPoint: setSelectedPointKey,
            onMovePin: setPin,
            onMoveRoutePoint: (index, position) => {
              if (isRouteChange) {
                moveRouteChangePointOnMap(index, position);
                return;
              }

              const point = routePoints[index];

              if (!point) return;

              updateRoutePoint(point.key, {
                latitude: position[0],
                longitude: position[1],
              });
            },
            onNameChange: (value) => {
              setName(value);

              if (formAction === "route" || isRouteChange) {
                setRouteNameEdited(true);
              }
            },
            onProposedRouteNameChange: (value) => {
              setName(value);
              setRouteNameEdited(true);
            },
            onDescriptionChange: setDescription,
            onExistingQueryChange: setExistingQuery,
            onSelectPreviewRoute: setSelectedPreviewRouteId,
            onCloseInspection: () => {
              setInspectKey(null);
              setSelectedPreviewRouteId(null);
            },
            onRoutePointNameChange: handleRoutePointNameChange,
            onMoveRoutePointInSequence: moveRoutePoint,
            onMoveRoutePointTo: moveRoutePointTo,
            onConvertRoutePointKind: convertRoutePointKind,
            onRouteChangeRemarksChange: setRouteChangeRemarks,
            onRemoveRoutePoint: removeRoutePoint,
            onRestoreRoutePoint: restoreRoutePoint,
            onPointPhotoFiles: addPointPhotos,
            onRemovePointPhoto: removePointPhoto,
            onTerminalPhotosChange: addTerminalPhotos,
            onRemoveTerminalPhoto: removeTerminalPhoto,
            onSubmit: () => {
              void handleSubmit();
            },
          }}
        />
      )}

      <ContributionSuccessNotice
        message={notice}
        onDismiss={() => setNotice("")}
      />
    </main>
  );
}