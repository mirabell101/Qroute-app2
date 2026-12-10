import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Flag } from "lucide-react";

import AdminNotificationBell from "@/components/admin/AdminNotificationBell";
import AdminProfileMenu from "@/components/admin/AdminProfileMenu";
import AdminSidebar from "@/components/admin/AdminSidebar";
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
  restoreAdminCommunityPost,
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
import { parseReportIdParam } from "@/pages/admin/notifications/notificationsModel";
import { logoutCurrentDevice } from "@/lib/authLogout";

import CommunityReportsTable from "@/components/admin/reports/CommunityReportsTable";
import MapReportsTable from "@/components/admin/reports/MapReportsTable";
import ReportsTabSwitcher from "@/components/admin/reports/ReportsTabSwitcher";
import CommunityReportReviewModal from "@/components/admin/reports/CommunityReportReviewModal";
import MapReportReviewModal from "@/components/admin/reports/MapReportReviewModal";
import {
  getMapReportTargetLabel,
  type ReportStatus,
  type ReportTab,
  type ReportType,
} from "./reportsModel";

export type { ReportStatus, ReportType } from "./reportsModel";

const ADMIN_NOTE_MAX_LENGTH = 2000;

function normalizeAndValidateAdminNote(note: string): string {
  const normalizedNote = note.trim();

  if (!normalizedNote) {
    throw new Error("Enter an administrator note before performing this action.");
  }

  if (normalizedNote.length > ADMIN_NOTE_MAX_LENGTH) {
    throw new Error(
      `The administrator note must not exceed ${ADMIN_NOTE_MAX_LENGTH} characters.`,
    );
  }

  return normalizedNote;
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
  // Community Reports state. It remains independent from Map Reports.
  // ---------------------------------------------------------------------------
  const [reports, setReports] = useState<AdminReportRecord[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [typeFilter, setTypeFilter] = useState<"All" | ReportType>("All");
  const [statusFilter, setStatusFilter] = useState<"All" | ReportStatus>("All");
  const [selectedReport, setSelectedReport] =
    useState<AdminReportRecord | null>(null);

  const [isUpdating, setIsUpdating] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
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
  const [activeReportTab, setActiveReportTab] =
    useState<ReportTab>("community");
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
            error instanceof Error ? error.message : "Unable to load reports.",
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

  // Reload live target state and report-linked action history whenever a Map
  // Report is opened. Closing and reopening reloads it from the database.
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

  // Load both visibility and soft-deletion state for the currently selected
  // Community Post report.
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
      selectedReportId === null ||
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
        setReportedPostDeleted(postState.isDeleted);
      })
      .catch((error: unknown) => {
        if (active) {
          setModerationError(
            error instanceof Error
              ? error.message
              : "Unable to load the reported post's moderation state.",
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

      const matchesType =
        typeFilter === "All" || report.type === typeFilter;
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
  const activePendingCount =
    activeReportTab === "community" ? pendingCount : mapPendingCount;

  // ---------------------------------------------------------------------------
  // Community Reports actions.
  // ---------------------------------------------------------------------------
  async function handleUpdateReportStatus(
    id: number,
    status: ReportStatus,
  ) {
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

  async function handleSetReportedPostVisibility(
    isHidden: boolean,
    adminNote: string,
  ) {
    if (!userId || !selectedReport?.postId) {
      setModerationError("The reported post is unavailable.");
      return;
    }

    if (
      reportedPostState?.reportId !== selectedReport.id ||
      reportedPostState.postId !== selectedReport.postId
    ) {
      setModerationError(
        "The post's current moderation state has not been loaded yet.",
      );
      return;
    }

    let normalizedNote: string;

    try {
      normalizedNote = normalizeAndValidateAdminNote(adminNote);
    } catch (error: unknown) {
      setModerationError(
        error instanceof Error
          ? error.message
          : "Enter a valid administrator note.",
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
        normalizedNote,
      );

      setReportedPostState({
        reportId: selectedReport.id,
        postId: selectedReport.postId,
        isHidden,
      });
      setReportedPostDeleted(false);

      setModerationNotice(
        isHidden
          ? "The reported post has been hidden. The administrator note was recorded, and the report status was not changed."
          : "The reported post is visible again. The administrator note was recorded, and the report status was not changed.",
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

  async function handleSoftDeleteReportedPost(adminNote: string) {
    if (!userId || !selectedReport?.postId) {
      setModerationError("The reported post is unavailable.");
      return;
    }

    if (
      reportedPostState?.reportId !== selectedReport.id ||
      reportedPostState.postId !== selectedReport.postId
    ) {
      setModerationError(
        "The post's current moderation state has not been loaded yet.",
      );
      return;
    }

    let normalizedNote: string;

    try {
      normalizedNote = normalizeAndValidateAdminNote(adminNote);
    } catch (error: unknown) {
      setModerationError(
        error instanceof Error
          ? error.message
          : "Enter a valid administrator note.",
      );
      return;
    }

    setIsModeratingPost(true);
    setModerationError(null);
    setModerationNotice(null);

    try {
      // The Reports Management source must use its own soft-delete RPC and
      // audit metadata. It must not call the Post Management RPC.
      await deleteAdminCommunityPost(
        userId,
        selectedReport.postId,
        "reports_management",
        normalizedNote,
      );

      setReportedPostDeleted(true);
      setReportedPostState(null);
      setShowDeletePostConfirmation(false);

      setModerationNotice(
        "The reported post was soft-deleted. Its post record, comments, votes, reports, and photos are retained. The administrator note was recorded, and the report status was not changed.",
      );
    } catch (error: unknown) {
      setModerationError(
        error instanceof Error
          ? error.message
          : "Unable to soft-delete the reported post.",
      );
    } finally {
      setIsModeratingPost(false);
    }
  }

  async function handleReinstateReportedPost(adminNote: string) {
    if (!userId || !selectedReport?.postId) {
      setModerationError("The reported post is unavailable.");
      return;
    }

    if (!reportedPostDeleted) {
      setModerationError(
        "This post is not currently soft-deleted. Refresh its moderation state and try again.",
      );
      return;
    }

    let normalizedNote: string;

    try {
      normalizedNote = normalizeAndValidateAdminNote(adminNote);
    } catch (error: unknown) {
      setModerationError(
        error instanceof Error
          ? error.message
          : "Enter a valid administrator note.",
      );
      return;
    }

    setIsModeratingPost(true);
    setModerationError(null);
    setModerationNotice(null);

    try {
      // Reinstate through the Reports Management path so its audit action
      // cannot be mistaken for a Post Management action.
      await restoreAdminCommunityPost(
        userId,
        selectedReport.postId,
        "reports_management",
        normalizedNote,
      );

      setReportedPostDeleted(false);
      setReportedPostState({
        reportId: selectedReport.id,
        postId: selectedReport.postId,
        isHidden: false,
      });
      setShowDeletePostConfirmation(false);

      setModerationNotice(
        "The reported post has been reinstated and is visible in the Community feed. The administrator note was recorded, and the report status was not changed.",
      );
    } catch (error: unknown) {
      setModerationError(
        error instanceof Error
          ? error.message
          : "Unable to reinstate the reported post.",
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

  // ---------------------------------------------------------------------------
  // Map Reports actions. Unchanged.
  // ---------------------------------------------------------------------------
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

    if (normalizedNote.length > ADMIN_NOTE_MAX_LENGTH) {
      setMapUpdateError(
        `The administrator note must not exceed ${ADMIN_NOTE_MAX_LENGTH} characters.`,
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

      setMapAdminNote("");

      const actionLabel =
        action === "archive" ? "archived" : "re-instated";
      const recipientLabel =
        result.notificationRecipientCount === 1
          ? "reporter"
          : "reporters";

      setMapUpdateNotice(
        `The reported target was ${actionLabel}. ${result.notificationRecipientCount} eligible ${recipientLabel} notified. The Map Report remains Pending until you Confirm or Dismiss it.`,
      );

      try {
        const refreshedState =
          await getAdminMapReportTargetManagementState(userId, reportId);

        setMapTargetManagement(refreshedState);
      } catch {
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
      (!mapTargetManagement ||
        mapTargetManagement.reportId !== selectedMapReport.id ||
        mapTargetManagement.reportStatus !== "Pending" ||
        !mapTargetManagement.canConfirm)
    ) {
      setMapUpdateError(
        "This Map Report can only be confirmed after a successful Archive or Re-instate action has been recorded for this exact report.",
      );
      return;
    }

    const normalizedNote = mapAdminNote.trim();

    if (normalizedNote.length > ADMIN_NOTE_MAX_LENGTH) {
      setMapUpdateError(
        `The administrator note must not exceed ${ADMIN_NOTE_MAX_LENGTH} characters.`,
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
    const savedAdminNote =
      status === "Dismissed" ? normalizedNote : null;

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

  // ---------------------------------------------------------------------------
  // Open/close helpers and tab switching.
  // ---------------------------------------------------------------------------
  function openReportDetails(report: AdminReportRecord) {
    setSelectedMapReport(null);
    setSelectedReport(report);
    setUpdateError(null);
    setModerationError(null);
    setModerationNotice(null);
    setReportedPostState(null);
    setReportedPostDeleted(false);
    setShowDeletePostConfirmation(false);
    setRestrictionAction("mute");
    setRestrictionDuration("86400");
    setRestrictionReason("");
  }

  function closeReportDetails() {
    if (isModeratingPost || isApplyingRestriction || isUpdating) return;

    setSelectedReport(null);
    setUpdateError(null);
    setModerationError(null);
    setModerationNotice(null);
    setReportedPostState(null);
    setReportedPostDeleted(false);
    setShowDeletePostConfirmation(false);
  }

  function handleReportTabChange(tab: ReportTab) {
    if (
      isUpdating ||
      isModeratingPost ||
      isApplyingRestriction ||
      isUpdatingMapReport ||
      isApplyingMapTargetAction
    ) {
      return;
    }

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
      <AdminSidebar
        activeLabel="Reports"
        onLogout={() => void handleLogout()}
        isLoggingOut={isLoggingOut}
        logoutError={logoutError}
      />

      <main className="min-h-screen ml-[64px] sm:ml-[72px] lg:ml-[250px]">
        <header className="sticky top-0 z-20 flex min-h-[86px] items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur sm:px-8 lg:px-10">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-[#102E4D] sm:text-2xl">
              Reports
            </h2>
            <p className="mt-1 text-xs text-slate-500 sm:text-sm">
              View and manage QRoute reports
            </p>
          </div>

          <div className="flex items-center gap-3 sm:gap-5">
            <AdminNotificationBell adminUserId={userId ?? ""} />
            <div className="hidden h-9 w-px bg-slate-200 sm:block" />
            <AdminProfileMenu
              account={account}
              name={adminDisplayName}
              email={adminEmail}
              onLogout={() => void handleLogout()}
              isLoggingOut={isLoggingOut}
              logoutError={logoutError}
            />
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

          <section className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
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

          <ReportsTabSwitcher
            activeTab={activeReportTab}
            communityPendingCount={pendingCount}
            mapPendingCount={mapPendingCount}
            disabled={
              isUpdating ||
              isModeratingPost ||
              isApplyingRestriction ||
              isUpdatingMapReport ||
              isApplyingMapTargetAction
            }
            onChange={handleReportTabChange}
          />

          {activeReportTab === "community" ? (
            <CommunityReportsTable
              reports={filteredReports}
              totalReports={reports.length}
              isLoading={isLoading}
              errorMessage={errorMessage}
              searchTerm={searchTerm}
              typeFilter={typeFilter}
              statusFilter={statusFilter}
              onSearchChange={setSearchTerm}
              onTypeChange={setTypeFilter}
              onStatusChange={setStatusFilter}
              onRetry={retryLoadingReports}
              onOpenReport={openReportDetails}
            />
          ) : (
            <MapReportsTable
              reports={filteredMapReports}
              totalReports={mapReports.length}
              isLoading={isMapLoading}
              errorMessage={mapErrorMessage}
              searchTerm={mapSearchTerm}
              typeFilter={mapTypeFilter}
              statusFilter={mapStatusFilter}
              onSearchChange={setMapSearchTerm}
              onTypeChange={setMapTypeFilter}
              onStatusChange={setMapStatusFilter}
              onRetry={retryLoadingMapReports}
              onOpenReport={openMapReportDetails}
            />
          )}
        </div>
      </main>

      {activeReportTab === "community" && selectedReport && (
        <CommunityReportReviewModal
          report={selectedReport}
          adminUserId={userId}
          isUpdating={isUpdating}
          updateError={updateError}
          moderationError={moderationError}
          moderationNotice={moderationNotice}
          reportedPostState={reportedPostState}
          reportedPostDeleted={reportedPostDeleted}
          reportedPostLoading={reportedPostLoading}
          isModeratingPost={isModeratingPost}
          showDeletePostConfirmation={showDeletePostConfirmation}
          restrictionAction={restrictionAction}
          restrictionDuration={restrictionDuration}
          restrictionReason={restrictionReason}
          isApplyingRestriction={isApplyingRestriction}
          onClose={closeReportDetails}
          onUpdateStatus={(id, status) =>
            void handleUpdateReportStatus(id, status)
          }
          onSetPostVisibility={(isHidden, adminNote) =>
            void handleSetReportedPostVisibility(isHidden, adminNote)
          }
          onDeletePost={(adminNote) =>
            void handleSoftDeleteReportedPost(adminNote)
          }
          onRestoreDeletedPost={(adminNote) =>
            void handleReinstateReportedPost(adminNote)
          }
          onShowDeletePostConfirmation={setShowDeletePostConfirmation}
          onApplyUserRestriction={() =>
            void handleApplyReportedUserRestriction()
          }
          onRestrictionActionChange={setRestrictionAction}
          onRestrictionDurationChange={setRestrictionDuration}
          onRestrictionReasonChange={setRestrictionReason}
        />
      )}

      {activeReportTab === "map" && selectedMapReport && (
        <MapReportReviewModal
          report={selectedMapReport}
          isUpdating={isUpdatingMapReport}
          isApplyingTargetAction={isApplyingMapTargetAction}
          updateError={mapUpdateError}
          updateNotice={mapUpdateNotice}
          adminNote={mapAdminNote}
          targetManagement={mapTargetManagement}
          isTargetManagementLoading={isMapTargetManagementLoading}
          targetManagementError={mapTargetManagementError}
          onAdminNoteChange={setMapAdminNote}
          onClose={closeMapReportDetails}
          onRetryTargetManagement={() =>
            setMapTargetManagementRetryCount((count) => count + 1)
          }
          onApplyTargetAction={() =>
            void handleApplyMapReportTargetAction()
          }
          onUpdateStatus={(status) =>
            void handleUpdateMapReportStatus(status)
          }
        />
      )}
    </div>
  );
}