import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import AccountAvatar from "@/components/account/AccountAvatar";
import AdminNotificationBell from "@/components/admin/AdminNotificationBell";
import { RouteManagementMap } from "@/components/map/RouteManagementMap";
import { useAccountProfile } from "@/components/account/accountProfileStore";
import { logoutCurrentDevice } from "@/lib/authLogout";
import {
  createAdminTransportType,
  getAdminMapImagesForLocation,
  getAdminRouteChangeProposalPhotoQueue,
  updateAdminTransportType,
  updateRouteManagementRecord,
  type AdminMapImage,
  type AdminMapImageLocationType,
  type AdminRouteChangeProposalRecord,
  type AdminRouteRecord,
  type AdminTransitPointRecord,
} from "@/lib/adminApi";
import { getTransitCatalog, getTransportOptions, pointKey } from "@/lib/contributions";
import type { ExistingPoint, TransportVariantOption } from "@/lib/contributions";
import AdminSidebar from "@/components/admin/AdminSidebar";
import AdminExportButtons from "@/components/admin/AdminExportButtons";
import Contribution from "@/pages/registered-user/contribution/contribution";
import {
  Image as ImageIcon,
  Route as RouteIcon,
  Search,
  Eye,
  X,
  Pencil,
  Archive,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  Ban,
  Plus,
  GitBranch,
  MapPin,
  RotateCcw,
} from "lucide-react";

import { ROUTES_PER_PAGE, STATUSES, TABS } from "@/components/route-management/constants";
import {
  createEditorState,
  editorMapPoints,
  formatProposalDate,
  isRouteRecord,
  isTransportTypeRecord,
  isTransitPointRecord,
  pointKindLabel,
  recordMapPoints,
  recordStatus,
  routeStopsSummary,
  statusClass,
  transportIcon,
  proposalPointName,
  proposalPoints,
  proposalTypeLabel,
} from "@/components/route-management/helpers";
import { Detail } from "@/components/route-management/components/Detail";
import { PendingReviewCard } from "@/components/route-management/components/PendingReviewCard";
import { MapImageReviewCard } from "@/components/route-management/components/MapImageReviewCard";
import { RouteChangeProposalPhotoReview } from "@/components/route-management/components/RouteChangeProposalPhotoReview";
import { RouteChangeProposalCard } from "@/components/route-management/components/RouteChangeProposalCard";
import { useRouteManagementData } from "@/components/route-management/hooks/useRouteManagementData";
import { useRouteManagementActions } from "@/components/route-management/hooks/useRouteManagementActions";
import type { EditorState, ManagementRow, ManagementTab } from "@/components/route-management/types";

const recordDateFormatter = new Intl.DateTimeFormat("en-PH", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Manila",
});

function formatRecordCreatedAt(value: string | null): string {
  if (!value) return "Unavailable";

  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Unavailable"
    : recordDateFormatter.format(date);
}

function getRecordCreatedAt(record: ManagementRow["record"]): string | null {
  return "created_at" in record && typeof record.created_at === "string"
    ? record.created_at
    : null;
}

/** Mirrors route_change_proposal_is_structural() from the Phase 1 SQL migration.
 * Photo-only proposals have no route-name, location, membership, or ordering changes.
 */
function normalizeProposalComparisonText(value: unknown): string {
  return typeof value === "string"
    ? value.trim().replace(/\s+/g, " ").toLowerCase()
    : "";
}

function hasStructuralRouteChange(
  proposal: AdminRouteChangeProposalRecord,
): boolean {
  const baseRouteName = proposal.base_route_snapshot?.name;

  if (
    proposal.proposed_name !== null &&
    normalizeProposalComparisonText(proposal.proposed_name) !==
      normalizeProposalComparisonText(baseRouteName)
  ) {
    return true;
  }

  return proposal.route_change_proposal_points.some((point) => {
    if (
      point.is_new_point ||
      point.is_removed_from_route ||
      point.proposed_stop_order !== point.stop_order
    ) {
      return true;
    }

    if (
      point.proposed_name !== null &&
      normalizeProposalComparisonText(point.proposed_name) !==
        normalizeProposalComparisonText(point.original_name)
    ) {
      return true;
    }

    if (
      point.proposed_latitude !== null &&
      point.proposed_latitude !== point.original_latitude
    ) {
      return true;
    }

    if (
      point.proposed_longitude !== null &&
      point.proposed_longitude !== point.original_longitude
    ) {
      return true;
    }

    return false;
  });
}

type RouteChangeProposalGroup = NonNullable<
  AdminRouteChangeProposalRecord["proposal_group"]
>;

type ProposalDecisionStatus = "approved" | "rejected" | "conflicted";

type PendingRouteChangeReviewItem =
  | {
      kind: "group";
      group: RouteChangeProposalGroup;
      proposals: AdminRouteChangeProposalRecord[];
      primaryProposal: AdminRouteChangeProposalRecord;
    }
  | {
      kind: "individual";
      primaryProposal: AdminRouteChangeProposalRecord;
    };

type PendingRoutePhotoContributionGroup = {
  routeId: number;
  routeName: string;
  proposals: AdminRouteChangeProposalRecord[];
};

export default function RouteManagement() {
  const navigate = useNavigate();
  const { userId, account } = useAccountProfile();

  const [showContributionModal, setShowContributionModal] = useState(false);

  // ----------------------------------------------------------
  // FILTER AND PAGINATION STATE
  // ----------------------------------------------------------

  const [activeTab, setActiveTab] = useState<ManagementTab>("All");
  const [statusFilter, setStatusFilter] = useState("All current records");
  const [transportTypeFilter, setTransportTypeFilter] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);

  // ----------------------------------------------------------
  // SELECTION AND EDITOR STATE
  // ----------------------------------------------------------

  const [selectedRow, setSelectedRow] = useState<ManagementRow | null>(null);
  const [selectedProposal, setSelectedProposal] = useState<AdminRouteChangeProposalRecord | null>(null);
  const [selectedProposalGroupMembersSnapshot, setSelectedProposalGroupMembersSnapshot] =
    useState<AdminRouteChangeProposalRecord[]>([]);
  const [proposalDecisionStatus, setProposalDecisionStatus] =
    useState<ProposalDecisionStatus | null>(null);
  const [selectedRoutePhotoGroup, setSelectedRoutePhotoGroup] = useState<PendingRoutePhotoContributionGroup | null>(null);
  const [pendingPhotoOnlyProposalIds, setPendingPhotoOnlyProposalIds] = useState<Set<number> | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const [isEditorLoading, setIsEditorLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [variants, setVariants] = useState<TransportVariantOption[]>([]);
  const [availablePoints, setAvailablePoints] = useState<ExistingPoint[]>([]);
  const [pointToAdd, setPointToAdd] = useState("");

  // ----------------------------------------------------------
  // LOGOUT STATE
  // ----------------------------------------------------------

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  // ----------------------------------------------------------
  // ROUTE MANAGEMENT DATA
  // ----------------------------------------------------------

  const {
    data,
    dataOwnerId,
    role,
    roleError,
    isLoading,
    errorMessage,
    setErrorMessage,
    refreshData,
    reviewImages,
    reviewImagesLoading,
    reviewImagesError,
    setReviewImagesError,
    setImageRefreshVersion,
    archiveRecoveryStatuses,
    standaloneLocationArchiveRecoveryStatuses,
  } = useRouteManagementData({
    userId,
    selectedRow,
    selectedProposal,
  });

  // ----------------------------------------------------------
  // ACCOUNT DISPLAY AND ARCHIVE RECOVERY LOOKUPS
  // ----------------------------------------------------------

  const isAdmin = role === "admin";

  const archiveRecoveryByRouteId = useMemo(
    () => new Map(archiveRecoveryStatuses.map((status) => [status.routeId, status])),
    [archiveRecoveryStatuses],
  );

  const standaloneLocationArchiveRecoveryByKey = useMemo(
    () =>
      new Map(
        standaloneLocationArchiveRecoveryStatuses.map((status) => [
          `${status.entityType}-${status.entityId}`,
          status,
        ]),
      ),
    [standaloneLocationArchiveRecoveryStatuses],
  );

  const accountName =
    account?.displayName?.trim() ||
    account?.username?.trim() ||
    (account?.email ? account.email.split("@")[0] : null) ||
    (isAdmin ? "Administrator" : "Moderator");

  // ==========================================================
  // BUILD MANAGEMENT ROWS
  // ==========================================================

  const rows = useMemo<ManagementRow[]>(() => {
    if (!userId || dataOwnerId !== userId) {
      return [];
    }

    const typeNames = new Map(
      data.transportTypes.map((type) => [type.id, type.name]),
    );

    const linkedRoutesByLocation = new Map<
      string,
      { id: number; name: string }[]
    >();

    const addLinkedRoute = (
      key: string,
      route: { id: number; name: string },
    ) => {
      const existing = linkedRoutesByLocation.get(key) ?? [];

      if (!existing.some((item) => item.id === route.id)) {
        existing.push(route);
      }

      linkedRoutesByLocation.set(key, existing);
    };

    for (const route of data.routes) {
      for (const routeStop of route.route_stops) {
        if (routeStop.stop_id !== null) {
          addLinkedRoute(`stop-${routeStop.stop_id}`, {
            id: route.id,
            name: route.name,
          });
        }

        if (routeStop.terminal_id !== null) {
          addLinkedRoute(`terminal-${routeStop.terminal_id}`, {
            id: route.id,
            name: route.name,
          });
        }
      }
    }

    const routeRows: ManagementRow[] = data.routes.map((record) => ({
      key: `route-${record.id}`,
      createdAt: record.created_at ?? "",
      entityType: "route",
      id: record.id,
      name: record.name,
      transportTypeId: record.transport_type_id,
      transportTypeName:
        record.transport_types?.name ??
        typeNames.get(record.transport_type_id) ??
        "Unavailable",
      status: recordStatus(record),
      moderationStatus: record.moderation_status,
      isActive: record.is_active === true,
      isBanned: record.is_banned === true,
      isDeleted: record.is_deleted === true,
      archiveRecovery: archiveRecoveryByRouteId.get(record.id) ?? null,
      standaloneArchiveRecovery: null,
      linkedRoutes: [],
      record,
    }));

    const stopRows: ManagementRow[] = data.stops.map((record) => ({
      key: `stop-${record.id}`,
      createdAt: record.created_at ?? "",
      entityType: "stop",
      id: record.id,
      name: record.name,
      transportTypeId: record.transport_type_id,
      transportTypeName:
        record.transport_types?.name ??
        (record.transport_type_id === null
          ? "Unassigned"
          : typeNames.get(record.transport_type_id) ?? "Unavailable"),
      status: recordStatus(record),
      moderationStatus: record.moderation_status,
      isActive: record.is_active === true,
      isBanned: record.is_banned === true,
      isDeleted: record.is_deleted === true,
      archiveRecovery: null,
      standaloneArchiveRecovery:
        standaloneLocationArchiveRecoveryByKey.get(`stop-${record.id}`) ?? null,
      linkedRoutes: linkedRoutesByLocation.get(`stop-${record.id}`) ?? [],
      record,
    }));

    const terminalRows: ManagementRow[] = data.terminals.map((record) => ({
      key: `terminal-${record.id}`,
      createdAt: record.created_at ?? "",
      entityType: "terminal",
      id: record.id,
      name: record.name,
      transportTypeId: record.transport_type_id,
      transportTypeName:
        record.transport_types?.name ??
        (record.transport_type_id === null
          ? "Unassigned"
          : typeNames.get(record.transport_type_id) ?? "Unavailable"),
      status: recordStatus(record),
      moderationStatus: record.moderation_status,
      isActive: record.is_active === true,
      isBanned: record.is_banned === true,
      isDeleted: record.is_deleted === true,
      archiveRecovery: null,
      standaloneArchiveRecovery:
        standaloneLocationArchiveRecoveryByKey.get(`terminal-${record.id}`) ?? null,
      linkedRoutes: linkedRoutesByLocation.get(`terminal-${record.id}`) ?? [],
      record,
    }));

    const typeRows: ManagementRow[] = data.transportTypes.map((record) => ({
      key: `transport_type-${record.id}`,
      createdAt: record.created_at ?? "",
      entityType: "transport_type",
      id: record.id,
      name: record.name,
      transportTypeId: record.id,
      transportTypeName: record.name,
      status: "Managed",
      moderationStatus: null,
      isActive: true,
      isBanned: false,
      isDeleted: false,
      archiveRecovery: null,
      standaloneArchiveRecovery: null,
      linkedRoutes: [],
      record,
    }));

    const combinedRows = [...routeRows, ...stopRows, ...terminalRows, ...typeRows];

    return combinedRows.sort((left, right) => {
      const leftTimestamp = left.createdAt ? Date.parse(left.createdAt) : 0;
      const rightTimestamp = right.createdAt ? Date.parse(right.createdAt) : 0;
      const safeLeftTimestamp = Number.isFinite(leftTimestamp) ? leftTimestamp : 0;
      const safeRightTimestamp = Number.isFinite(rightTimestamp) ? rightTimestamp : 0;
      const timestampDifference = safeRightTimestamp - safeLeftTimestamp;

      if (timestampDifference !== 0) return timestampDifference;
      return right.id - left.id;
    });
  }, [
    data,
    dataOwnerId,
    userId,
    archiveRecoveryByRouteId,
    standaloneLocationArchiveRecoveryByKey,
  ]);

  // ==========================================================
  // MAP DERIVED STATE
  // ==========================================================

  const editorPoints = editor
    ? editorMapPoints(editor, data, availablePoints)
    : [];

  const editorMapPosition =
    editor &&
    (editor.entityType === "stop" || editor.entityType === "terminal")
      ? ([Number(editor.latitude), Number(editor.longitude)] as [number, number])
      : null;

  // ==========================================================
  // FILTER RECORDS
  // ==========================================================

  const scopedRows = useMemo(() => {
    const tabRows =
      activeTab === "All"
        ? rows
        : activeTab === "Transport Types"
          ? rows.filter((row) => row.entityType === "transport_type")
          : rows.filter(
              (row) =>
                row.entityType.toLowerCase() ===
                activeTab.slice(0, -1).toLowerCase(),
            );

    const query = searchTerm.trim().toLowerCase();

    return tabRows.filter((row) => {
      const matchesStatus =
        statusFilter === "All current records"
          ? row.status !== "Archived" && row.status !== "Banned"
          : row.status === statusFilter;

      const matchesVehicle =
        !transportTypeFilter ||
        String(row.transportTypeId ?? "") === transportTypeFilter;

      const relatedNames = isRouteRecord(row.record)
        ? routeStopsSummary(row.record)
        : "";

      const matchesSearch = `${row.name} ${row.transportTypeName} ${relatedNames}`
        .toLowerCase()
        .includes(query);

      return matchesStatus && matchesVehicle && matchesSearch;
    });
  }, [rows, activeTab, statusFilter, transportTypeFilter, searchTerm]);

  // ==========================================================
  // PAGINATION
  // ==========================================================

  const totalPages = Math.max(
    1,
    Math.ceil(scopedRows.length / ROUTES_PER_PAGE),
  );

  useEffect(() => {
    setCurrentPage((page) => Math.min(Math.max(page, 1), totalPages));
  }, [totalPages]);

  const paginatedRows = scopedRows.slice(
    (currentPage - 1) * ROUTES_PER_PAGE,
    currentPage * ROUTES_PER_PAGE,
  );

  const startItem = scopedRows.length
    ? (currentPage - 1) * ROUTES_PER_PAGE + 1
    : 0;

  const endItem = Math.min(currentPage * ROUTES_PER_PAGE, scopedRows.length);

  // ==========================================================
  // ACTIVE ROUTE COUNT
  // ==========================================================

  const activeRouteCount = data.routes.filter(
    (route) =>
      route.is_approved &&
      route.moderation_status === "approved" &&
      route.is_active &&
      !route.is_banned &&
      !route.is_deleted,
  ).length;

  // ==========================================================
  // UNIFIED PENDING REVIEW ITEMS
  // ==========================================================

  // New route contributions are reviewed as one record together with
  // their ordered stop/terminal locations.
  const pendingNewRouteRows = useMemo(
    () =>
      rows
        .filter(
          (row) =>
            row.entityType === "route" &&
            row.moderationStatus === "pending" &&
            !row.isDeleted &&
            !row.isBanned &&
            isRouteRecord(row.record),
        )
        .sort((left, right) => {
          const leftCreatedAt = getRecordCreatedAt(left.record);
          const rightCreatedAt = getRecordCreatedAt(right.record);
          const leftTimestamp = leftCreatedAt ? Date.parse(leftCreatedAt) : 0;
          const rightTimestamp = rightCreatedAt ? Date.parse(rightCreatedAt) : 0;
          const safeLeftTimestamp = Number.isFinite(leftTimestamp) ? leftTimestamp : 0;
          const safeRightTimestamp = Number.isFinite(rightTimestamp) ? rightTimestamp : 0;
          const timestampDifference = safeRightTimestamp - safeLeftTimestamp;

          if (timestampDifference !== 0) return timestampDifference;
          return right.id - left.id;
        }),
    [rows],
  );

  // Collect locations already owned by a pending route submission so
  // they are not displayed again as standalone contributions.
  const pendingRouteLocationKeys = useMemo(() => {
    const keys = new Set<string>();

    for (const row of pendingNewRouteRows) {
      if (!isRouteRecord(row.record)) continue;

      for (const routeStop of row.record.route_stops) {
        if (routeStop.stop_id !== null) {
          keys.add(`stop-${routeStop.stop_id}`);
        }
        if (routeStop.terminal_id !== null) {
          keys.add(`terminal-${routeStop.terminal_id}`);
        }
      }
    }

    return keys;
  }, [pendingNewRouteRows]);

  // Pending stops and terminals not included in a pending new route remain
  // available as independent records. Only standalone terminals retain a
  // dedicated pending-review section; stop additions are reviewed through
  // their route submission or existing-route proposal where applicable.
  const pendingLocationRows = useMemo(
    () =>
      rows.filter(
        (row) =>
          (row.entityType === "stop" || row.entityType === "terminal") &&
          row.moderationStatus === "pending" &&
          !row.isDeleted &&
          !row.isBanned &&
          !pendingRouteLocationKeys.has(row.key),
      ),
    [rows, pendingRouteLocationKeys],
  );

  const pendingStandaloneTerminalRows = useMemo(
    () => pendingLocationRows.filter((row) => row.entityType === "terminal"),
    [pendingLocationRows],
  );


  // Exclusive locations are moderated only through their parent route card.
  // A location shared by multiple routes remains independently reviewable so
  // the reviewer can resolve it before approving any route that depends on it.
  const pendingRouteExclusiveLocationKeys = useMemo(() => {
    const keys = new Set<string>();

    for (const routeRow of pendingNewRouteRows) {
      if (!isRouteRecord(routeRow.record)) continue;

      for (const routeStop of routeRow.record.route_stops) {
        const key =
          routeStop.stop_id !== null
            ? `stop-${routeStop.stop_id}`
            : routeStop.terminal_id !== null
              ? `terminal-${routeStop.terminal_id}`
              : null;
        if (!key) continue;

        const locationRow = rows.find((candidate) => candidate.key === key);
        if (
          locationRow &&
          locationRow.linkedRoutes.length === 1 &&
          locationRow.linkedRoutes[0]?.id === routeRow.id
        ) {
          keys.add(key);
        }
      }
    }

    return keys;
  }, [pendingNewRouteRows, rows]);

  const selectedLocationBelongsToPendingNewRoute = Boolean(
    selectedRow && pendingRouteExclusiveLocationKeys.has(selectedRow.key),
  );

  // Existing-route modifications remain separate from new-route submissions.
  const pendingRouteChangeProposals = useMemo(
    () =>
      data.routeChangeProposals
        .filter((proposal) => proposal.status === "pending")
        .sort((left, right) => {
          const timestampDifference =
            Date.parse(right.created_at) - Date.parse(left.created_at);

          if (timestampDifference !== 0) return timestampDifference;
          return right.id - left.id;
        }),
    [data.routeChangeProposals],
  );

  // A structural group is one review decision, even though every contributor's
  // original proposal remains available for individual inspection.
  const pendingRouteChangeReviewItems = useMemo<PendingRouteChangeReviewItem[]>(
    () => {
      const items: PendingRouteChangeReviewItem[] = [];
      const handledGroupIds = new Set<number>();
      const proposalsById = new Map(
        pendingRouteChangeProposals.map((proposal) => [proposal.id, proposal]),
      );

      for (const proposal of pendingRouteChangeProposals) {
        const group = proposal.proposal_group;

        if (!group || group.member_count < 2) {
          items.push({ kind: "individual", primaryProposal: proposal });
          continue;
        }

        if (handledGroupIds.has(group.id)) continue;
        handledGroupIds.add(group.id);

        const groupProposals = group.members
          .map((member) => proposalsById.get(member.proposal_id))
          .filter(
            (memberProposal): memberProposal is AdminRouteChangeProposalRecord =>
              memberProposal !== undefined,
          )
          .sort((left, right) => {
            const timestampDifference =
              Date.parse(left.created_at) - Date.parse(right.created_at);
            return timestampDifference || left.id - right.id;
          });

        const latestProposal =
          groupProposals.find(
            (memberProposal) => memberProposal.id === group.latest_proposal_id,
          ) ??
          groupProposals[groupProposals.length - 1] ??
          proposal;

        items.push({
          kind: "group",
          group,
          proposals: groupProposals,
          primaryProposal: latestProposal,
        });
      }

      return items.sort((left, right) => {
        const timestampDifference =
          Date.parse(right.primaryProposal.created_at) -
          Date.parse(left.primaryProposal.created_at);
        return timestampDifference || right.primaryProposal.id - left.primaryProposal.id;
      });
    },
    [pendingRouteChangeProposals],
  );

  // Keep structural proposals in the grouped route-decision category.
  // Submissions with no structural delta are photo-only contributions and
  // retain independent per-proposal / per-photo moderation.
  const structuralRouteChangeReviewItems = useMemo(
    () =>
      pendingRouteChangeReviewItems.filter((item) =>
        hasStructuralRouteChange(item.primaryProposal),
      ),
    [pendingRouteChangeReviewItems],
  );

  const allPendingRoutePhotoOnlyProposals = useMemo(
    () =>
      pendingRouteChangeProposals.filter(
        (proposal) => !hasStructuralRouteChange(proposal),
      ),
    [pendingRouteChangeProposals],
  );

  // A photo-only submission remains in this section only while it has at least
  // one photograph whose own moderation status is still pending. Its proposal
  // and group rows are intentionally not approved/rejected as route changes.
  useEffect(() => {
    let isCurrent = true;

    if (!userId || allPendingRoutePhotoOnlyProposals.length === 0) {
      setPendingPhotoOnlyProposalIds(new Set());
      return () => {
        isCurrent = false;
      };
    }

    if (!isAdmin) {
      // Moderators who cannot moderate map images should still see the pending
      // photo contribution entries instead of having them silently hidden.
      setPendingPhotoOnlyProposalIds(null);
      return () => {
        isCurrent = false;
      };
    }

    const photoOnlyProposalIds = new Set(
      allPendingRoutePhotoOnlyProposals.map((proposal) => proposal.id),
    );

    void getAdminRouteChangeProposalPhotoQueue(userId)
      .then((queue) => {
        if (!isCurrent) return;

        setPendingPhotoOnlyProposalIds(
          new Set(
            queue
              .filter((item) => photoOnlyProposalIds.has(item.proposal.id))
              .map((item) => item.proposal.id),
          ),
        );
      })
      .catch(() => {
        // Keep the submissions visible on a queue-read failure rather than
        // silently hiding photographs that may still need moderation.
        if (isCurrent) setPendingPhotoOnlyProposalIds(null);
      });

    return () => {
      isCurrent = false;
    };
  }, [userId, isAdmin, allPendingRoutePhotoOnlyProposals]);

  const pendingRoutePhotoOnlyProposals = useMemo(
    () =>
      pendingPhotoOnlyProposalIds === null
        ? allPendingRoutePhotoOnlyProposals
        : allPendingRoutePhotoOnlyProposals.filter((proposal) =>
            pendingPhotoOnlyProposalIds.has(proposal.id),
          ),
    [allPendingRoutePhotoOnlyProposals, pendingPhotoOnlyProposalIds],
  );

  // Photo-only submissions are grouped into one review card per existing route.
  // Their proposal records and image decisions remain independent inside the dialog.
  const pendingRoutePhotoOnlyGroups = useMemo<PendingRoutePhotoContributionGroup[]>(
    () => {
      const proposalsByRoute = new Map<number, AdminRouteChangeProposalRecord[]>();

      for (const proposal of pendingRoutePhotoOnlyProposals) {
        const proposals = proposalsByRoute.get(proposal.route_id) ?? [];
        proposals.push(proposal);
        proposalsByRoute.set(proposal.route_id, proposals);
      }

      return [...proposalsByRoute.entries()]
        .map(([routeId, proposals]) => ({
          routeId,
          routeName:
            data.routes.find((route) => route.id === routeId)?.name ??
            `Route #${routeId}`,
          proposals: [...proposals].sort((left, right) => {
            const timestampDifference =
              Date.parse(right.created_at) - Date.parse(left.created_at);
            return timestampDifference || right.id - left.id;
          }),
        }))
        .sort((left, right) => {
          const leftLatest = left.proposals[0]?.created_at ?? "";
          const rightLatest = right.proposals[0]?.created_at ?? "";
          return Date.parse(rightLatest) - Date.parse(leftLatest) || right.routeId - left.routeId;
        });
    },
    [pendingRoutePhotoOnlyProposals, data.routes],
  );

  const selectedProposalGroup =
    selectedProposal?.proposal_group && selectedProposal.proposal_group.member_count > 1
      ? selectedProposal.proposal_group
      : null;

  const selectedProposalGroupMembers = useMemo(() => {
    if (!selectedProposalGroup) return [];

    // Keep full member records available after refreshData() removes decided
    // proposals from the page's pending-only query.
    const proposalsById = new Map<number, AdminRouteChangeProposalRecord>(
      data.routeChangeProposals.map((proposal) => [proposal.id, proposal] as const),
    );
    for (const proposal of selectedProposalGroupMembersSnapshot) {
      proposalsById.set(proposal.id, proposal);
    }

    return selectedProposalGroup.members
      .map((member) => proposalsById.get(member.proposal_id))
      .filter(
        (memberProposal): memberProposal is AdminRouteChangeProposalRecord =>
          memberProposal !== undefined,
      )
      .sort((left, right) => {
        const timestampDifference =
          Date.parse(left.created_at) - Date.parse(right.created_at);
        return timestampDifference || left.id - right.id;
      });
  }, [
    data.routeChangeProposals,
    selectedProposalGroup,
    selectedProposalGroupMembersSnapshot,
  ]);

  // Build a read-only map from the proposal's final ordered sequence. Prefer
  // proposed coordinates when a contributor moved a shared point, then use
  // the linked stop/terminal coordinates (including newly proposed locations).
  // Removed points are deliberately excluded from the preview path.
  const selectedProposalMapPoints = useMemo<ReturnType<typeof editorMapPoints>>(
    () => {
      if (!selectedProposal) return [];

      return proposalPoints(selectedProposal).flatMap((point, index) => {
        if (point.is_removed_from_route || point.proposed_stop_order <= 0) {
          return [];
        }

        const isTerminal = point.terminal_id !== null;
        const latitude =
          point.proposed_latitude ??
          point.stops?.latitude ??
          point.terminals?.latitude ??
          point.original_latitude;
        const longitude =
          point.proposed_longitude ??
          point.stops?.longitude ??
          point.terminals?.longitude ??
          point.original_longitude;

        // Do not send incomplete coordinates to the map. The ordered route
        // detail card below still lists every proposal point for inspection.
        if (latitude === null || longitude === null) {
          return [];
        }

        return [
          {
            key: `proposal-${selectedProposal.id}-${point.proposed_stop_order}-${index}`,
            name: proposalPointName(point),
            kind: isTerminal ? ("terminal" as const) : ("stop" as const),
            ...(point.stops?.stop_type
              ? { stopType: point.stops.stop_type }
              : {}),
            latitude,
            longitude,
          },
        ];
      });
    },
    [selectedProposal],
  );

  const selectedProposalRoute = selectedProposal
    ? data.routes.find((route) => route.id === selectedProposal.route_id)
    : undefined;
  const selectedProposalRouteColor =
    data.transportTypes.find(
      (type) => type.id === selectedProposalRoute?.transport_type_id,
    )?.color ?? "#2563eb";

  const clearSelectedProposalReview = () => {
    setSelectedProposal(null);
    setSelectedProposalGroupMembersSnapshot([]);
    setProposalDecisionStatus(null);
  };

  const pendingReviewCount =
    pendingNewRouteRows.length +
    pendingStandaloneTerminalRows.length +
    structuralRouteChangeReviewItems.length +
    pendingRoutePhotoOnlyProposals.length;

  // ==========================================================
  // CENTRALIZED LOGOUT
  // ==========================================================

  const handleLogout = async () => {
    if (isLoggingOut) {
      return;
    }

    setIsLoggingOut(true);
    setLogoutError(null);

    try {
      await logoutCurrentDevice();
      navigate("/login", { replace: true });
    } catch (error: unknown) {
      setLogoutError(
        error instanceof Error
          ? error.message
          : "Unable to sign out. Please try again.",
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  // ==========================================================
  // OPEN EDITOR
  // ==========================================================

  const openEditor = async (row?: ManagementRow) => {
    if (!row && !isAdmin) {
      return;
    }

    setEditorError(null);
    setPointToAdd("");
    setVariants([]);
    setAvailablePoints([]);

    if (!row) {
      setEditor({
        entityType: "transport_type",
        id: null,
        name: "",
        color: "#123456",
        transportTypeId: null,
        variantId: null,
        isActive: true,
        latitude: "",
        longitude: "",
        description: "",
        stopType: "road_stop",
        stops: [],
      });

      return;
    }

    setEditor(createEditorState(row));

    if (row.entityType !== "route") {
      return;
    }

    setIsEditorLoading(true);

    try {
      const [options, catalog] = await Promise.all([
        getTransportOptions(),
        getTransitCatalog(),
      ]);

      setVariants(options.variants);
      setAvailablePoints(catalog.points);
    } catch (error: unknown) {
      setEditorError(
        error instanceof Error
          ? error.message
          : "Unable to load route editing options.",
      );
    } finally {
      setIsEditorLoading(false);
    }
  };

  // ==========================================================
  // CLOSE EDITOR
  // ==========================================================

  const closeEditor = () => {
    if (isSaving) {
      return;
    }

    setEditor(null);
    setEditorError(null);
  };

  // ==========================================================
  // SAVE EDITOR
  // ==========================================================

  const saveEditor = async () => {
    if (!userId || !editor || !isAdmin) {
      return;
    }

    const name = editor.name.trim();

    if (!name || name.length > (editor.entityType === "route" ? 180 : 120)) {
      setEditorError("Enter a valid name within the allowed length.");
      return;
    }

    if (editor.entityType === "transport_type") {
      if (!/^#[0-9A-Fa-f]{3,8}$/.test(editor.color)) {
        setEditorError("Enter a valid hexadecimal color.");
        return;
      }
    } else if (editor.entityType === "route") {
      if (editor.transportTypeId === null || editor.variantId === null) {
        setEditorError("Choose a transport type and variant.");
        return;
      }

      if (
        editor.stops.some((stop) => stop.unresolved) ||
        editor.stops.length < 2 ||
        editor.stops.length > 100
      ) {
        setEditorError("A route needs between 2 and 100 valid ordered stops.");
        return;
      }
    } else {
      const latitude = Number(editor.latitude);
      const longitude = Number(editor.longitude);

      if (
        !Number.isFinite(latitude) ||
        latitude < -90 ||
        latitude > 90 ||
        !Number.isFinite(longitude) ||
        longitude < -180 ||
        longitude > 180
      ) {
        setEditorError("Enter valid latitude and longitude coordinates.");
        return;
      }

      if (editor.description.length > 500) {
        setEditorError("Descriptions must be 500 characters or fewer.");
        return;
      }
    }

    setIsSaving(true);
    setEditorError(null);

    try {
      if (editor.entityType === "transport_type") {
        if (editor.id === null) {
          await createAdminTransportType(userId, name, editor.color);
        } else {
          await updateAdminTransportType(userId, editor.id, name, editor.color);
        }
      } else if (editor.entityType === "route" && editor.id !== null) {
        await updateRouteManagementRecord(userId, "route", editor.id, {
          name,
          transport_type_id: editor.transportTypeId,
          variant_id: editor.variantId,
          is_active: editor.isActive,
          stops: editor.stops.map(({ kind, id }) => ({ kind, id })),
        });
      } else if (editor.id !== null) {
        const payload: Record<string, unknown> = {
          name,
          latitude: Number(editor.latitude),
          longitude: Number(editor.longitude),
          transport_type_id: editor.transportTypeId,
          is_active: editor.isActive,
        };

        if (editor.entityType === "stop") {
          payload.description = editor.description.trim();
          payload.stop_type = editor.stopType;
        }

        await updateRouteManagementRecord(
          userId,
          editor.entityType,
          editor.id,
          payload,
        );
      }

      setEditor(null);
      refreshData();
    } catch (error: unknown) {
      setEditorError(
        error instanceof Error ? error.message : "Unable to save changes.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  // ==========================================================
  // ADD ROUTE POINT
  // ==========================================================

  const addRoutePoint = () => {
    const point = availablePoints.find(
      (candidate) => pointKey(candidate.kind, candidate.id) === pointToAdd,
    );

    if (!point || !editor) {
      return;
    }

    setEditor({
      ...editor,
      stops: [
        ...editor.stops,
        {
          kind: point.kind,
          id: point.id,
          name: point.name,
          kindLabel: pointKindLabel(point),
          unresolved: false,
        },
      ],
    });

    setPointToAdd("");
  };

  // ==========================================================
  // ROUTE MANAGEMENT ACTIONS
  // ==========================================================

  const {
    handleMapImageModeration,
    handleModeration,
    handleRouteChangeProposalModeration,
    handleMapInformationAction,
    handleArchive,
    handleReinstateRoute,
    handleReinstateStandaloneLocation,
  } = useRouteManagementActions({
    userId,
    role,
    isAdmin,
    data,
    isMutating,
    setIsMutating,
    setErrorMessage,
    setReviewImagesError,
    setSelectedRow,
    setSelectedProposal,
    setProposalDecisionStatus,
    setImageRefreshVersion,
    refreshData,
  });

  // ==========================================================
  // TAB CHANGE
  // ==========================================================

  const changeTab = (tab: ManagementTab) => {
    setActiveTab(tab);
    setCurrentPage(1);
  };

  // ==========================================================
  // RENDER
  // ==========================================================

  return (
    <div className="min-h-screen bg-[#F4F8FC] text-slate-800">
      {/* SIDEBAR */}

      <AdminSidebar
        activeLabel="Route Management"
        onLogout={() => void handleLogout()}
        isLoggingOut={isLoggingOut}
        logoutError={logoutError}
      />

      {/* MAIN CONTENT */}

      <main className="min-h-screen ml-[64px] sm:ml-[72px] lg:ml-[250px]">
        {/* HEADER */}
        <header className="sticky top-0 z-20 flex min-h-[86px] items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur sm:px-8 lg:px-10">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-[#102E4D] sm:text-2xl">
              Route Management
            </h2>
            <p className="mt-1 text-xs text-slate-500 sm:text-sm">
              Moderate contributions and manage transit records
            </p>
          </div>

          <div className="flex items-center gap-3 sm:gap-5">
            {isAdmin && <AdminNotificationBell adminUserId={userId ?? ""} />}
            <div className="hidden h-9 w-px bg-slate-200 sm:block" />

            <div className="flex items-center gap-2.5">
              <AccountAvatar
                account={account}
                className="h-10 w-10 bg-[#DCE9F7] font-bold text-[#102E4D]"
                iconSize={20}
              />

              <div className="hidden text-left sm:block">
                <p className="text-sm font-semibold text-slate-800">
                  {accountName}
                </p>
                <p className="max-w-[180px] truncate text-xs text-slate-500">
                  {account?.email || "Route Management"}
                </p>
              </div>
            </div>
          </div>
        </header>

        {/* PAGE BODY */}
        <div className="mx-auto max-w-[1500px] p-5 sm:p-8 lg:p-10">
          {/* PAGE TITLE AND SUMMARY */}
          <section className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex w-fit items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <RouteIcon size={20} />
              </div>
              <div>
                <p className="text-xs text-slate-500">Active Transit Routes</p>
                <p className="text-xl font-bold text-[#102E4D]">
                  {activeRouteCount}
                </p>
              </div>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowContributionModal(true)}
                className="inline-flex min-h-[64px] items-center gap-3 rounded-xl bg-[#102E4D] px-5 py-3 text-white shadow-sm transition-colors hover:bg-[#19476D]"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10">
                  <MapPin size={19} />
                </span>
                <span className="text-left">
                  <span className="block text-sm font-semibold">Add Map Details</span>
                  <span className="mt-0.5 block text-xs text-white/75">
                    Add a terminal, create a route, or propose route changes.
                  </span>
                </span>
                <Plus size={18} className="shrink-0" />
              </button>
            )}
          </section>

          {/* ERRORS */}
          {(roleError || errorMessage) && (
            <div
              role="alert"
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <span>{roleError ?? errorMessage}</span>
              {errorMessage && (
                <button
                  type="button"
                  onClick={refreshData}
                  className="font-semibold underline"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* =================================================
              UNIFIED PENDING CONTRIBUTION REVIEW
          ================================================== */}
          <section className="mb-8 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_3px_14px_rgba(15,23,42,0.035)] sm:p-6">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-900">
                    Pending Contributions for Review
                  </h3>
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
                    {pendingReviewCount} pending
                  </span>
                </div>

                <p className="mt-1 max-w-3xl text-sm text-slate-500">
                  Review new routes, standalone terminal additions, and proposed changes to existing routes. Matching route-change submissions are grouped into one decision; open a group to inspect each contributor's original submission and photographs.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <Eye size={15} />
                  Route details and location photos are shown together; photo decisions remain separate
                </div>
                <AdminExportButtons
                  adminUserId={userId ?? undefined}
                  module="routes"
                  onError={(message) => setErrorMessage(message)}
                />
              </div>
            </div>

            <div className="mt-5 space-y-5">
              {isLoading && pendingReviewCount === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-5 py-10 text-center">
                  <p className="text-sm font-semibold text-slate-700">
                    Loading pending contributions...
                  </p>
                </div>
              ) : pendingReviewCount > 0 ? (
                <>
                  {/* MODIFY AN EXISTING ROUTE */}
                  <section className="rounded-xl border border-violet-100 bg-violet-50/40 p-4 sm:p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-violet-100 text-violet-800">
                          <GitBranch size={17} />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">
                            Modify an Existing Route
                          </h4>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Insertions, extensions, replacements, reordering, and removal requests
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-semibold text-violet-800">
                        {structuralRouteChangeReviewItems.length} pending
                      </span>
                    </div>

                    {structuralRouteChangeReviewItems.length > 0 ? (
                      <div className="space-y-3">
                        {structuralRouteChangeReviewItems.map((item) => {
                          const proposal = item.primaryProposal;
                          const route = data.routes.find(
                            (record) => record.id === proposal.route_id,
                          );
                          const activeCount =
                            proposal.route_change_proposal_points.filter(
                              (point) => !point.is_removed_from_route,
                            ).length;
                          const removalCount =
                            proposal.route_change_proposal_points.filter(
                              (point) => point.is_removed_from_route,
                            ).length;
                          const grouped = item.kind === "group";
                          const contributorNames = grouped
                            ? item.group.members
                                .map((member) => member.contributor_display_name)
                                .filter(Boolean)
                                .join(", ")
                            : "";
                          const proposalIds = grouped
                            ? item.group.members
                                .map((member) => `#${member.proposal_id}`)
                                .join(", ")
                            : "";

                          return (
                            <PendingReviewCard
                              key={grouped ? `proposal-group-${item.group.id}` : `proposal-${proposal.id}`}
                              category={grouped ? "Grouped route modification" : "Route modification proposal"}
                              title={
                                proposal.proposed_name?.trim() ||
                                route?.name ||
                                `Route #${proposal.route_id}`
                              }
                              description={`${proposalTypeLabel(proposal)} · ${activeCount} proposed active ${activeCount === 1 ? "point" : "points"}${removalCount ? ` · ${removalCount} removal${removalCount === 1 ? "" : "s"}` : ""}${grouped ? ` · ${item.group.member_count} contributor submissions` : ""}`}
                              metadata={grouped
                                ? `Group #${item.group.id} · Proposals ${proposalIds} · Contributors ${contributorNames} · Latest #${item.group.latest_proposal_id}`
                                : `Proposal #${proposal.id} · Existing route #${proposal.route_id} · Submitted by ${proposal.contributor_display_name} · ${formatProposalDate(proposal.created_at)}`
                              }
                              onView={() => {
                                setSelectedRow(null);
                                setSelectedProposalGroupMembersSnapshot(
                                  item.kind === "group" ? item.proposals : [],
                                );
                                setProposalDecisionStatus(null);
                                setSelectedProposal(proposal);
                              }}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <p className="rounded-lg border border-dashed border-violet-200 bg-white/80 px-4 py-4 text-center text-xs text-slate-500">
                        No pending route modification proposals. New proposals to modify existing routes will appear here.
                      </p>
                    )}
                  </section>

                  {/* PHOTO-ONLY ROUTE CONTRIBUTIONS */}
                  <section className="rounded-xl border border-amber-100 bg-amber-50/40 p-4 sm:p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-100 text-amber-800">
                          <ImageIcon size={17} />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">
                            Route Photo Contributions
                          </h4>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Submissions without structural route changes. Review each attached photograph directly; no route-change proposal decision is required.
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                        {pendingRoutePhotoOnlyProposals.length} pending
                      </span>
                    </div>

                    {pendingRoutePhotoOnlyGroups.length > 0 ? (
                      <div className="space-y-3">
                        {pendingRoutePhotoOnlyGroups.map((group) => {
                          const proposalIds = group.proposals
                            .map((proposal) => `#${proposal.id}`)
                            .join(", ");
                          const contributorNames = [
                            ...new Set(
                              group.proposals
                                .map((proposal) => proposal.contributor_display_name?.trim())
                                .filter((name): name is string => Boolean(name)),
                            ),
                          ].join(", ");

                          return (
                            <PendingReviewCard
                              key={`photo-route-${group.routeId}`}
                              category="Route photo contributions"
                              title={group.routeName}
                              description={`${group.proposals.length} pending ${group.proposals.length === 1 ? "proposal" : "proposals"} · photo-only contributions`}
                              metadata={`Existing route #${group.routeId} · Proposals ${proposalIds}${contributorNames ? ` · Contributors ${contributorNames}` : ""}`}
                              onView={() => {
                                setSelectedRow(null);
                                clearSelectedProposalReview();
                                setSelectedRoutePhotoGroup(group);
                              }}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <p className="rounded-lg border border-dashed border-amber-200 bg-white/80 px-4 py-4 text-center text-xs text-slate-500">
                        No pending photo-only route contributions.
                      </p>
                    )}
                  </section>

                  {/* NEW ROUTE SUBMISSIONS */}
                  <section className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 sm:p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-100 text-blue-800">
                          <RouteIcon size={17} />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">
                            New Route Submissions
                          </h4>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Review the route, its ordered locations, and photographs attached to each location.
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-800">
                        {pendingNewRouteRows.length} pending
                      </span>
                    </div>

                    {pendingNewRouteRows.length > 0 ? (
                      <div className="space-y-4">
                        {pendingNewRouteRows.map((row) => {
                          if (!isRouteRecord(row.record)) return null;

                          const route = row.record;
                          const routeStops = [...route.route_stops].sort(
                            (left, right) => left.stop_order - right.stop_order,
                          );
                          const stopCount = routeStops.filter(
                            (point) => point.stop_id !== null,
                          ).length;
                          const terminalCount = routeStops.filter(
                            (point) => point.terminal_id !== null,
                          ).length;

                          return (
                            <article
                              key={row.key}
                              className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4"
                            >
                              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                                <div className="flex min-w-0 items-start gap-3">
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EAF1F8] text-[#102E4D]">
                                    <RouteIcon size={19} />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="rounded-full bg-blue-100 px-2.5 py-1 text-[11px] font-semibold text-blue-800">
                                        New route submission
                                      </span>
                                      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
                                        Pending review
                                      </span>
                                    </div>
                                    <h5 className="mt-2 break-words text-base font-bold text-slate-900">
                                      {row.name}
                                    </h5>
                                    <p className="mt-1 text-sm text-slate-600">
                                      {row.transportTypeName} · {stopCount} {stopCount === 1 ? "stop" : "stops"} · {terminalCount} {terminalCount === 1 ? "terminal" : "terminals"}
                                    </p>
                                    <p className="mt-1 text-xs text-slate-400">
                                      Route #{row.id} · {routeStops.length} ordered {routeStops.length === 1 ? "location" : "locations"} · Submitted {formatRecordCreatedAt(getRecordCreatedAt(route))}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      clearSelectedProposalReview();
                                      setSelectedRow(row);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#EAF1F8] px-3 py-2 text-xs font-semibold text-[#102E4D] hover:bg-[#DCE9F7]"
                                  >
                                    <Eye size={13} />
                                    View
                                  </button>
                                  {role && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isMutating || !row.isActive}
                                        onClick={() => void handleModeration(row, "approve")}
                                        title={!row.isActive ? "Activate the route before approving it." : "Approve route and its route-owned pending locations"}
                                        className="inline-flex items-center gap-1 rounded-lg bg-green-50 px-3 py-2 text-xs font-semibold text-green-700 hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
                                      >
                                        <Check size={13} />
                                        Approve route
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isMutating}
                                        onClick={() => void handleModeration(row, "reject")}
                                        className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                                      >
                                        <Ban size={13} />
                                        Reject route
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
                                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <h6 className="text-sm font-bold text-slate-800">
                                      Ordered Route Locations
                                    </h6>
                                    <p className="mt-0.5 text-xs text-slate-500">
                                      One route decision applies to this route and its exclusive pending locations. Shared locations can be inspected and resolved separately.
                                    </p>
                                  </div>
                                  <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-slate-600">
                                    {routeStops.length} {routeStops.length === 1 ? "location" : "locations"}
                                  </span>
                                </div>

                                {routeStops.length > 0 ? (
                                  <ol className="space-y-2">
                                    {routeStops.map((routeStop) => {
                                      const pointName =
                                        routeStop.terminals?.name ??
                                        routeStop.stops?.name ??
                                        (routeStop.terminal_id !== null
                                          ? `Terminal #${routeStop.terminal_id}`
                                          : routeStop.stop_id !== null
                                            ? `Stop #${routeStop.stop_id}`
                                            : "Point unavailable");
                                      const pointId = routeStop.terminal_id ?? routeStop.stop_id;
                                      const pointType =
                                        routeStop.terminal_id !== null
                                          ? "Terminal"
                                          : routeStop.stops?.stop_type === "train_station"
                                            ? "Train station"
                                            : routeStop.stop_id !== null
                                              ? "Road stop"
                                              : "Location unavailable";
                                      const pointStatus =
                                        routeStop.terminals?.moderation_status ??
                                        routeStop.stops?.moderation_status ??
                                        null;
                                      const pointStatusLabel =
                                        pointStatus === "approved"
                                          ? "Approved"
                                          : pointStatus === "rejected"
                                            ? "Rejected"
                                            : pointStatus === "pending"
                                              ? "Pending review"
                                              : "Status unavailable";
                                      const pointStatusClass =
                                        pointStatus === "approved"
                                          ? "bg-green-100 text-green-700"
                                          : pointStatus === "rejected"
                                            ? "bg-red-100 text-red-700"
                                            : pointStatus === "pending"
                                              ? "bg-amber-100 text-amber-700"
                                              : "bg-slate-100 text-slate-600";
                                      const locationRow =
                                        routeStop.stop_id !== null
                                          ? rows.find((candidate) => candidate.key === `stop-${routeStop.stop_id}`)
                                          : routeStop.terminal_id !== null
                                            ? rows.find((candidate) => candidate.key === `terminal-${routeStop.terminal_id}`)
                                            : undefined;

                                      return (
                                        <li
                                          key={`${route.id}-${routeStop.id}`}
                                          className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-3"
                                        >
                                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EAF1F8] text-xs font-bold text-[#102E4D]">
                                            {routeStop.stop_order}
                                          </span>
                                          <div className="min-w-0 flex-1">
                                            <p className="break-words text-sm font-semibold text-slate-800">
                                              {pointName}
                                            </p>
                                            <p className="mt-0.5 text-xs text-slate-500">
                                              {pointType}{pointId !== null ? ` · Record #${pointId}` : ""}
                                            </p>
                                          </div>
                                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                                            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${pointStatusClass}`}>
                                              {pointStatusLabel}
                                            </span>
                                            {locationRow && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  clearSelectedProposalReview();
                                                  setSelectedRow(locationRow);
                                                }}
                                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                                                title={`Inspect ${pointName} and its submitted photographs`}
                                              >
                                                <Eye size={12} />
                                                Inspect
                                              </button>
                                            )}
                                          </div>
                                        </li>
                                      );
                                    })}
                                  </ol>
                                ) : (
                                  <p className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-5 text-center text-xs text-slate-500">
                                    No route locations were returned for this submission.
                                  </p>
                                )}
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="rounded-lg border border-dashed border-blue-200 bg-white/80 px-4 py-4 text-center text-xs text-slate-500">
                        No pending new route submissions.
                      </p>
                    )}
                  </section>

                  {/* STANDALONE TERMINAL ADDITIONS */}
                  <section className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:p-5">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#EAF1F8] text-[#102E4D]">
                          <MapPin size={17} />
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-slate-900">
                            Standalone Terminal Additions
                          </h4>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Terminals submitted independently, not as part of a new route.
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
                        {pendingStandaloneTerminalRows.length} pending
                      </span>
                    </div>
                    {pendingStandaloneTerminalRows.length > 0 ? (
                      <div className="space-y-3">
                        {pendingStandaloneTerminalRows.map((row) => (
                          <PendingReviewCard
                            key={row.key}
                            category="Standalone terminal submission"
                            title={row.name}
                            description={row.transportTypeName}
                            metadata={`Record #${row.id} · Terminal · Submitted ${formatRecordCreatedAt(getRecordCreatedAt(row.record))}`}
                            onView={() => {
                              clearSelectedProposalReview();
                              setSelectedRow(row);
                            }}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="rounded-lg border border-dashed border-slate-200 bg-white px-4 py-4 text-center text-xs text-slate-500">
                        No pending standalone terminal additions.
                      </p>
                    )}
                  </section>


                </>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-5 py-10 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#EAF1F8] text-[#102E4D]">
                    <Check size={22} />
                  </div>
                  <p className="mt-3 text-sm font-semibold text-slate-800">
                    No pending contributions
                  </p>
                  <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
                    New route submissions, standalone terminal additions, and proposals to modify existing routes will appear here when submitted.
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* RECORD MANAGEMENT PANEL */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_3px_14px_rgba(15,23,42,0.035)] sm:p-6">
            {/* TABS */}
            <div
              className="mb-5 flex flex-wrap gap-2 border-b border-slate-200 pb-4"
              role="tablist"
              aria-label="Route Management categories"
            >
              {TABS.map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab}
                  onClick={() => changeTab(tab)}
                  className={`rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
                    activeTab === tab
                      ? "bg-[#102E4D] text-white shadow-sm"
                      : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {/* SEARCH AND FILTERS */}
            <div className="grid gap-3 lg:grid-cols-[minmax(240px,1fr)_190px_210px_auto]">
              <div className="flex min-h-11 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4">
                <Search size={18} className="shrink-0 text-slate-400" />
                <input
                  value={searchTerm}
                  onChange={(event) => {
                    setSearchTerm(event.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search routes, stops, terminals..."
                  aria-label="Search records"
                  className="w-full border-0 bg-transparent text-sm outline-none placeholder:text-slate-400"
                />

                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm("");
                      setCurrentPage(1);
                    }}
                    aria-label="Clear search"
                  >
                    <X size={16} className="text-slate-400 hover:text-slate-700" />
                  </button>
                )}
              </div>

              <select
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Filter by status"
                className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
              >
                {STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </select>

              <select
                value={transportTypeFilter}
                onChange={(event) => {
                  setTransportTypeFilter(event.target.value);
                  setCurrentPage(1);
                }}
                aria-label="Filter by transport type"
                className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
              >
                <option value="">All transport types</option>
                {data.transportTypes.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
              </select>

              {isAdmin && activeTab === "Transport Types" && (
                <button
                  type="button"
                  onClick={() => void openEditor()}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#102E4D] px-4 text-sm font-semibold text-white hover:bg-[#19476D]"
                >
                  <Plus size={16} />
                  Add Type
                </button>
              )}
            </div>

            {/* RECORD SUMMARY */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-slate-900">
                  {activeTab === "All" ? "All Records" : activeTab}
                </h4>
                <p className="mt-1 text-xs text-slate-500">
                  {scopedRows.length} matching {scopedRows.length === 1 ? "record" : "records"}
                </p>
              </div>

              <span className="rounded-full bg-[#EAF1F8] px-3 py-1.5 text-xs font-semibold text-[#102E4D]">
                {statusFilter}
              </span>
            </div>

            {/* RECORD TABLE */}
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] border-collapse text-left text-sm">
                  <thead className="bg-[#EAF1F8] text-slate-600">
                    <tr>
                      <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide">
                        Category
                      </th>
                      <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide">
                        Record
                      </th>
                      <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide">
                        Transport Type
                      </th>
                      <th className="whitespace-nowrap px-5 py-4 text-xs font-semibold uppercase tracking-wide">
                        Created At
                      </th>
                      <th className="px-5 py-4 text-xs font-semibold uppercase tracking-wide">
                        Status
                      </th>
                      <th className="px-5 py-4 text-center text-xs font-semibold uppercase tracking-wide">
                        Actions
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100">
                    {paginatedRows.length ? (
                      paginatedRows.map((row) => {
                        const category =
                          row.entityType === "transport_type"
                            ? "Transport Type"
                            : `${row.entityType[0].toUpperCase()}${row.entityType.slice(1)}`;

                        const route = isRouteRecord(row.record) ? row.record : null;
                        const point: AdminTransitPointRecord | null =
                          isTransitPointRecord(row.record) ? row.record : null;

                        const isStandaloneLocation =
                          row.entityType === "stop" || row.entityType === "terminal";

                        return (
                          <tr
                            key={row.key}
                            className="transition hover:bg-slate-50"
                          >
                            <td className="px-5 py-4">
                              <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700">
                                {category}
                              </span>
                            </td>

                            <td className="px-5 py-4">
                              <p className="font-semibold text-slate-800">
                                {row.name}
                              </p>

                              {route && (
                                <p className="mt-1 max-w-[360px] truncate text-xs text-slate-500">
                                  {routeStopsSummary(route) || "No stops recorded"}
                                </p>
                              )}

                              {point && (
                                <p className="mt-1 text-xs text-slate-500">
                                  {row.entityType === "stop"
                                    ? point.stop_type === "train_station"
                                      ? "Train station"
                                      : "Road stop"
                                    : "Terminal"}
                                </p>
                              )}

                              {row.entityType === "transport_type" &&
                                isTransportTypeRecord(row.record) && (
                                  <span
                                    className="mt-1 inline-block h-3 w-8 rounded border border-slate-200"
                                    style={{ backgroundColor: row.record.color }}
                                    aria-label="Transport type color"
                                  />
                                )}
                            </td>

                            <td className="px-5 py-4">
                              <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700">
                                {transportIcon(row.transportTypeName)}
                                {row.transportTypeName}
                              </span>
                            </td>

                            <td className="whitespace-nowrap px-5 py-4">
                              <time
                                dateTime={getRecordCreatedAt(row.record) ?? undefined}
                                className="text-xs font-medium text-slate-600"
                              >
                                {formatRecordCreatedAt(getRecordCreatedAt(row.record))}
                              </time>
                            </td>

                            <td className="px-5 py-4">
                              <span
                                className={`inline-flex rounded-full px-3 py-1.5 text-xs font-semibold ${statusClass(row.status)}`}
                              >
                                {row.status}
                              </span>
                            </td>

                            <td className="px-5 py-4">
                              <div className="flex flex-wrap justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    clearSelectedProposalReview();
                                    setSelectedRow(row);
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#EAF1F8] px-3 py-2 text-xs font-semibold text-[#102E4D] hover:bg-[#DCE9F7]"
                                >
                                  <Eye size={13} />
                                  View
                                </button>



                                {role && row.entityType !== "transport_type" && !row.isDeleted && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        void handleMapInformationAction(
                                          row,
                                          row.isActive ? "mute" : "unmute",
                                        )
                                      }
                                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                                    >
                                      {row.isActive ? "Mute" : "Unmute"}
                                    </button>

                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        void handleMapInformationAction(
                                          row,
                                          row.isBanned ? "unban" : "ban",
                                        )
                                      }
                                      className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                                    >
                                      {row.isBanned ? "Unban" : "Ban"}
                                    </button>
                                  </>
                                )}

                                {isAdmin && row.entityType === "transport_type" && (
                                  <button
                                    type="button"
                                    onClick={() => void openEditor(row)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
                                  >
                                    <Pencil size={13} />
                                    Edit
                                  </button>
                                )}

                                {isAdmin &&
                                  row.entityType !== "transport_type" &&
                                  !row.isDeleted && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void openEditor(row)}
                                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
                                      >
                                        <Pencil size={13} />
                                        Edit
                                      </button>

                                      <button
                                        type="button"
                                        disabled={isMutating}
                                        onClick={() => void handleArchive(row)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                                      >
                                        <Archive size={13} />
                                        Archive
                                      </button>
                                    </>
                                  )}

                                {/* Deleted route: expose reinstatement only when the database confirms it is safe. */}
                                {isAdmin &&
                                  row.entityType === "route" &&
                                  row.isDeleted &&
                                  row.archiveRecovery?.canReinstate && (
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() => void handleReinstateRoute(row)}
                                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                                    >
                                      <RotateCcw size={13} />
                                      Re-instate
                                    </button>
                                  )}

                                {/* Deleted standalone location: expose reinstatement only when the database confirms it is safe. */}
                                {isAdmin &&
                                  isStandaloneLocation &&
                                  row.isDeleted &&
                                  row.standaloneArchiveRecovery?.canRestore && (
                                    <button
                                      type="button"
                                      disabled={isMutating}
                                      onClick={() =>
                                        void handleReinstateStandaloneLocation(row)
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                                    >
                                      <RotateCcw size={13} />
                                      Re-instate
                                    </button>
                                  )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-6 py-16 text-center">
                          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EAF1F8] text-[#102E4D]">
                            <RouteIcon size={25} />
                          </div>

                          <p className="mt-4 font-semibold text-slate-800">
                            {isLoading
                              ? "Loading records..."
                              : errorMessage
                                ? "Records could not be loaded"
                                : "No matching records"}
                          </p>

                          <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">
                            {errorMessage ??
                              (isLoading
                                ? "Loading Route Management records."
                                : "Try another search term or filter.")}
                          </p>

                          {errorMessage && (
                            <button
                              type="button"
                              onClick={refreshData}
                              className="mt-4 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#19476D]"
                            >
                              Retry
                            </button>
                          )}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* PAGINATION */}
            {scopedRows.length > 0 && (
              <div className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-500">
                  Showing{" "}
                  <span className="font-semibold text-slate-700">
                    {startItem}-{endItem}
                  </span>{" "}
                  of{" "}
                  <span className="font-semibold text-slate-700">
                    {scopedRows.length}
                  </span>{" "}
                  records
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    disabled={currentPage <= 1}
                    aria-label="Previous page"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft size={16} />
                    Previous
                  </button>

                  {Array.from({ length: totalPages }, (_, index) => index + 1).map(
                    (page) => (
                      <button
                        key={page}
                        type="button"
                        onClick={() => setCurrentPage(page)}
                        aria-label={`Page ${page}`}
                        aria-current={currentPage === page ? "page" : undefined}
                        className={`min-w-10 rounded-lg px-3 py-2 text-sm font-semibold ${
                          currentPage === page
                            ? "bg-[#102E4D] text-white"
                            : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        {page}
                      </button>
                    ),
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setCurrentPage((page) => Math.min(totalPages, page + 1))
                    }
                    disabled={currentPage >= totalPages}
                    aria-label="Next page"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}

            <p className="mt-4 text-xs text-slate-400">
              New routes and terminal additions are submitted through Contributions. Stops added while modifying a route are reviewed with their route proposal.
              Archived records remain stored for audit and recovery.
            </p>
          </section>

          <footer className="pb-2 pt-8 text-center text-xs text-slate-400">
            QRoute · Route Management
          </footer>
        </div>
      </main>

      {/* =====================================================
          RECORD DETAILS DIALOG
      ====================================================== */}
      {selectedRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-details-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <div className="mb-6 flex items-start justify-between">
              <div>
                <h2
                  id="record-details-title"
                  className="text-xl font-bold text-[#102E4D]"
                >
                  Record Details
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {selectedRow.entityType.replace("_", " ")}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                aria-label="Close dialog"
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={19} />
              </button>
            </div>

            <div className="space-y-4">
              <Detail label="Name" value={selectedRow.name} />
              <Detail label="Transport type" value={selectedRow.transportTypeName} />
              <Detail label="Status" value={selectedRow.status} />

              {selectedRow.entityType !== "transport_type" && (
                <RouteManagementMap
                  points={recordMapPoints(selectedRow)}
                  routeColor={
                    data.transportTypes.find(
                      (type) => type.id === selectedRow.transportTypeId,
                    )?.color ?? "#2563eb"
                  }
                />
              )}

              {isRouteRecord(selectedRow.record) && (
                <>
                  <Detail
                    label="Transport variant"
                    value={
                      selectedRow.record.transport_variants?.code ??
                      "Unavailable"
                    }
                  />

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-slate-700">
                      Ordered stops
                    </h3>
                    <ol className="space-y-2">
                      {selectedRow.record.route_stops.map((stop) => (
                        <li
                          key={stop.id}
                          className="rounded-lg bg-slate-50 px-3 py-2 text-sm"
                        >
                          {stop.stop_order}. {stop.terminals?.name ??
                            stop.stops?.name ?? "Point unavailable"}
                        </li>
                      ))}
                    </ol>
                  </div>
                  {userId && (
                    <NewRouteLocationPhotographs
                      expectedUserId={userId}
                      route={selectedRow.record}
                    />
                  )}
                </>
              )}

              {!isRouteRecord(selectedRow.record) &&
                !isTransportTypeRecord(selectedRow.record) && (
                  <>
                    <p className="text-right text-xs text-slate-500">
                      Coordinates: {selectedRow.record.latitude},{" "}
                      {selectedRow.record.longitude}
                    </p>
                    {selectedRow.record.description && (
                      <Detail
                        label="Description"
                        value={selectedRow.record.description}
                      />
                    )}
                  </>
                )}

              {(selectedRow.entityType === "stop" ||
                selectedRow.entityType === "terminal") && (
                <section className="border-t border-slate-200 pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Submitted photographs
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        Review each photograph attached directly to this {selectedRow.entityType}.
                      </p>
                    </div>
                    <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                      {reviewImages.length} {reviewImages.length === 1 ? "photo" : "photos"}
                    </span>
                  </div>

                  {reviewImagesError && (
                    <p
                      role="alert"
                      className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                    >
                      {reviewImagesError}
                    </p>
                  )}

                  {reviewImagesLoading ? (
                    <p
                      role="status"
                      className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500"
                    >
                      Loading photographs and secure previews...
                    </p>
                  ) : reviewImages.length > 0 ? (
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      {reviewImages.map((image) => {
                        const pointRecord = isTransitPointRecord(selectedRow.record)
                          ? selectedRow.record
                          : null;
                        const parentAllowsImageApproval = Boolean(
                          pointRecord &&
                            pointRecord.moderation_status === "approved" &&
                            pointRecord.is_approved === true &&
                            pointRecord.is_active === true &&
                            pointRecord.is_banned !== true &&
                            pointRecord.is_deleted !== true,
                        );

                        return (
                          <MapImageReviewCard
                            key={image.id}
                            image={image}
                            canModerate={isAdmin}
                            canApprove={parentAllowsImageApproval}
                            isMutating={isMutating}
                            onModerate={handleMapImageModeration}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-7 text-center text-sm text-slate-500">
                      No photographs have been submitted for this location.
                    </p>
                  )}

                  {selectedLocationBelongsToPendingNewRoute &&
                    selectedRow.moderationStatus === "pending" && (
                      <p className="mt-5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
                        This location is exclusively linked to a pending new-route submission. Approve or reject it together with the route from the unified New Route Submissions card.
                      </p>
                    )}

                  {role &&
                    selectedRow.moderationStatus === "pending" &&
                    !selectedLocationBelongsToPendingNewRoute &&
                    !selectedRow.isDeleted &&
                    !selectedRow.isBanned && (
                      <div className="mt-5 flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => void handleModeration(selectedRow, "reject")}
                          className="inline-flex items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          <Ban size={15} />
                          Reject submission
                        </button>

                        {selectedRow.isActive && (
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => void handleModeration(selectedRow, "approve")}
                            className="inline-flex items-center justify-center gap-2 rounded-lg bg-green-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
                          >
                            <Check size={15} />
                            Approve submission
                          </button>
                        )}
                      </div>
                    )}
                </section>
              )}

              <button
                type="button"
                onClick={() => setSelectedRow(null)}
                className="mt-3 w-full rounded-lg bg-[#102E4D] px-4 py-3 text-sm font-semibold text-white hover:bg-[#19476D]"
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}

      {/* =====================================================
          ROUTE CHANGE PROPOSAL REVIEW DIALOG
      ====================================================== */}
      {selectedProposal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-5">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="proposal-review-title"
            className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl"
          >
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
              <div>
                <h2
                  id="proposal-review-title"
                  className="text-lg font-bold text-[#102E4D]"
                >
                  {selectedProposalGroup
                    ? `Review grouped route-change proposal · Group #${selectedProposalGroup.id}`
                    : `Review route-change proposal #${selectedProposal.id}`}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {selectedProposalGroup
                    ? `Inspect each of the ${selectedProposalGroup.member_count} contributor submissions. One decision applies to the group; each submission and its photographs remain separately recorded.`
                    : "Inspect the complete proposed route sequence and photographs attached to each proposed point."}
                </p>
              </div>

              <button
                type="button"
                onClick={clearSelectedProposalReview}
                aria-label="Close proposal review"
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={19} />
              </button>
            </header>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
              {selectedProposalGroup && (
                <section className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-violet-100 px-2.5 py-1 text-[11px] font-semibold text-violet-800">
                          One grouped decision
                        </span>
                        <span className="text-xs font-semibold text-slate-500">
                          {selectedProposalGroup.member_count} contributor submissions
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-bold text-slate-900">
                        Original contributor submissions
                      </h3>
                      <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-600">
                        These proposals were matched as the same structural route change. Select a submission to inspect its own ordered proposal and attached photographs. Approving or rejecting once applies the decision to every member; the original submissions and photographs remain separate.
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    {selectedProposalGroupMembers.map((memberProposal) => {
                      const memberSummary = selectedProposalGroup.members.find(
                        (member) => member.proposal_id === memberProposal.id,
                      );
                      const isSelected = memberProposal.id === selectedProposal.id;
                      const isLatest = memberProposal.id === selectedProposalGroup.latest_proposal_id;
                      const isApplicationCandidate =
                        memberProposal.id === selectedProposalGroup.application_proposal_id;

                      return (
                        <button
                          key={memberProposal.id}
                          type="button"
                          onClick={() => {
                            setReviewImagesError(null);
                            setSelectedProposal(
                              proposalDecisionStatus
                                ? {
                                    ...memberProposal,
                                    status: proposalDecisionStatus,
                                  }
                                : memberProposal,
                            );
                          }}
                          aria-pressed={isSelected}
                          className={`rounded-xl border p-3 text-left transition ${
                            isSelected
                              ? "border-violet-400 bg-white shadow-sm ring-2 ring-violet-100"
                              : "border-slate-200 bg-white/80 hover:border-violet-300 hover:bg-white"
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900">
                              Proposal #{memberProposal.id}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {isLatest && (
                                <span className="rounded-full bg-blue-100 px-2 py-1 text-[10px] font-semibold text-blue-800">
                                  Latest submission
                                </span>
                              )}
                              {isApplicationCandidate && (
                                <span className="rounded-full bg-amber-100 px-2 py-1 text-[10px] font-semibold text-amber-800">
                                  Application candidate
                                </span>
                              )}
                              {isSelected && (
                                <span className="rounded-full bg-violet-100 px-2 py-1 text-[10px] font-semibold text-violet-800">
                                  Inspecting
                                </span>
                              )}
                            </div>
                          </div>
                          <p className="mt-2 text-sm font-semibold text-slate-800">
                            {memberSummary?.contributor_display_name || memberProposal.contributor_display_name}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Submitted {formatProposalDate(memberSummary?.created_at || memberProposal.created_at)}
                          </p>
                          {memberSummary?.contributor_remarks?.trim() ? (
                            <p className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
                              <span className="font-semibold text-slate-700">Contributor remarks: </span>
                              {memberSummary.contributor_remarks}
                            </p>
                          ) : (
                            <p className="mt-3 text-xs italic text-slate-400">
                              No contributor remarks provided.
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <p className="mt-3 border-t border-violet-200 pt-3 text-[11px] leading-relaxed text-slate-500">
                    The application candidate is the structurally shared proposal used to apply the route update once. The latest submission is opened first for review. Every contributor record is retained, including remarks and submission time.
                  </p>
                </section>
              )}

              {proposalDecisionStatus && (
                <section
                  role="status"
                  aria-live="polite"
                  className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3"
                >
                  <p className="text-sm font-semibold text-blue-900">
                    {proposalDecisionStatus === "approved"
                      ? selectedProposalGroup
                        ? "Grouped route-change proposal approved and applied."
                        : "Route-change proposal approved and applied."
                      : proposalDecisionStatus === "rejected"
                        ? selectedProposalGroup
                          ? "Grouped route-change proposal rejected."
                          : "Route-change proposal rejected."
                        : selectedProposalGroup
                          ? "Grouped route-change proposal marked as conflicted."
                          : "Route-change proposal marked as conflicted."}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-blue-800">
                    The route proposal decision is complete. Its photographs remain pending
                    and independently reviewable below; each photograph still needs its own
                    approval or rejection. Photo approval availability continues to depend on
                    the backend eligibility checks for its target.
                  </p>
                </section>
              )}

              <RouteChangeProposalCard
                proposal={{
                  ...selectedProposal,
                  status: proposalDecisionStatus ?? selectedProposal.status,
                }}
                route={selectedProposalRoute}
                canModerate={role !== null && proposalDecisionStatus === null}
                isMutating={isMutating}
                onModerate={handleRouteChangeProposalModeration}
              />

              <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Proposed route map
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500">
                      Preview of the proposed active sequence in route order, including newly proposed locations.
                    </p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
                    {selectedProposalMapPoints.length} mapped {selectedProposalMapPoints.length === 1 ? "location" : "locations"}
                  </span>
                </div>

                {selectedProposalMapPoints.length > 0 ? (
                  <RouteManagementMap
                    points={selectedProposalMapPoints}
                    routeColor={selectedProposalRouteColor}
                  />
                ) : (
                  <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-7 text-center text-sm text-slate-500">
                    Map coordinates are unavailable for the proposed route locations. The ordered proposal details remain available above.
                  </p>
                )}

                <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                  This is a read-only preview. Approving the proposal applies the route change; the map does not modify route or location records.
                </p>
              </section>

              <RouteChangeProposalPhotoReview
                userId={userId}
                canModerate={isAdmin}
                proposalIds={
                  selectedProposalGroup
                    ? selectedProposalGroup.members.map((member) => member.proposal_id)
                    : [selectedProposal.id]
                }
                refreshKey={data}
              />
            </div>
          </section>
        </div>
      )}

      {/* =====================================================
          ROUTE PHOTO CONTRIBUTION GROUP REVIEW DIALOG
      ====================================================== */}
      {selectedRoutePhotoGroup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 backdrop-blur-[2px] sm:p-5">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="route-photo-group-review-title"
            className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-2xl"
          >
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
              <div>
                <h2
                  id="route-photo-group-review-title"
                  className="text-lg font-bold text-[#102E4D]"
                >
                  Review photographs · {selectedRoutePhotoGroup.routeName}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Existing route #{selectedRoutePhotoGroup.routeId} · Approve or reject each photograph directly
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedRoutePhotoGroup(null)}
                aria-label="Close route photo contribution review"
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={19} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              <RouteChangeProposalPhotoReview
                userId={userId}
                canModerate={isAdmin}
                photoOnly
                proposalIds={selectedRoutePhotoGroup.proposals.map((proposal) => proposal.id)}
                refreshKey={data}
                onPhotoModerated={refreshData}
              />
            </div>
          </section>
        </div>
      )}

      {/* =====================================================
          RECORD EDITOR DIALOG
      ====================================================== */}
      {editor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-editor-title"
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <div className="mb-6 flex items-start justify-between">
              <div>
                <h2
                  id="record-editor-title"
                  className="text-xl font-bold text-[#102E4D]"
                >
                  {editor.entityType === "transport_type"
                    ? editor.id === null
                      ? "Add Transport Type"
                      : "Edit Transport Type"
                    : `Edit ${editor.entityType}`}
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Changes are authorized and audited by the server.
                </p>
              </div>

              <button
                type="button"
                onClick={closeEditor}
                aria-label="Close dialog"
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100"
              >
                <X size={19} />
              </button>
            </div>

            {isEditorLoading ? (
              <p
                role="status"
                className="py-8 text-center text-sm text-slate-500"
              >
                Loading route options...
              </p>
            ) : (
              <div className="space-y-4">
                {/* NAME */}
                <label className="block text-sm font-semibold text-slate-700">
                  Name
                  <input
                    value={editor.name}
                    onChange={(event) =>
                      setEditor({ ...editor, name: event.target.value })
                    }
                    maxLength={editor.entityType === "route" ? 180 : 120}
                    className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 px-3 font-normal outline-none focus:border-[#102E4D]"
                  />
                </label>

                {/* TRANSPORT TYPE COLOR */}
                {editor.entityType === "transport_type" && (
                  <label className="block text-sm font-semibold text-slate-700">
                    Color
                    <input
                      type="color"
                      value={
                        /^#[0-9A-Fa-f]{6}$/.test(editor.color)
                          ? editor.color
                          : "#123456"
                      }
                      onChange={(event) =>
                        setEditor({ ...editor, color: event.target.value })
                      }
                      className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-2"
                    />
                  </label>
                )}

                {/* ROUTE EDITOR */}
                {editor.entityType === "route" && (
                  <>
                    <label className="block text-sm font-semibold text-slate-700">
                      Transport type
                      <select
                        value={editor.transportTypeId ?? ""}
                        onChange={(event) => {
                          const nextId = event.target.value
                            ? Number(event.target.value)
                            : null;

                          setEditor({
                            ...editor,
                            transportTypeId: nextId,
                            variantId: null,
                          });
                        }}
                        className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 font-normal"
                      >
                        <option value="">Choose a type</option>
                        {data.transportTypes.map((type) => (
                          <option key={type.id} value={type.id}>
                            {type.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block text-sm font-semibold text-slate-700">
                      Transport variant
                      <select
                        value={editor.variantId ?? ""}
                        onChange={(event) =>
                          setEditor({
                            ...editor,
                            variantId: event.target.value
                              ? Number(event.target.value)
                              : null,
                          })
                        }
                        disabled={!editor.transportTypeId}
                        className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 font-normal disabled:bg-slate-50"
                      >
                        <option value="">Choose a variant</option>
                        {variants
                          .filter(
                            (variant) =>
                              variant.transport_type_id ===
                              editor.transportTypeId,
                          )
                          .map((variant) => (
                            <option key={variant.id} value={variant.id}>
                              {variant.name} ({variant.code})
                            </option>
                          ))}
                      </select>
                    </label>

                    {/* ORDERED ROUTE STOPS */}
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-700">
                          Ordered stops
                        </span>
                        <span className="text-xs text-slate-400">
                          {editor.stops.length} of 100
                        </span>
                      </div>

                      <div className="flex gap-2">
                        <select
                          value={pointToAdd}
                          onChange={(event) => setPointToAdd(event.target.value)}
                          aria-label="Choose stop or terminal"
                          className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                        >
                          <option value="">Add an approved stop or terminal</option>
                          {availablePoints.map((point) => (
                            <option
                              key={pointKey(point.kind, point.id)}
                              value={pointKey(point.kind, point.id)}
                            >
                              {point.name} · {pointKindLabel(point)}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={addRoutePoint}
                          disabled={!pointToAdd}
                          className="rounded-lg border border-slate-200 px-3 text-sm font-semibold disabled:opacity-50"
                        >
                          Add
                        </button>
                      </div>

                      <ol className="mt-3 space-y-2">
                        {editor.stops.map((stop, index) => (
                          <li
                            key={`${stop.kind}-${stop.id}-${index}`}
                            className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                          >
                            <span className="flex-1">
                              {index + 1}. {stop.name}{" "}
                              <span className="text-xs text-slate-500">
                                ({stop.kindLabel})
                              </span>
                            </span>

                            <button
                              type="button"
                              aria-label={`Move ${stop.name} up`}
                              disabled={index === 0}
                              onClick={() => {
                                const items = [...editor.stops];
                                [items[index - 1], items[index]] = [
                                  items[index],
                                  items[index - 1],
                                ];
                                setEditor({ ...editor, stops: items });
                              }}
                              className="rounded p-1 disabled:opacity-30"
                            >
                              <ChevronUp size={15} />
                            </button>

                            <button
                              type="button"
                              aria-label={`Move ${stop.name} down`}
                              disabled={index === editor.stops.length - 1}
                              onClick={() => {
                                const items = [...editor.stops];
                                [items[index + 1], items[index]] = [
                                  items[index],
                                  items[index + 1],
                                ];
                                setEditor({ ...editor, stops: items });
                              }}
                              className="rounded p-1 disabled:opacity-30"
                            >
                              <ChevronDown size={15} />
                            </button>

                            <button
                              type="button"
                              aria-label={`Remove ${stop.name}`}
                              onClick={() =>
                                setEditor({
                                  ...editor,
                                  stops: editor.stops.filter(
                                    (_, stopIndex) => stopIndex !== index,
                                  ),
                                })
                              }
                              className="rounded p-1 text-red-600"
                            >
                              <X size={15} />
                            </button>
                          </li>
                        ))}
                      </ol>
                    </div>

                    <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={editor.isActive}
                        onChange={(event) =>
                          setEditor({
                            ...editor,
                            isActive: event.target.checked,
                          })
                        }
                        className="h-4 w-4 accent-[#102E4D]"
                      />
                      Route is active
                    </label>
                  </>
                )}

                {/* STOP / TERMINAL TRANSPORT TYPE */}
                {(editor.entityType === "stop" ||
                  editor.entityType === "terminal") && (
                  <label className="block text-sm font-semibold text-slate-700">
                    Transport type
                    <select
                      value={editor.transportTypeId ?? ""}
                      onChange={(event) =>
                        setEditor({
                          ...editor,
                          transportTypeId: event.target.value
                            ? Number(event.target.value)
                            : null,
                        })
                      }
                      className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 font-normal"
                    >
                      <option value="">Unassigned</option>
                      {data.transportTypes.map((type) => (
                        <option key={type.id} value={type.id}>
                          {type.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {/* MAP */}
                {editor.entityType !== "transport_type" && (
                  <>
                    <RouteManagementMap
                      points={editorPoints}
                      selectedPosition={editorMapPosition}
                      editable={
                        editor.entityType === "stop" ||
                        editor.entityType === "terminal"
                      }
                      onPick={
                        editor.entityType === "stop" ||
                        editor.entityType === "terminal"
                          ? ([latitude, longitude]) =>
                              setEditor({
                                ...editor,
                                latitude: String(latitude),
                                longitude: String(longitude),
                              })
                          : undefined
                      }
                      routeColor={
                        data.transportTypes.find(
                          (type) => type.id === editor.transportTypeId,
                        )?.color ?? "#2563eb"
                      }
                    />

                    {editorMapPosition && (
                      <p className="text-right text-xs text-slate-500">
                        Selected coordinates: {editor.latitude}, {editor.longitude}.
                        Click or drag the marker to reposition; changes apply when saved.
                      </p>
                    )}
                  </>
                )}

                {/* STOP / TERMINAL FIELDS */}
                {(editor.entityType === "stop" ||
                  editor.entityType === "terminal") && (
                  <>
                    {editor.entityType === "stop" && (
                      <>
                        <label className="block text-sm font-semibold text-slate-700">
                          Stop type
                          <select
                            value={editor.stopType}
                            onChange={(event) => {
                              const stopType = event.target.value;
                              if (
                                stopType === "road_stop" ||
                                stopType === "train_station"
                              ) {
                                setEditor({ ...editor, stopType });
                              }
                            }}
                            className="mt-1.5 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 font-normal"
                          >
                            <option value="road_stop">Road stop</option>
                            <option value="train_station">Train station</option>
                          </select>
                        </label>

                        <label className="block text-sm font-semibold text-slate-700">
                          Description
                          <textarea
                            value={editor.description}
                            maxLength={500}
                            onChange={(event) =>
                              setEditor({
                                ...editor,
                                description: event.target.value,
                              })
                            }
                            rows={3}
                            className="mt-1.5 w-full rounded-lg border border-slate-300 p-3 font-normal"
                          />
                        </label>
                      </>
                    )}

                    <label className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={editor.isActive}
                        onChange={(event) =>
                          setEditor({
                            ...editor,
                            isActive: event.target.checked,
                          })
                        }
                        className="h-4 w-4 accent-[#102E4D]"
                      />
                      Record is active
                    </label>
                  </>
                )}

                {/* EDITOR ERROR */}
                {editorError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                  >
                    {editorError}
                  </p>
                )}

                {/* EDITOR ACTIONS */}
                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={closeEditor}
                    className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveEditor()}
                    disabled={isSaving || isEditorLoading}
                    className="rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#19476D] disabled:opacity-50"
                  >
                    {isSaving ? "Saving..." : "Save changes"}
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {showContributionModal && userId && (
        <Contribution
          currentUserId={userId}
          isAdmin={isAdmin}
          onLogout={() => {
            void handleLogout();
          }}
          modalOnly
          onModalOnlyClose={() => {
            setShowContributionModal(false);
          }}
          onModalOnlySubmitted={() => {
            refreshData();
          }}
        />
      )}
    </div>
  );
}

type RoutePhotoLocationTarget = {
  key: string;
  stopOrder: number;
  entityType: AdminMapImageLocationType;
  entityId: number;
  name: string;
  typeLabel: string;
};

type RoutePhotoLocationGroup = RoutePhotoLocationTarget & {
  images: AdminMapImage[];
  error: string | null;
};

function NewRouteLocationPhotographs({
  expectedUserId,
  route,
}: {
  expectedUserId: string;
  route: AdminRouteRecord;
}) {
  const [groups, setGroups] = useState<RoutePhotoLocationGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const orderedTargets: RoutePhotoLocationTarget[] = [...route.route_stops]
      .sort((left, right) => left.stop_order - right.stop_order)
      .flatMap<RoutePhotoLocationTarget>((routeStop) => {
        if (routeStop.terminal_id !== null) {
          return [{
            key: `terminal-${routeStop.terminal_id}`,
            stopOrder: routeStop.stop_order,
            entityType: "terminal" as const,
            entityId: routeStop.terminal_id,
            name: routeStop.terminals?.name ?? `Terminal #${routeStop.terminal_id}`,
            typeLabel: "Terminal",
          }];
        }

        if (routeStop.stop_id !== null) {
          return [{
            key: `stop-${routeStop.stop_id}`,
            stopOrder: routeStop.stop_order,
            entityType: "stop" as const,
            entityId: routeStop.stop_id,
            name: routeStop.stops?.name ?? `Stop #${routeStop.stop_id}`,
            typeLabel:
              routeStop.stops?.stop_type === "train_station"
                ? "Train station"
                : "Road stop",
          }];
        }

        return [];
      });

    // A route may refer to the same physical location more than once. Fetch its
    // direct photographs once, then reuse that result for each ordered visit.
    const uniqueTargets = Array.from(
      new Map(orderedTargets.map((target) => [target.key, target])).values(),
    );

    setGroups([]);
    setIsLoading(true);

    const requests = uniqueTargets.map(async (target) => {
      try {
        const images = await getAdminMapImagesForLocation(
          expectedUserId,
          target.entityType,
          target.entityId,
        );

        return {
          key: target.key,
          images,
          error: null as string | null,
        };
      } catch (error: unknown) {
        return {
          key: target.key,
          images: [] as AdminMapImage[],
          error:
            error instanceof Error
              ? error.message
              : "Unable to load photographs for this location.",
        };
      }
    });

    void Promise.all(requests)
      .then((results) => {
        if (!active) return;

        const resultByKey = new Map(results.map((result) => [result.key, result]));

        setGroups(
          orderedTargets.map((target) => {
            const result = resultByKey.get(target.key);

            return {
              ...target,
              images: result?.images ?? [],
              error: result?.error ?? null,
            };
          }),
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [expectedUserId, route.id, route.route_stops]);

  const totalPhotoCount = groups.reduce(
    (total, group) => total + group.images.length,
    0,
  );
  const failedLocationCount = groups.filter((group) => group.error !== null).length;

  return (
    <section className="border-t border-slate-200 pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Photographs by route location
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Directly attached photographs are grouped under their ordered stop or terminal.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
          {isLoading ? "Loading photos" : `${totalPhotoCount} ${totalPhotoCount === 1 ? "photo" : "photos"}`}
        </span>
      </div>

      {isLoading ? (
        <p role="status" className="mt-4 rounded-lg bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
          Loading photographs and secure previews for the route locations...
        </p>
      ) : groups.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
          No ordered route locations are available for photograph review.
        </p>
      ) : (
        <div className="mt-4 space-y-4">
          {groups.map((group) => (
            <section
              key={`${group.key}-${group.stopOrder}`}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Location #{group.stopOrder} · {group.typeLabel}
                  </p>
                  <h4 className="mt-1 break-words text-sm font-bold text-slate-800">
                    {group.name}
                  </h4>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-600">
                  {group.error
                    ? "Unavailable"
                    : `${group.images.length} ${group.images.length === 1 ? "photo" : "photos"}`}
                </span>
              </div>

              {group.error ? (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-3 text-xs text-red-700">
                  Unable to load photographs for this location: {group.error}
                </p>
              ) : group.images.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {group.images.map((image) => {
                    const imageStatus = image.isBanned
                      ? "Banned"
                      : image.isDeleted
                        ? "Deleted"
                        : image.moderationStatus === "approved"
                          ? "Approved"
                          : image.moderationStatus === "rejected"
                            ? "Rejected"
                            : "Pending";
                    const imageStatusClass = image.isBanned || image.isDeleted
                      ? "bg-red-100 text-red-700"
                      : image.moderationStatus === "approved"
                        ? "bg-green-100 text-green-700"
                        : image.moderationStatus === "rejected"
                          ? "bg-red-100 text-red-700"
                          : "bg-amber-100 text-amber-700";

                    return (
                      <article key={image.id} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                        <div className="aspect-[4/3] bg-slate-100">
                          {image.imageUrl ? (
                            <a href={image.imageUrl} target="_blank" rel="noopener noreferrer" title="Open secure photograph preview">
                              <img
                                src={image.imageUrl}
                                alt={image.caption?.trim() || `Photograph ${image.id} for ${group.name}`}
                                loading="lazy"
                                className="h-full w-full object-cover"
                              />
                            </a>
                          ) : (
                            <div className="flex h-full items-center justify-center px-4 text-center text-xs text-slate-500">
                              The secure preview could not be generated.
                            </div>
                          )}
                        </div>
                        <div className="space-y-2 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-500">
                              Photo #{image.id}
                            </span>
                            <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${imageStatusClass}`}>
                              {imageStatus}
                            </span>
                          </div>
                          {image.caption?.trim() ? (
                            <p className="whitespace-pre-wrap break-words text-sm text-slate-700">
                              {image.caption}
                            </p>
                          ) : (
                            <p className="text-xs italic text-slate-400">No caption provided</p>
                          )}
                          <p className="text-[11px] text-slate-400">
                            Submitted {formatRecordCreatedAt(image.createdAt)}
                          </p>
                          {image.moderationNote && (
                            <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-600">
                              Moderation note: {image.moderationNote}
                            </p>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-5 text-center text-xs text-slate-500">
                  No photographs have been submitted for this location.
                </p>
              )}
            </section>
          ))}
        </div>
      )}

      {failedLocationCount > 0 && !isLoading && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Photograph previews could not be loaded for {failedLocationCount} route {failedLocationCount === 1 ? "location" : "locations"}. Use Inspect on the affected location to retry its secure preview.
        </p>
      )}

      <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
        Photographs are not approved or rejected with the route. Pending photos remain pending and must be reviewed individually; approval becomes available when the parent location is eligible.
      </p>
    </section>
  );
}

