import { useEffect, useMemo, useRef, useState } from "react";

import { useNavigate, useSearchParams } from "react-router-dom";

import qrouteWhiteLogo from "@/assets/White Qroute Logo.png";

import AccountAvatar from "@/components/account/AccountAvatar";

import AdminNotificationBell from "@/components/admin/AdminNotificationBell";

import AdminMapReportPreview from "@/components/admin/AdminMapReportPreview";

import { useAccountProfile } from "@/components/account/accountProfileStore";

import {
  getAdminReports,
  updateAdminReportStatus,
} from "@/lib/admin/reports";

import {
  applyAdminMapReportTargetAction,
  getAdminMapReportTargetManagementState,
  getAdminMapReports,
  updateAdminMapReportStatus,
} from "@/lib/admin/mapReports";

import {
  deleteAdminCommunityPost,
  getAdminCommunityPostModerationState,
  setAdminPostVisibility,
} from "@/lib/admin/community";

import { applyAdminUserRestriction } from "@/lib/admin/users";

import type {
  AdminMapReportRecord,
  AdminMapReportStatus,
  AdminMapReportTargetAction,
  AdminMapReportTargetManagementState,
  AdminMapReportTargetType,
  AdminReportRecord,
  AdminUserRestrictionPayload,
} from "@/lib/admin/types";

import { getAdminNavigationDestination } from "@/pages/admin/adminNavigation";

import { parseReportIdParam } from "@/pages/admin/notifications/notificationsModel";

import { logoutCurrentDevice } from "@/lib/authLogout";

import {
  LayoutDashboard,
  Route as RouteIcon,
  Receipt,
  FileText,
  Flag,
  Users,
  Settings,
  Search,
  MapPinned,
  Menu,
  X,
  ChevronDown,
  Eye,
  CheckCircle2,
  Clock,
  AlertTriangle,
  LogOut,
} from "lucide-react";

export type ReportType = "Post" | "Comment" | "User";

export type ReportStatus = "Pending" | "Reviewed" | "Dismissed";

type ReportTab = "community" | "map";

const navigationItems = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Route Management", icon: RouteIcon },
  { label: "Fare Management", icon: Receipt },
  { label: "Post Management", icon: FileText },
  { label: "Reports", icon: Flag },
  { label: "User Management", icon: Users },
  { label: "Settings", icon: Settings },
];

function getMapReportTargetLabel(report: AdminMapReportRecord): string {
  const snapshot = report.targetSnapshot;

  const labelKeys = [
    "name",
    "label",
    "title",
    "display_name",
    "displayName",
    "route_name",
    "routeName",
    "terminal_name",
    "terminalName",
    "stop_name",
    "stopName",
  ];

  for (const key of labelKeys) {
    const value = snapshot[key];

    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }

  return report.targetType === "route"
    ? "Reported route"
    : report.targetType === "terminal"
      ? "Reported terminal"
      : "Reported stop";
}

function formatMapReportReason(reason: string): string {
  return reason
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatMapReportDate(value: string): string {
  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleString()
    : value;
}

function formatMapReportReporter(displayName: string | null): string {
  return displayName?.trim() || "Unavailable";
}

function getStatusStyle(status: ReportStatus | AdminMapReportStatus): string {
  switch (status) {
    case "Pending":
      return "bg-orange-50 text-orange-700";
    case "Reviewed":
      return "bg-green-50 text-green-700";
    case "Dismissed":
      return "bg-slate-100 text-slate-600";
  }
}

export default function Reports() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { userId, account } = useAccountProfile();

  const adminDisplayName =
    account?.displayName?.trim() ||
    account?.username?.trim() ||
    (account?.email ? account.email.split("@")[0] : null) ||
    "Admin";

  const adminEmail = account?.email || "Administrator";

  // ---------------------------------------------------------------------------
  // Community Reports state. Keep this separate from all Map Reports state.
  // ---------------------------------------------------------------------------
  const [reports, setReports] = useState<AdminReportRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [selectedReport, setSelectedReport] =
    useState<AdminReportRecord | null>(null);

  const [isUpdating, setIsUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  // Actual community target moderation is deliberately independent from report status.
  const [moderationNotice, setModerationNotice] = useState<string | null>(null);
  const [moderationError, setModerationError] = useState<string | null>(null);

  const [reportedPostState, setReportedPostState] = useState<{
    reportId: number;
    postId: string;
    isHidden: boolean;
  } | null>(null);
  const [reportedPostDeleted, setReportedPostDeleted] = useState(false);
  const [reportedPostLoading, setReportedPostLoading] = useState(false);
  const [isModeratingPost, setIsModeratingPost] = useState(false);
  const [showDeletePostConfirmation, setShowDeletePostConfirmation] =
    useState(false);

  const [restrictionAction, setRestrictionAction] = useState<
    AdminUserRestrictionPayload["action"]
  >("mute");
  const [restrictionDuration, setRestrictionDuration] = useState("86400");
  const [restrictionReason, setRestrictionReason] = useState("");
  const [isApplyingRestriction, setIsApplyingRestriction] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [deepLinkNotice, setDeepLinkNotice] = useState("");
  const deepLinkHandledRef = useRef(false);

  // ---------------------------------------------------------------------------
  // Map Reports state. These records, filters, and actions never share the
  // Community Reports collection or status-update behavior.
  // ---------------------------------------------------------------------------
  const [activeReportTab, setActiveReportTab] = useState<ReportTab>("community");
  const [mapReports, setMapReports] = useState<AdminMapReportRecord[]>([]);
  const [mapSearchTerm, setMapSearchTerm] = useState("");
  const [mapTypeFilter, setMapTypeFilter] = useState<
    "All" | AdminMapReportTargetType
  >("All");
  const [mapStatusFilter, setMapStatusFilter] = useState<
    "All" | AdminMapReportStatus
  >("All");
  const [isMapLoading, setIsMapLoading] = useState(true);
  const [mapErrorMessage, setMapErrorMessage] = useState<string | null>(null);
  const [mapRetryCount, setMapRetryCount] = useState(0);
  const [selectedMapReport, setSelectedMapReport] =
    useState<AdminMapReportRecord | null>(null);
  const [isUpdatingMapReport, setIsUpdatingMapReport] = useState(false);
  const [mapUpdateError, setMapUpdateError] = useState<string | null>(null);
  const [mapUpdateNotice, setMapUpdateNotice] = useState<string | null>(null);
  const [mapAdminNote, setMapAdminNote] = useState("");
  const [mapTargetManagement, setMapTargetManagement] =
    useState<AdminMapReportTargetManagementState | null>(null);
  const [isMapTargetManagementLoading, setIsMapTargetManagementLoading] =
    useState(false);
  const [mapTargetManagementError, setMapTargetManagementError] =
    useState<string | null>(null);
  const [mapTargetManagementRetryCount, setMapTargetManagementRetryCount] =
    useState(0);
  const [isApplyingMapTargetAction, setIsApplyingMapTargetAction] =
    useState(false);

  // ---------------------------------------------------------------------------
  // Shared page state.
  // ---------------------------------------------------------------------------
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  async function handleLogout() {
    if (isLoggingOut) return;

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
  }

  // Load Community Reports using the existing endpoint and behavior.
  useEffect(() => {
    let active = true;

    void getAdminReports(userId ?? "")
      .then((data) => {
        if (active) {
          setReports(data);
          setErrorMessage(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setReports([]);
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unable to load reports.",
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, retryCount]);

  // Load Map Reports independently using the dedicated endpoint.
  useEffect(() => {
    let active = true;

    if (!userId) {
      setMapReports([]);
      setMapErrorMessage("Please sign in to load Map Reports.");
      setIsMapLoading(false);

      return () => {
        active = false;
      };
    }

    setIsMapLoading(true);

    void getAdminMapReports(userId)
      .then((data) => {
        if (!active) return;

        setMapReports(data);
        setMapErrorMessage(null);
      })
      .catch((error: unknown) => {
        if (!active) return;

        setMapReports([]);
        setMapErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load Map Reports.",
        );
      })
      .finally(() => {
        if (active) setIsMapLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, mapRetryCount]);

  const selectedMapReportId = selectedMapReport?.id ?? null;

  // Load live target state and report-linked action history whenever a Map
  // Report is opened. Closing and reopening therefore always reloads history
  // from the database rather than relying on modal-local state.
  useEffect(() => {
    let active = true;

    setMapTargetManagement(null);
    setMapTargetManagementError(null);
    setIsMapTargetManagementLoading(false);

    if (!userId || selectedMapReportId === null) {
      return () => {
        active = false;
      };
    }

    setIsMapTargetManagementLoading(true);

    void getAdminMapReportTargetManagementState(userId, selectedMapReportId)
      .then((state) => {
        if (!active) return;
        setMapTargetManagement(state);
        setMapTargetManagementError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setMapTargetManagement(null);
        setMapTargetManagementError(
          error instanceof Error
            ? error.message
            : "Unable to load the reported target's current state.",
        );
      })
      .finally(() => {
        if (active) setIsMapTargetManagementLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, selectedMapReportId, mapTargetManagementRetryCount]);

  const selectedReportId = selectedReport?.id ?? null;
  const selectedReportPostId = selectedReport?.postId ?? null;
  const selectedReportType = selectedReport?.type ?? null;

  // Load the visibility state only for the currently selected Community Post report.
  useEffect(() => {
    let active = true;

    setReportedPostState(null);
    setReportedPostDeleted(false);
    setModerationError(null);
    setModerationNotice(null);
    setReportedPostLoading(false);

    if (
      !userId ||
      selectedReportType !== "Post" ||
      !selectedReportId ||
      !selectedReportPostId
    ) {
      return () => {
        active = false;
      };
    }

    setReportedPostLoading(true);

    void getAdminCommunityPostModerationState(userId, selectedReportPostId)
      .then((postState) => {
        if (!active) return;

        setReportedPostState({
          reportId: selectedReportId,
          postId: selectedReportPostId,
          isHidden: postState.isHidden,
        });
      })
      .catch((error: unknown) => {
        if (active) {
          setModerationError(
            error instanceof Error
              ? error.message
              : "Unable to load the reported post's visibility.",
          );
        }
      })
      .finally(() => {
        if (active) setReportedPostLoading(false);
      });

    return () => {
      active = false;
    };
  }, [userId, selectedReportId, selectedReportPostId, selectedReportType]);

  // Notification deep links continue to open Community Reports only.
  useEffect(() => {
    if (isLoading || deepLinkHandledRef.current) return;

    const reportId = parseReportIdParam(searchParams.get("reportId"));
    if (reportId === null) return;

    deepLinkHandledRef.current = true;

    const targetReport = reports.find((report) => report.id === reportId);

    void Promise.resolve().then(() => {
      setSearchParams({}, { replace: true });

      if (!targetReport) {
        setDeepLinkNotice(`Report #${reportId} is no longer available.`);
        return;
      }

      setActiveReportTab("community");
      setSearchTerm("");
      setTypeFilter("All");
      setStatusFilter("All");
      setSelectedMapReport(null);
      setSelectedReport(targetReport);
      setDeepLinkNotice("");
    });
  }, [isLoading, reports, searchParams, setSearchParams]);

  function retryLoadingReports() {
    setReports([]);
    setErrorMessage(null);
    setIsLoading(true);
    setRetryCount((count) => count + 1);
  }

  function retryLoadingMapReports() {
    setMapReports([]);
    setMapErrorMessage(null);
    setIsMapLoading(true);
    setMapRetryCount((count) => count + 1);
  }

  const filteredReports = useMemo(() => {
    const search = searchTerm.toLowerCase().trim();

    return reports.filter((report) => {
      const matchesSearch = [
        report.reason,
        report.reportedContent,
        report.reporter,
        report.reportedUser,
        report.description,
        report.type,
      ].some((value) => value.toLowerCase().includes(search));

      const matchesType = typeFilter === "All" || report.type === typeFilter;
      const matchesStatus =
        statusFilter === "All" || report.status === statusFilter;

      return matchesSearch && matchesType && matchesStatus;
    });
  }, [reports, searchTerm, typeFilter, statusFilter]);

  const filteredMapReports = useMemo(() => {
    const search = mapSearchTerm.toLowerCase().trim();

    return mapReports.filter((report) => {
      const snapshotText = JSON.stringify(report.targetSnapshot) || "";

      const matchesSearch = [
        String(report.id),
        String(report.targetId),
        report.targetType,
        getMapReportTargetLabel(report),
        report.reason,
        report.description ?? "",
        report.reporterDisplayName ?? "",
        snapshotText,
        report.contextRouteId !== null
          ? `route ${report.contextRouteId}`
          : "",
      ].some((value) => value.toLowerCase().includes(search));

      const matchesType =
        mapTypeFilter === "All" || report.targetType === mapTypeFilter;
      const matchesStatus =
        mapStatusFilter === "All" || report.status === mapStatusFilter;

      return matchesSearch && matchesType && matchesStatus;
    });
  }, [mapReports, mapSearchTerm, mapTypeFilter, mapStatusFilter]);

  const pendingCount = reports.filter(
    (report) => report.status === "Pending",
  ).length;

  const mapPendingCount = mapReports.filter(
    (report) => report.status === "Pending",
  ).length;

  const totalPendingCount = pendingCount + mapPendingCount;
  const activePendingCount =
    activeReportTab === "community" ? pendingCount : mapPendingCount;

  // Community report status updates retain their existing grouped-target behavior.
  async function handleUpdateReportStatus(id: number, status: ReportStatus) {
    if (!userId) {
      setUpdateError("Please sign in to continue.");
      return;
    }

    setIsUpdating(true);
    setUpdateError(null);
    setModerationError(null);
    setModerationNotice(null);

    try {
      const result = await updateAdminReportStatus(userId, id, status);
      const updatedIds = new Set(result.updatedReportIds);

      setReports((currentReports) =>
        currentReports.map((report) =>
          updatedIds.has(report.id) ? { ...report, status } : report,
        ),
      );

      setSelectedReport((currentReport) =>
        currentReport && updatedIds.has(currentReport.id)
          ? { ...currentReport, status }
          : currentReport,
      );

      setUpdateError(null);
      setModerationNotice(
        status === "Reviewed" && result.updatedCount > 1
          ? `Marked ${result.updatedCount} pending reports for this exact target as Reviewed.`
          : `Report #${id} marked ${status.toLowerCase()}.`,
      );
    } catch (error: unknown) {
      setUpdateError(
        error instanceof Error
          ? error.message
          : "Unable to update the report status.",
      );
    } finally {
      setIsUpdating(false);
    }
  }

  async function handleSetReportedPostVisibility(isHidden: boolean) {
    if (!userId || !selectedReport?.postId) {
      setModerationError("The reported post is unavailable.");
      return;
    }

    if (
      reportedPostState?.reportId !== selectedReport.id ||
      reportedPostState.postId !== selectedReport.postId
    ) {
      setModerationError(
        "The post's current visibility has not been loaded yet.",
      );
      return;
    }

    setIsModeratingPost(true);
    setModerationError(null);
    setModerationNotice(null);

    try {
      await setAdminPostVisibility(
        userId,
        selectedReport.postId,
        isHidden,
        "reports_management",
      );

      setReportedPostState({
        reportId: selectedReport.id,
        postId: selectedReport.postId,
        isHidden,
      });

      setModerationNotice(
        isHidden
          ? "The reported post has been hidden. Its report status was not changed."
          : "The reported post has been restored. Its report status was not changed.",
      );
    } catch (error: unknown) {
      setModerationError(
        error instanceof Error
          ? error.message
          : "Unable to update the reported post's visibility.",
      );
    } finally {
      setIsModeratingPost(false);
    }
  }

  async function handleDeleteReportedPost() {
    if (!userId || !selectedReport?.postId) {
      setModerationError("The reported post is unavailable.");
      return;
    }

    setIsModeratingPost(true);
    setModerationError(null);
    setModerationNotice(null);

    try {
      await deleteAdminCommunityPost(userId, selectedReport.postId);
      setReportedPostDeleted(true);
      setReportedPostState(null);
      setShowDeletePostConfirmation(false);
      setModerationNotice(
        "The reported post was permanently deleted. The report status was not changed.",
      );
    } catch (error: unknown) {
      setModerationError(
        error instanceof Error
          ? error.message
          : "Unable to permanently delete the reported post.",
      );
    } finally {
      setIsModeratingPost(false);
    }
  }

  async function handleApplyReportedUserRestriction() {
    if (!userId || !selectedReport?.reportedUserId) {
      setModerationError("The reported user account is unavailable.");
      return;
    }

    const requiresReason =
      restrictionAction === "mute" ||
      restrictionAction === "ban_temporary" ||
      restrictionAction === "ban_permanent";

    if (requiresReason && !restrictionReason.trim()) {
      setModerationError("Enter a reason for this moderation action.");
      return;
    }

    const durationSeconds =
      restrictionAction === "mute"
        ? restrictionDuration === "indefinite"
          ? null
          : Number(restrictionDuration)
        : restrictionAction === "ban_temporary"
          ? Number(restrictionDuration)
          : null;

    const payload: AdminUserRestrictionPayload = {
      action: restrictionAction,
      durationSeconds,
      ...(restrictionReason.trim()
        ? { reason: restrictionReason.trim() }
        : {}),
    };

    setIsApplyingRestriction(true);
    setModerationError(null);
    setModerationNotice(null);

    try {
      await applyAdminUserRestriction(
        userId,
        selectedReport.reportedUserId,
        payload,
      );

      const actionLabels: Record<
        AdminUserRestrictionPayload["action"],
        string
      > = {
        mute: "muted",
        unmute: "unmuted",
        ban_temporary: "temporarily banned",
        ban_permanent: "permanently banned",
        unban: "unbanned",
      };

      setModerationNotice(
        `The reported user has been ${actionLabels[restrictionAction]}. The report status was not changed.`,
      );
      setRestrictionReason("");
    } catch (error: unknown) {
      setModerationError(
        error instanceof Error
          ? error.message
          : "Unable to apply the user moderation action.",
      );
    } finally {
      setIsApplyingRestriction(false);
    }
  }

  // Map Report target actions and status updates are report-specific. They
  // never use the Community Reports grouped status endpoint.
  function openMapReportDetails(report: AdminMapReportRecord) {
    setSelectedReport(null);
    setSelectedMapReport(report);
    setMapAdminNote("");
    setMapUpdateError(null);
    setMapUpdateNotice(null);
    setMapTargetManagement(null);
    setMapTargetManagementError(null);
  }

  function closeMapReportDetails() {
    if (isUpdatingMapReport || isApplyingMapTargetAction) return;

    setSelectedMapReport(null);
    setMapAdminNote("");
    setMapUpdateError(null);
    setMapUpdateNotice(null);
    setMapTargetManagement(null);
    setMapTargetManagementError(null);
  }

  async function handleApplyMapReportTargetAction() {
    if (!userId || !selectedMapReport) {
      setMapUpdateError("The selected Map Report is unavailable.");
      return;
    }

    if (
      selectedMapReport.status !== "Pending" ||
      !mapTargetManagement ||
      mapTargetManagement.reportId !== selectedMapReport.id ||
      mapTargetManagement.reportStatus !== "Pending"
    ) {
      setMapUpdateError(
        "The current target-management state is not ready. Refresh the report details and try again.",
      );
      return;
    }

    const action: AdminMapReportTargetAction | null =
      mapTargetManagement.availableAction;

    if (action !== "archive" && action !== "reinstate") {
      setMapUpdateError(
        "No Archive or Re-instate action is currently available for this target.",
      );
      return;
    }

    const normalizedNote = mapAdminNote.trim();
    if (!normalizedNote) {
      setMapUpdateError(
        "Enter an administrator note before archiving or reinstating the reported target.",
      );
      return;
    }

    if (normalizedNote.length > 2000) {
      setMapUpdateError(
        "The administrator note must not exceed 2000 characters.",
      );
      return;
    }

    const reportId = selectedMapReport.id;
    setIsApplyingMapTargetAction(true);
    setMapUpdateError(null);
    setMapUpdateNotice(null);
    setMapTargetManagementError(null);

    try {
      const result = await applyAdminMapReportTargetAction(
        userId,
        reportId,
        action,
        normalizedNote,
      );

      // The target action, note, audit entry, and notifications have already
      // committed. It does not change this Map Report's Pending status.
      setMapAdminNote("");
      const actionLabel = action === "archive" ? "archived" : "re-instated";
      const recipientLabel =
        result.notificationRecipientCount === 1 ? "reporter" : "reporters";
      setMapUpdateNotice(
        `The reported target was ${actionLabel}. ${result.notificationRecipientCount} eligible ${recipientLabel} notified. The Map Report remains Pending until you Confirm or Dismiss it.`,
      );

      try {
        const refreshedState = await getAdminMapReportTargetManagementState(
          userId,
          reportId,
        );
        setMapTargetManagement(refreshedState);
      } catch {
        // Do not leave a stale Archive/Re-instate button visible after a
        // successful action if the state refresh temporarily fails.
        setMapTargetManagement(null);
        setMapTargetManagementError(
          "The target action succeeded, but its current state and history could not be refreshed. Close and reopen this report to reload them.",
        );
      }
    } catch (error: unknown) {
      setMapUpdateError(
        error instanceof Error
          ? error.message
          : "Unable to apply the target action.",
      );
    } finally {
      setIsApplyingMapTargetAction(false);
    }
  }

  async function handleUpdateMapReportStatus(
    status: Exclude<AdminMapReportStatus, "Pending">,
  ) {
    if (!userId || !selectedMapReport) {
      setMapUpdateError("The selected Map Report is unavailable.");
      return;
    }

    if (selectedMapReport.status !== "Pending") {
      setMapUpdateError("Only pending Map Reports can be updated.");
      return;
    }

    if (
      status === "Reviewed" &&
      (
        !mapTargetManagement ||
        mapTargetManagement.reportId !== selectedMapReport.id ||
        mapTargetManagement.reportStatus !== "Pending" ||
        !mapTargetManagement.canConfirm
      )
    ) {
      setMapUpdateError(
        "This Map Report can only be confirmed after a successful Archive or Re-instate action has been recorded for this exact report.",
      );
      return;
    }

    const normalizedNote = mapAdminNote.trim();

    if (normalizedNote.length > 2000) {
      setMapUpdateError(
        "The administrator note must not exceed 2000 characters.",
      );
      return;
    }

    if (status === "Dismissed" && !normalizedNote) {
      setMapUpdateError(
        "Enter an administrator note before dismissing this Map Report.",
      );
      return;
    }

    const reportId = selectedMapReport.id;
    const savedAdminNote = status === "Dismissed" ? normalizedNote : null;

    setIsUpdatingMapReport(true);
    setMapUpdateError(null);
    setMapUpdateNotice(null);

    try {
      await updateAdminMapReportStatus(
        userId,
        reportId,
        status,
        savedAdminNote,
      );

      const optimisticallyUpdatedReport: AdminMapReportRecord = {
        ...selectedMapReport,
        status,
        adminNote: savedAdminNote,
      };

      setMapReports((currentReports) =>
        currentReports.map((report) =>
          report.id === reportId ? optimisticallyUpdatedReport : report,
        ),
      );
      setSelectedMapReport(optimisticallyUpdatedReport);
      setMapTargetManagement((currentState) =>
        currentState?.reportId === reportId
          ? {
              ...currentState,
              reportStatus: status,
              availableAction: null,
              canConfirm: false,
            }
          : currentState,
      );
      setMapAdminNote("");
      setMapUpdateNotice(
        status === "Reviewed"
          ? `Map Report #${reportId} confirmed.`
          : `Map Report #${reportId} dismissed.`,
      );

      // Refresh reviewer identity, timestamp, and the persisted report note.
      try {
        const refreshedReports = await getAdminMapReports(userId);
        setMapReports(refreshedReports);

        const refreshedSelectedReport = refreshedReports.find(
          (report) => report.id === reportId,
        );

        if (refreshedSelectedReport) {
          setSelectedMapReport((currentReport) =>
            currentReport?.id === reportId
              ? refreshedSelectedReport
              : currentReport,
          );
        }
      } catch {
        setMapUpdateNotice(
          status === "Reviewed"
            ? `Map Report #${reportId} was confirmed successfully. Reviewer metadata could not be refreshed.`
            : `Map Report #${reportId} was dismissed successfully. Reviewer metadata could not be refreshed.`,
        );
      }
    } catch (error: unknown) {
      setMapUpdateError(
        error instanceof Error
          ? error.message
          : "Unable to update the Map Report.",
      );
    } finally {
      setIsUpdatingMapReport(false);
    }
  }

  function openReportDetails(report: AdminReportRecord) {
    setSelectedMapReport(null);
    setSelectedReport(report);
    setUpdateError(null);
    setModerationError(null);
    setModerationNotice(null);
    setShowDeletePostConfirmation(false);
    setRestrictionAction("mute");
    setRestrictionDuration("86400");
    setRestrictionReason("");
  }

  function closeReportDetails() {
    setSelectedReport(null);
    setUpdateError(null);
    setModerationError(null);
    setModerationNotice(null);
    setShowDeletePostConfirmation(false);
  }

  function handleReportTabChange(tab: ReportTab) {
    if (isUpdating || isUpdatingMapReport || isApplyingMapTargetAction) return;

    setActiveReportTab(tab);
    setSelectedReport(null);
    setSelectedMapReport(null);
    setUpdateError(null);
    setModerationError(null);
    setModerationNotice(null);
    setMapUpdateError(null);
    setMapUpdateNotice(null);
  }

  return (
    <div className="min-h-screen bg-[#F4F8FC] text-slate-800">
      {/* Mobile sidebar overlay */}
      {sidebarOpen && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
        />
      )}

      {/* Sidebar: same design as the dashboard */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[250px] flex-col bg-[#102E4D] text-white transition-transform duration-200 md:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-[105px] items-center border-b border-white/10 px-7">
          <div>
            <img
              src={qrouteWhiteLogo}
              alt="QRoute Logo"
              className="h-auto w-[150px] object-contain"
            />
            <p className="mt-0.5 text-xs tracking-wide text-blue-200">
              ADMINISTRATION
            </p>
          </div>
        </div>

        <div className="px-5 pt-8">
          <p className="mb-3 px-3 text-[11px] font-semibold uppercase tracking-[2px] text-slate-400">
            Main Menu
          </p>

          <nav className="space-y-1.5">
            {navigationItems.map((item) => {
              const Icon = item.icon;
              const active = item.label === "Reports";
              const destination = getAdminNavigationDestination(item.label);

              return (
                <button
                  key={item.label}
                  type="button"
                  disabled={!destination}
                  title={
                    destination
                      ? undefined
                      : `${item.label} is unavailable in the current system.`
                  }
                  onClick={() => {
                    setSidebarOpen(false);
                    if (destination) navigate(destination);
                  }}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm transition ${
                    active
                      ? "bg-[#CFD5DB] font-semibold text-[#102E4D]"
                      : destination
                        ? "text-slate-200 hover:bg-white/10 hover:text-white"
                        : "cursor-not-allowed text-slate-400"
                  }`}
                >
                  <Icon size={19} strokeWidth={1.8} />
                  <span>{item.label}</span>

                  {!destination && (
                    <span className="ml-auto text-[10px]">Unavailable</span>
                  )}

                  {destination &&
                    item.label === "Reports" &&
                    totalPendingCount > 0 && (
                      <span className="ml-auto rounded-full bg-orange-500 px-2 py-0.5 text-[10px] font-bold text-white">
                        {totalPendingCount}
                      </span>
                    )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto p-5">
          <div className="mb-4 rounded-xl border border-white/10 bg-white/5 p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-200 text-[#102E4D]">
                <Users size={20} />
              </div>
              <div>
                <p className="text-sm font-semibold">Admin Panel</p>
                <p className="text-xs text-slate-300">System management</p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate("/admin/base")}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 px-4 py-3 text-sm font-medium transition hover:bg-white/10"
          >
            <MapPinned size={17} />
            Preview of the System
          </button>

          {logoutError && (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
            >
              {logoutError}
            </p>
          )}

          <button
            type="button"
            disabled={isLoggingOut}
            onClick={() => void handleLogout()}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm font-medium text-red-300 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <LogOut size={17} />
            {isLoggingOut ? "Signing Out..." : "Sign Out"}
          </button>
        </div>
      </aside>

      {/* Main page */}
      <main className="min-h-screen md:ml-[250px]">
        {/* Header: same dimensions and style as the dashboard */}
        <header className="sticky top-0 z-20 flex min-h-[86px] items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur sm:px-8 lg:px-10">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#102E4D] text-white md:hidden"
            >
              <Menu size={21} />
            </button>

            <div>
              <h2 className="text-xl font-bold tracking-tight text-[#102E4D] sm:text-2xl">
                Reports
              </h2>
              <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                View and manage QRoute reports
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-5">
            <AdminNotificationBell adminUserId={userId ?? ""} />
            <div className="hidden h-9 w-px bg-slate-200 sm:block" />

            <div className="flex items-center gap-2.5">
              <AccountAvatar
                account={account}
                className="h-10 w-10 bg-[#DCE9F7] font-bold text-[#102E4D]"
                iconSize={20}
              />
              <div className="hidden text-left sm:block">
                <p className="text-sm font-semibold text-slate-800">
                  {adminDisplayName}
                </p>
                <p
                  className="max-w-[180px] truncate text-xs text-slate-500"
                  title={adminEmail}
                >
                  {adminEmail}
                </p>
              </div>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] p-5 sm:p-8 lg:p-10">
          {deepLinkNotice && (
            <p
              role="status"
              className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
            >
              {deepLinkNotice}
            </p>
          )}

          {/* Page heading */}
          <section className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="mt-3 text-2xl font-bold text-slate-900 sm:text-3xl">
                Report Management
              </h3>
              <p className="mt-2 text-sm text-slate-500">
                {activeReportTab === "community"
                  ? "Review reported posts, comments, and users in the QRoute community."
                  : "Review reports submitted about QRoute routes, stops, and terminals."}
              </p>
            </div>

            <div className="flex w-fit items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                <Flag size={20} />
              </div>
              <div>
                <p className="text-xs text-slate-500">Pending Reports</p>
                <p className="text-xl font-bold text-[#102E4D]">
                  {activePendingCount}
                </p>
              </div>
            </div>
          </section>

          {/* Separate Community and Map Reports tabs */}
          <section
            className="mb-6 flex flex-wrap gap-2"
            aria-label="Report categories"
          >
            <button
              type="button"
              aria-pressed={activeReportTab === "community"}
              disabled={isUpdating || isUpdatingMapReport || isApplyingMapTargetAction}
              onClick={() => handleReportTabChange("community")}
              className={`inline-flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                activeReportTab === "community"
                  ? "border-[#102E4D] bg-[#102E4D] text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
              }`}
            >
              <Users size={17} />
              Community Reports
              {pendingCount > 0 && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    activeReportTab === "community"
                      ? "bg-white/20 text-white"
                      : "bg-orange-100 text-orange-700"
                  }`}
                >
                  {pendingCount}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-pressed={activeReportTab === "map"}
              disabled={isUpdating || isUpdatingMapReport || isApplyingMapTargetAction}
              onClick={() => handleReportTabChange("map")}
              className={`inline-flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                activeReportTab === "map"
                  ? "border-[#102E4D] bg-[#102E4D] text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
              }`}
            >
              <MapPinned size={17} />
              Map Reports
              {mapPendingCount > 0 && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    activeReportTab === "map"
                      ? "bg-white/20 text-white"
                      : "bg-orange-100 text-orange-700"
                  }`}
                >
                  {mapPendingCount}
                </span>
              )}
            </button>
          </section>

          {activeReportTab === "community" ? (
            <>
              {/* Community Reports search and status dropdown */}
              <section className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 shadow-sm transition focus-within:border-[#102E4D] focus-within:ring-2 focus-within:ring-blue-100">
                  <Search size={18} className="shrink-0 text-slate-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    placeholder="Search user or content"
                    aria-label="Search users or reported content"
                    className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchTerm("")}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X size={17} />
                    </button>
                  )}
                </div>

                <div className="relative sm:w-[170px]">
                  <select
                    value={statusFilter}
                    onChange={(event) => setStatusFilter(event.target.value)}
                    aria-label="Filter reports by status"
                    className="h-12 w-full appearance-none rounded-xl border border-slate-200 bg-white px-4 pr-10 text-sm shadow-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
                  >
                    <option value="All">All Statuses</option>
                    <option value="Pending">Pending</option>
                    <option value="Reviewed">Reviewed</option>
                    <option value="Dismissed">Dismissed</option>
                  </select>
                  <ChevronDown
                    size={16}
                    className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-500"
                  />
                </div>
              </section>

              {/* Community Report type filters */}
              <section className="mb-7 flex flex-wrap gap-2.5">
                {["All", "Post", "Comment", "User"].map((type) => {
                  const active = typeFilter === type;

                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setTypeFilter(type)}
                      className={`min-w-[70px] rounded-full border px-5 py-2.5 text-sm font-medium shadow-sm transition ${
                        active
                          ? "border-[#102E4D] bg-[#102E4D] text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
                      }`}
                    >
                      {type}
                    </button>
                  );
                })}
              </section>

              {/* Community Reports table */}
              <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_3px_14px_rgba(15,23,42,0.035)]">
                <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div>
                    <h4 className="font-bold text-slate-900">Reports</h4>
                    <p className="mt-1 text-xs text-slate-500">
                      Review and manage community reports.
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-500">
                    {filteredReports.length}{" "}
                    {filteredReports.length === 1 ? "report" : "reports"} found
                  </span>
                </div>

                <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-[850px] border-collapse text-left text-sm">
                    <thead className="bg-[#DFEAF4] text-xs text-slate-700">
                      <tr>
                        <th className="px-4 py-4 font-semibold">Type</th>
                        <th className="px-4 py-4 font-semibold">Reason</th>
                        <th className="px-4 py-4 font-semibold">
                          Reported Content
                        </th>
                        <th className="px-4 py-4 font-semibold">Date</th>
                        <th className="px-4 py-4 font-semibold">Status</th>
                        <th className="px-4 py-4 text-center font-semibold">
                          Action
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                      {filteredReports.map((report) => (
                        <tr
                          key={report.id}
                          className="transition hover:bg-[#F8FAFD]"
                        >
                          <td className="px-4 py-4">
                            <span
                              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                                report.type === "Post"
                                  ? "bg-blue-50 text-blue-700"
                                  : "bg-purple-50 text-purple-700"
                              }`}
                            >
                              {report.type}
                            </span>
                          </td>

                          <td className="max-w-[190px] px-4 py-4 font-medium text-slate-700">
                            {report.reason}
                          </td>

                          <td className="max-w-[230px] px-4 py-4">
                            <p
                              title={report.reportedContent}
                              className="truncate text-slate-600"
                            >
                              {report.reportedContent}
                            </p>
                          </td>

                          <td className="whitespace-nowrap px-4 py-4 text-slate-500">
                            {report.date}
                          </td>

                          <td className="px-4 py-4">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${getStatusStyle(report.status)}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  report.status === "Pending"
                                    ? "bg-orange-500"
                                    : report.status === "Reviewed"
                                      ? "bg-green-500"
                                      : "bg-slate-400"
                                }`}
                              />
                              {report.status}
                            </span>
                          </td>

                          <td className="px-4 py-4">
                            <div className="flex items-center justify-center">
                              <button
                                type="button"
                                onClick={() => openReportDetails(report)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:border-[#102E4D] hover:bg-blue-50 hover:text-[#102E4D]"
                              >
                                <Eye size={14} />
                                Review
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}

                      {filteredReports.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-6 py-16 text-center">
                            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                              <Search size={22} />
                            </div>
                            <p className="mt-3 font-semibold text-slate-700">
                              {isLoading
                                ? "Loading reports..."
                                : errorMessage
                                  ? "Reports could not be loaded"
                                  : reports.length === 0
                                    ? "No reports are available"
                                    : "No reports found"}
                            </p>
                            <p className="mt-1 text-sm text-slate-500">
                              {errorMessage ??
                                (isLoading
                                  ? "Loading report records from the server."
                                  : reports.length === 0
                                    ? "The reports service returned no reports."
                                    : "Try another search term or change your filters.")}
                            </p>

                            {errorMessage ? (
                              <button
                                type="button"
                                onClick={retryLoadingReports}
                                className="mt-4 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white"
                              >
                                Retry
                              </button>
                            ) : (
                              (searchTerm ||
                                typeFilter !== "All" ||
                                statusFilter !== "All") && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSearchTerm("");
                                    setTypeFilter("All");
                                    setStatusFilter("All");
                                  }}
                                  className="mt-4 text-sm font-semibold text-[#102E4D] underline underline-offset-4"
                                >
                                  Clear filters
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="border-t border-slate-100 px-5 py-4 sm:px-6">
                  <p className="text-xs text-slate-400">QRoute Reports</p>
                </div>
              </section>
            </>
          ) : (
            <>
              {/* Map Reports search and status filters */}
              <section className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 shadow-sm transition focus-within:border-[#102E4D] focus-within:ring-2 focus-within:ring-blue-100">
                  <Search size={18} className="shrink-0 text-slate-400" />
                  <input
                    type="text"
                    value={mapSearchTerm}
                    onChange={(event) => setMapSearchTerm(event.target.value)}
                    placeholder="Search report ID, target, reason, or description"
                    aria-label="Search Map Reports"
                    className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
                  />
                  {mapSearchTerm && (
                    <button
                      type="button"
                      aria-label="Clear Map Reports search"
                      onClick={() => setMapSearchTerm("")}
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X size={17} />
                    </button>
                  )}
                </div>

                <div className="relative sm:w-[180px]">
                  <select
                    value={mapStatusFilter}
                    onChange={(event) =>
                      setMapStatusFilter(
                        event.target.value as "All" | AdminMapReportStatus,
                      )
                    }
                    aria-label="Filter Map Reports by status"
                    className="h-12 w-full appearance-none rounded-xl border border-slate-200 bg-white px-4 pr-10 text-sm shadow-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
                  >
                    <option value="All">All Statuses</option>
                    <option value="Pending">Pending</option>
                    <option value="Reviewed">Reviewed</option>
                    <option value="Dismissed">Dismissed</option>
                  </select>
                  <ChevronDown
                    size={16}
                    className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-500"
                  />
                </div>
              </section>

              {/* Map Report target filters */}
              <section className="mb-7 flex flex-wrap gap-2.5">
                {(["All", "route", "stop", "terminal"] as const).map(
                  (type) => {
                    const active = mapTypeFilter === type;
                    const labels: Record<
                      "All" | AdminMapReportTargetType,
                      string
                    > = {
                      All: "All",
                      route: "Routes",
                      stop: "Stops",
                      terminal: "Terminals",
                    };

                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setMapTypeFilter(type)}
                        className={`min-w-[70px] rounded-full border px-5 py-2.5 text-sm font-medium shadow-sm transition ${
                          active
                            ? "border-[#102E4D] bg-[#102E4D] text-white"
                            : "border-slate-200 bg-white text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
                        }`}
                      >
                        {labels[type]}
                      </button>
                    );
                  },
                )}
              </section>

              {/* Map Reports table */}
              <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_3px_14px_rgba(15,23,42,0.035)]">
                <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                  <div>
                    <h4 className="font-bold text-slate-900">Map Reports</h4>
                    <p className="mt-1 text-xs text-slate-500">
                      Review reports submitted about routes, stops, and terminals.
                    </p>
                  </div>
                  <span className="text-xs font-medium text-slate-500">
                    {filteredMapReports.length}{" "}
                    {filteredMapReports.length === 1 ? "report" : "reports"} found
                  </span>
                </div>

                <div className="w-full overflow-x-auto">
                  <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
                    <thead className="bg-[#DFEAF4] text-xs text-slate-700">
                      <tr>
                        <th className="px-4 py-4 font-semibold">Report ID</th>
                        <th className="px-4 py-4 font-semibold">Target</th>
                        <th className="px-4 py-4 font-semibold">Reason</th>
                        <th className="px-4 py-4 font-semibold">Reporter</th>
                        <th className="px-4 py-4 font-semibold">
                          Date Submitted
                        </th>
                        <th className="px-4 py-4 font-semibold">Status</th>
                        <th className="px-4 py-4 text-center font-semibold">
                          Action
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100">
                      {filteredMapReports.map((report) => (
                        <tr
                          key={report.id}
                          className="transition hover:bg-[#F8FAFD]"
                        >
                          <td className="whitespace-nowrap px-4 py-4 font-semibold text-[#102E4D]">
                            #{report.id}
                          </td>
                          <td className="max-w-[230px] px-4 py-4">
                            <p className="truncate font-medium text-slate-700">
                              {getMapReportTargetLabel(report)}
                            </p>
                            <p className="mt-1 text-xs capitalize text-slate-400">
                              {report.targetType} report
                            </p>
                          </td>
                          <td className="max-w-[190px] px-4 py-4">
                            <p className="truncate text-slate-600">
                              {formatMapReportReason(report.reason)}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 text-slate-500">
                            {formatMapReportReporter(report.reporterDisplayName)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-4 text-slate-500">
                            {formatMapReportDate(report.createdAt)}
                          </td>
                          <td className="px-4 py-4">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${getStatusStyle(report.status)}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  report.status === "Pending"
                                    ? "bg-orange-500"
                                    : report.status === "Reviewed"
                                      ? "bg-green-500"
                                      : "bg-slate-400"
                                }`}
                              />
                              {report.status}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            <div className="flex items-center justify-center">
                              <button
                                type="button"
                                onClick={() => openMapReportDetails(report)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600 transition hover:border-[#102E4D] hover:bg-blue-50 hover:text-[#102E4D]"
                              >
                                <Eye size={14} />
                                Review
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}

                      {filteredMapReports.length === 0 && (
                        <tr>
                          <td colSpan={7} className="px-6 py-16 text-center">
                            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                              <Search size={22} />
                            </div>
                            <p className="mt-3 font-semibold text-slate-700">
                              {isMapLoading
                                ? "Loading Map Reports..."
                                : mapErrorMessage
                                  ? "Map Reports could not be loaded"
                                  : mapReports.length === 0
                                    ? "No Map Reports are available"
                                    : "No Map Reports found"}
                            </p>
                            <p className="mt-1 text-sm text-slate-500">
                              {mapErrorMessage ??
                                (isMapLoading
                                  ? "Loading Map Report records from the server."
                                  : mapReports.length === 0
                                    ? "The Map Reports service returned no reports."
                                    : "Try another search term or change your filters.")}
                            </p>

                            {mapErrorMessage ? (
                              <button
                                type="button"
                                onClick={retryLoadingMapReports}
                                className="mt-4 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white"
                              >
                                Retry
                              </button>
                            ) : (
                              (mapSearchTerm ||
                                mapTypeFilter !== "All" ||
                                mapStatusFilter !== "All") && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMapSearchTerm("");
                                    setMapTypeFilter("All");
                                    setMapStatusFilter("All");
                                  }}
                                  className="mt-4 text-sm font-semibold text-[#102E4D] underline underline-offset-4"
                                >
                                  Clear filters
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="border-t border-slate-100 px-5 py-4 sm:px-6">
                  <p className="text-xs text-slate-400">QRoute Map Reports</p>
                </div>
              </section>
            </>
          )}
        </div>
      </main>

      {/* Community Report review modal. Existing community moderation workflow is retained. */}
      {activeReportTab === "community" && selectedReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={closeReportDetails}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-modal-title"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="report-modal-title"
                  className="text-xl font-bold text-[#102E4D]"
                >
                  Review Report
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Review the details before deciding on the report.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close report details"
                onClick={closeReportDetails}
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              >
                <X size={20} />
              </button>
            </div>

            <div className="mt-6 space-y-4">
              <div className="flex items-center gap-3 rounded-xl bg-orange-50 p-4">
                <AlertTriangle
                  size={22}
                  className="shrink-0 text-orange-600"
                />
                <div>
                  <p className="font-semibold text-slate-800">
                    {selectedReport.reason}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Report target: {selectedReport.type}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Reported content
                </p>
                <p className="mt-1 font-semibold text-slate-800">
                  {selectedReport.reportedContent}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl bg-[#F4F8FC] p-4">
                  <p className="text-xs text-slate-500">Reported user</p>
                  <p className="mt-1 font-semibold text-[#102E4D]">
                    {selectedReport.reportedUser}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F8FC] p-4">
                  <p className="text-xs text-slate-500">Reporter ID</p>
                  <p className="mt-1 font-semibold text-[#102E4D]">
                    {selectedReport.reporter}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F8FC] p-4">
                  <p className="text-xs text-slate-500">Date submitted</p>
                  <p className="mt-1 font-semibold text-[#102E4D]">
                    {selectedReport.date}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F8FC] p-4">
                  <p className="text-xs text-slate-500">Current status</p>
                  <p className="mt-1 font-semibold text-[#102E4D]">
                    {selectedReport.status}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Report details
                </p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                  {selectedReport.description}
                </p>
              </div>
            </div>

            {selectedReport.type === "Post" && (
              <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h4 className="font-semibold text-[#102E4D]">
                      Post moderation
                    </h4>
                    <p className="mt-1 text-xs text-slate-500">
                      These actions affect the reported post, not the report's review status.
                    </p>
                  </div>

                  {reportedPostLoading ? (
                    <span className="text-xs text-slate-500">
                      Loading post state...
                    </span>
                  ) : reportedPostDeleted ? (
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                      Permanently deleted
                    </span>
                  ) : reportedPostState?.reportId === selectedReport.id ? (
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                        reportedPostState.isHidden
                          ? "bg-amber-50 text-amber-800"
                          : "bg-green-50 text-green-700"
                      }`}
                    >
                      {reportedPostState.isHidden ? "Hidden" : "Visible"}
                    </span>
                  ) : null}
                </div>

                {!selectedReport.postId && (
                  <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    This report does not contain a usable post ID, so the reported post cannot be moderated from this record.
                  </p>
                )}

                {!reportedPostDeleted && selectedReport.postId && (
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        isModeratingPost ||
                        reportedPostLoading ||
                        !reportedPostState ||
                        reportedPostState.reportId !== selectedReport.id ||
                        reportedPostState.isHidden
                      }
                      onClick={() => void handleSetReportedPostVisibility(true)}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Hide post
                    </button>

                    <button
                      type="button"
                      disabled={
                        isModeratingPost ||
                        reportedPostLoading ||
                        !reportedPostState ||
                        reportedPostState.reportId !== selectedReport.id ||
                        !reportedPostState.isHidden
                      }
                      onClick={() => void handleSetReportedPostVisibility(false)}
                      className="rounded-lg border border-green-200 bg-green-50 px-3.5 py-2 text-sm font-semibold text-green-800 transition hover:bg-green-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Restore post
                    </button>

                    {!showDeletePostConfirmation ? (
                      <button
                        type="button"
                        disabled={
                          isModeratingPost ||
                          reportedPostLoading ||
                          !reportedPostState
                        }
                        onClick={() => setShowDeletePostConfirmation(true)}
                        className="rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Permanently delete post
                      </button>
                    ) : (
                      <div className="w-full rounded-lg border border-red-200 bg-red-50 p-3">
                        <p className="text-sm font-semibold text-red-800">
                          Permanently delete this post?
                        </p>
                        <p className="mt-1 text-xs leading-5 text-red-700">
                          This cannot be undone. The report will not automatically be marked Reviewed.
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={isModeratingPost}
                            onClick={() => void handleDeleteReportedPost()}
                            className="rounded-lg bg-red-700 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                          >
                            {isModeratingPost
                              ? "Deleting..."
                              : "Confirm permanent deletion"}
                          </button>
                          <button
                            type="button"
                            disabled={isModeratingPost}
                            onClick={() => setShowDeletePostConfirmation(false)}
                            className="rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {selectedReport.type === "User" && (
              <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <h4 className="font-semibold text-[#102E4D]">
                    User moderation
                  </h4>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Uses the same restriction system as User Management. Applying a restriction does not change this report's status.
                  </p>
                </div>

                {!selectedReport.reportedUserId ? (
                  <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    The report does not contain a valid reported-user ID, so no restriction can be applied from this record.
                  </p>
                ) : (
                  <div className="mt-4 space-y-3">
                    <div>
                      <label
                        htmlFor="reported-user-action"
                        className="mb-1.5 block text-xs font-semibold text-slate-600"
                      >
                        Moderation action
                      </label>
                      <select
                        id="reported-user-action"
                        value={restrictionAction}
                        onChange={(event) =>
                          setRestrictionAction(
                            event.target.value as AdminUserRestrictionPayload["action"],
                          )
                        }
                        disabled={isApplyingRestriction}
                        className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
                      >
                        <option value="mute">Mute user</option>
                        <option value="unmute">Remove mute</option>
                        <option value="ban_temporary">Temporary ban</option>
                        <option value="ban_permanent">Permanent ban</option>
                        <option value="unban">Remove ban</option>
                      </select>
                    </div>

                    {(restrictionAction === "mute" ||
                      restrictionAction === "ban_temporary") && (
                      <div>
                        <label
                          htmlFor="reported-user-duration"
                          className="mb-1.5 block text-xs font-semibold text-slate-600"
                        >
                          {restrictionAction === "mute"
                            ? "Mute duration"
                            : "Temporary ban duration"}
                        </label>
                        <select
                          id="reported-user-duration"
                          value={
                            restrictionDuration === "indefinite" &&
                            restrictionAction === "ban_temporary"
                              ? "86400"
                              : restrictionDuration
                          }
                          onChange={(event) =>
                            setRestrictionDuration(event.target.value)
                          }
                          disabled={isApplyingRestriction}
                          className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
                        >
                          {restrictionAction === "mute" && (
                            <option value="indefinite">Indefinite</option>
                          )}
                          <option value="3600">1 hour</option>
                          <option value="86400">24 hours</option>
                          <option value="604800">7 days</option>
                          <option value="2592000">30 days</option>
                        </select>
                      </div>
                    )}

                    {(restrictionAction === "mute" ||
                      restrictionAction === "ban_temporary" ||
                      restrictionAction === "ban_permanent") && (
                      <div>
                        <label
                          htmlFor="reported-user-reason"
                          className="mb-1.5 block text-xs font-semibold text-slate-600"
                        >
                          Moderation reason <span className="text-red-600">*</span>
                        </label>
                        <textarea
                          id="reported-user-reason"
                          value={restrictionReason}
                          onChange={(event) =>
                            setRestrictionReason(event.target.value)
                          }
                          maxLength={1000}
                          rows={3}
                          disabled={isApplyingRestriction}
                          placeholder="Explain why this restriction is being applied."
                          className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                        />
                        <p className="mt-1 text-right text-[11px] text-slate-400">
                          {restrictionReason.length}/1000 characters
                        </p>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleApplyReportedUserRestriction()}
                      disabled={
                        isApplyingRestriction ||
                        ((restrictionAction === "mute" ||
                          restrictionAction === "ban_temporary" ||
                          restrictionAction === "ban_permanent") &&
                          !restrictionReason.trim())
                      }
                      className="inline-flex items-center justify-center rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isApplyingRestriction
                        ? "Applying..."
                        : "Apply user action"}
                    </button>
                  </div>
                )}
              </section>
            )}

            {selectedReport.type === "Comment" && (
              <section className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h4 className="font-semibold text-[#102E4D]">
                  Comment moderation
                </h4>
                <p className="mt-1 text-sm leading-5 text-slate-600">
                  Hide and delete actions are not available for comments yet. You can still dismiss or mark this report Reviewed independently.
                </p>
              </section>
            )}

            {(moderationError || moderationNotice) && (
              <div
                className={`mt-4 rounded-lg px-4 py-3 text-sm ${
                  moderationError
                    ? "border border-red-200 bg-red-50 text-red-800"
                    : "border border-green-200 bg-green-50 text-green-800"
                }`}
              >
                {moderationError ?? moderationNotice}
              </div>
            )}

            {updateError && (
              <p
                role="alert"
                className="mt-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                {updateError}
              </p>
            )}

            {selectedReport.status === "Pending" && (
              <p className="mt-5 text-xs leading-5 text-slate-500">
                Mark Reviewed updates every pending report for this exact reported target. Dismiss affects only this report. Neither action changes the underlying post or user moderation state.
              </p>
            )}

            <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={closeReportDetails}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
              >
                Close
              </button>

              {selectedReport.status === "Pending" && (
                <>
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() =>
                      void handleUpdateReportStatus(
                        selectedReport.id,
                        "Dismissed",
                      )
                    }
                    className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50"
                  >
                    Dismiss
                  </button>

                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() =>
                      void handleUpdateReportStatus(
                        selectedReport.id,
                        "Reviewed",
                      )
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:opacity-50"
                  >
                    <CheckCircle2 size={16} />
                    Mark Reviewed
                  </button>
                </>
              )}

              {selectedReport.status !== "Pending" && (
                <div className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-600">
                  {selectedReport.status === "Reviewed" ? (
                    <CheckCircle2 size={16} />
                  ) : (
                    <Clock size={16} />
                  )}
                  {selectedReport.status}
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Independent Map Report review modal */}
      {activeReportTab === "map" && selectedMapReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={closeMapReportDetails}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="map-report-modal-title"
            onClick={(event) => event.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="map-report-modal-title"
                  className="text-xl font-bold text-[#102E4D]"
                >
                  Map Report #{selectedMapReport.id}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Review the reported map information and submission details.
                </p>
              </div>

              <button
                type="button"
                aria-label="Close Map Report details"
                disabled={isUpdatingMapReport || isApplyingMapTargetAction}
                onClick={closeMapReportDetails}
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
              >
                <X size={20} />
              </button>
            </div>

            <div className="mt-6 space-y-5">
              {/* Target and reason */}
              <div className="flex items-start gap-3 rounded-xl bg-orange-50 p-4">
                <AlertTriangle
                  size={22}
                  className="mt-0.5 shrink-0 text-orange-600"
                />
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800">
                    {getMapReportTargetLabel(selectedMapReport)}
                  </p>
                  <p className="mt-1 text-xs capitalize text-slate-500">
                    {selectedMapReport.targetType} report
                  </p>
                  <p className="mt-2 text-sm font-medium text-orange-800">
                    {formatMapReportReason(selectedMapReport.reason)}
                  </p>
                </div>
              </div>

              {/* Report information */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl bg-[#F4F8FC] p-4">
                  <p className="text-xs text-slate-500">Report ID</p>
                  <p className="mt-1 font-semibold text-[#102E4D]">
                    #{selectedMapReport.id}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F8FC] p-4">
                  <p className="text-xs text-slate-500">Reporter</p>
                  <p className="mt-1 font-semibold text-[#102E4D]">
                    {formatMapReportReporter(selectedMapReport.reporterDisplayName)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F8FC] p-4">
                  <p className="text-xs text-slate-500">Date submitted</p>
                  <p className="mt-1 font-semibold text-[#102E4D]">
                    {formatMapReportDate(selectedMapReport.createdAt)}
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F8FC] p-4">
                  <p className="text-xs text-slate-500">Current status</p>
                  <p className="mt-1 font-semibold text-[#102E4D]">
                    {selectedMapReport.status}
                  </p>
                </div>
              </div>

              {/* Report description */}
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  Report description
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600">
                  {selectedMapReport.description?.trim() ||
                    "No additional description provided."}
                </p>
              </div>

              {/* Route reports show their route map and ordered locations.
                  Stop/terminal reports show only the reported point. */}
              <AdminMapReportPreview report={selectedMapReport} />

              {/* Review metadata for completed reports */}
              {selectedMapReport.status !== "Pending" && (
                <div className="rounded-xl border border-slate-200 p-4">
                  <h4 className="font-semibold text-[#102E4D]">
                    Review information
                  </h4>
                  <div className="mt-3 space-y-2 text-sm">
                    <p className="break-all text-slate-600">
                      <span className="font-medium text-slate-800">
                        Reviewed by:
                      </span>{" "}
                      {selectedMapReport.reviewedBy ?? "Unavailable"}
                    </p>
                    <p className="text-slate-600">
                      <span className="font-medium text-slate-800">
                        Reviewed at:
                      </span>{" "}
                      {selectedMapReport.reviewedAt
                        ? formatMapReportDate(selectedMapReport.reviewedAt)
                        : "Unavailable"}
                    </p>
                    <p className="whitespace-pre-wrap text-slate-600">
                      <span className="font-medium text-slate-800">
                        Administrator note:
                      </span>{" "}
                      {selectedMapReport.adminNote?.trim() || "None"}
                    </p>
                  </div>
                </div>
              )}

              {/* Target management is restricted to Archive / Re-instate only. */}
              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <h4 className="font-semibold text-[#102E4D]">
                    Target Management
                  </h4>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Manage only the exact route, stop, or terminal associated with this report. Archive or Re-instate is applied immediately and does not change the report status.
                  </p>
                </div>

                {isMapTargetManagementLoading ? (
                  <p className="mt-4 text-sm text-slate-500">
                    Loading current target state and action history...
                  </p>
                ) : mapTargetManagementError ? (
                  <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <p role="alert" className="text-sm text-amber-800">
                      {mapTargetManagementError}
                    </p>
                    <button
                      type="button"
                      disabled={isApplyingMapTargetAction || isUpdatingMapReport}
                      onClick={() => setMapTargetManagementRetryCount((count) => count + 1)}
                      className="mt-3 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Retry target state
                    </button>
                  </div>
                ) : mapTargetManagement ? (
                  <div className="mt-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#F4F8FC] p-3">
                      <div className="min-w-0">
                        <p className="text-xs text-slate-500">Current target</p>
                        <p className="mt-1 break-words text-sm font-semibold text-[#102E4D]">
                          {mapTargetManagement.targetName || getMapReportTargetLabel(selectedMapReport)}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                          !mapTargetManagement.targetExists
                            ? "bg-slate-100 text-slate-600"
                            : mapTargetManagement.isArchived
                              ? "bg-amber-50 text-amber-800"
                              : "bg-green-50 text-green-700"
                        }`}
                      >
                        {!mapTargetManagement.targetExists
                          ? "Missing"
                          : mapTargetManagement.isArchived
                            ? "Archived"
                            : "Active"}
                      </span>
                    </div>

                    {selectedMapReport.status === "Pending" &&
                    mapTargetManagement.reportStatus === "Pending" &&
                    mapTargetManagement.availableAction === "archive" ? (
                      <button
                        type="button"
                        disabled={
                          isApplyingMapTargetAction ||
                          isUpdatingMapReport ||
                          !mapAdminNote.trim()
                        }
                        onClick={() => void handleApplyMapReportTargetAction()}
                        className="inline-flex items-center justify-center rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isApplyingMapTargetAction ? "Archiving..." : "Archive"}
                      </button>
                    ) : selectedMapReport.status === "Pending" &&
                      mapTargetManagement.reportStatus === "Pending" &&
                      mapTargetManagement.availableAction === "reinstate" ? (
                      <button
                        type="button"
                        disabled={
                          isApplyingMapTargetAction ||
                          isUpdatingMapReport ||
                          !mapAdminNote.trim()
                        }
                        onClick={() => void handleApplyMapReportTargetAction()}
                        className="inline-flex items-center justify-center rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isApplyingMapTargetAction ? "Re-instating..." : "Re-instate"}
                      </button>
                    ) : selectedMapReport.status !== "Pending" ||
                      mapTargetManagement.reportStatus !== "Pending" ? (
                      <p className="text-sm text-slate-500">
                        This report is no longer pending, so target actions are unavailable.
                      </p>
                    ) : !mapTargetManagement.targetExists ? (
                      <p className="text-sm text-slate-500">
                        No target action is available because this target record no longer exists.
                      </p>
                    ) : mapTargetManagement.isArchived ? (
                      <p className="text-sm text-slate-500">
                        Re-instate is unavailable because the existing archive-recovery checks do not currently permit a safe restoration.
                      </p>
                    ) : (
                      <p className="text-sm text-slate-500">
                        No target action is currently available.
                      </p>
                    )}

                    <div className="border-t border-slate-100 pt-4">
                      <div className="flex items-center justify-between gap-3">
                        <h5 className="text-sm font-semibold text-[#102E4D]">
                          Target action history
                        </h5>
                        <span className="text-xs text-slate-400">
                          {mapTargetManagement.actionHistory.length} {mapTargetManagement.actionHistory.length === 1 ? "action" : "actions"}
                        </span>
                      </div>

                      {mapTargetManagement.actionHistory.length === 0 ? (
                        <p className="mt-3 text-sm text-slate-500">
                          No Archive or Re-instate actions have been recorded for this report.
                        </p>
                      ) : (
                        <ol className="mt-3 space-y-3">
                          {mapTargetManagement.actionHistory.map((historyItem) => (
                            <li
                              key={historyItem.actionId}
                              className="rounded-lg border border-slate-200 p-3"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-sm font-semibold text-[#102E4D]">
                                  {historyItem.action === "archive" ? "Archived" : "Re-instated"}
                                </p>
                                <p className="text-xs text-slate-400">
                                  {formatMapReportDate(historyItem.performedAt)}
                                </p>
                              </div>
                              <p className="mt-1 text-xs text-slate-500">
                                By {historyItem.adminDisplayName}
                              </p>
                              <p className="mt-2 whitespace-pre-wrap text-sm leading-5 text-slate-600">
                                {historyItem.adminNote}
                              </p>
                              <p className="mt-2 text-[11px] text-slate-400">
                                {historyItem.notificationRecipientCount} eligible {historyItem.notificationRecipientCount === 1 ? "reporter" : "reporters"} notified
                              </p>
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-slate-500">
                    Target state has not been loaded.
                  </p>
                )}
              </section>

              {/* One note field is reused for target actions and Dismiss. */}
              {selectedMapReport.status === "Pending" && (
                <div>
                  <label
                    htmlFor="map-report-admin-note"
                    className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
                  >
                    Administrator note
                    <span className="ml-1 font-normal normal-case text-slate-400">
                      (Required for Archive/Re-instate or Dismiss)
                    </span>
                  </label>
                  <textarea
                    id="map-report-admin-note"
                    value={mapAdminNote}
                    onChange={(event) => setMapAdminNote(event.target.value)}
                    maxLength={2000}
                    rows={4}
                    disabled={isUpdatingMapReport || isApplyingMapTargetAction}
                    placeholder="Explain why the reported target is being archived/re-instated, or why this report is being dismissed."
                    className="mt-2 w-full resize-y rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-right text-[11px] text-slate-400">
                    {mapAdminNote.length}/2000 characters
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    A target action is committed immediately with this note. Closing without Confirm or Dismiss leaves the Map Report Pending; its target-action history is retained.
                  </p>
                </div>
              )}

              {/* Map Report update feedback */}
              {mapUpdateError && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  {mapUpdateError}
                </p>
              )}
              {mapUpdateNotice && (
                <p
                  role="status"
                  className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
                >
                  {mapUpdateNotice}
                </p>
              )}

              {selectedMapReport.status === "Pending" && (
                <p className="text-xs leading-5 text-slate-500">
                  Confirm or Dismiss changes only this Map Report. Other reports submitted about the same route, stop, or terminal remain unchanged. Confirm becomes available after a successful target action is recorded for this exact report.
                </p>
              )}
            </div>

            {/* Map Report modal actions */}
            <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={isUpdatingMapReport || isApplyingMapTargetAction}
                onClick={closeMapReportDetails}
                className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Close
              </button>

              {selectedMapReport.status === "Pending" && (
                <>
                  <button
                    type="button"
                    disabled={
                      isUpdatingMapReport ||
                      isApplyingMapTargetAction ||
                      !mapAdminNote.trim()
                    }
                    onClick={() =>
                      void handleUpdateMapReportStatus("Dismissed")
                    }
                    className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isUpdatingMapReport ? "Updating..." : "Dismiss"}
                  </button>

                  <button
                    type="button"
                    disabled={
                      isUpdatingMapReport ||
                      isApplyingMapTargetAction ||
                      isMapTargetManagementLoading ||
                      !mapTargetManagement?.canConfirm ||
                      mapTargetManagement.reportId !== selectedMapReport.id
                    }
                    onClick={() =>
                      void handleUpdateMapReportStatus("Reviewed")
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <CheckCircle2 size={16} />
                    {isUpdatingMapReport ? "Confirming..." : "Confirm"}
                  </button>
                </>
              )}

              {selectedMapReport.status !== "Pending" && (
                <div className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-medium text-slate-600">
                  {selectedMapReport.status === "Reviewed" ? (
                    <CheckCircle2 size={16} />
                  ) : (
                    <Clock size={16} />
                  )}
                  {selectedMapReport.status}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
