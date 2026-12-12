export interface AdminRecentActivityItem {

  id: string;

  actionKey: string;

  category: string;

  title: string;

  detail: string;

  adminDisplayName: string;

  adminUsername: string | null;

  targetType: string | null;

  targetLabel: string | null;

  occurredAt: string;

}

export interface AdminSummary {

  registeredUsers: number;

  routes: number;

  communityPosts: number;

  reports: number | null;

  recentActivity: AdminRecentActivityItem[] | null;

}

export interface AdminRoutePoint {

  id: number;

  name: string;

  latitude: number;

  longitude: number;

  is_approved: boolean | null;

  moderation_status?: "pending" | "approved" | "rejected";

}

export interface AdminRouteStop {

  id: number;

  route_id: number;

  stop_order: number;

  terminal_id: number | null;

  stop_id: number | null;

  terminals: AdminRoutePoint | null;

  stops:

    | (AdminRoutePoint & {

        description: string | null;

        stop_type: "road_stop" | "train_station" | null;

      })

    | null;

}

export interface AdminRouteRecord {

  id: number;

  created_at?: string;

  name: string;

  transport_type_id: number;

  is_active: boolean;

  is_approved: boolean;

  is_banned: boolean;

  is_deleted: boolean;

  moderation_status: "pending" | "approved" | "rejected";

  moderation_note?: string | null;

  transport_types: {

    name: string;

    color: string;

  } | null;

  transport_variants: {

    id: number;

    code: string;

    name: string;

    fare_model: "distance" | "matrix";

  } | null;

  route_stops: AdminRouteStop[];

}

export interface AdminTransitPointRecord {

  id: number;

  created_at?: string;

  name: string;

  description?: string | null;

  stop_type?: "road_stop" | "train_station" | null;

  latitude: number;

  longitude: number;

  transport_type_id: number | null;

  is_active: boolean | null;

  is_approved: boolean | null;

  is_banned: boolean | null;

  is_deleted: boolean | null;

  moderation_status: "pending" | "approved" | "rejected";

  moderation_note: string | null;

  transport_types: {

    name: string;

    color: string;

  } | null;

}

export interface AdminTransportTypeRecord {

  id: number;

  created_at?: string;

  name: string;

  color: string;

}

export interface AdminRouteStopPayload {

  kind: "terminal" | "stop";

  id: number;

}

export interface AdminRouteUpdatePayload {

  name?: string;

  transportTypeId?: number;

  variantId?: number;

  moderationStatus?: "pending" | "approved" | "rejected";

  moderationNote?: string | null;

  isActive?: boolean;

  stops?: AdminRouteStopPayload[];

}

export type RouteManagementEntityType = "route" | "stop" | "terminal";

export interface AdminRouteManagementData {

  routes: AdminRouteRecord[];

  stops: AdminTransitPointRecord[];

  terminals: AdminTransitPointRecord[];

  transportTypes: AdminTransportTypeRecord[];

  routeChangeProposals: AdminRouteChangeProposalRecord[];

}

export type AdminRouteChangeProposalType =

  | "insert_point"

  | "extend_route"

  | "combined"

  | "remove_points";

export type AdminRouteChangeProposalStatus =

  | "pending"

  | "approved"

  | "rejected"

  | "conflicted"

  | "withdrawn";

export type AdminRouteChangeProposalAction = "approve" | "reject";

export interface AdminRouteChangeProposalPointRecord {

  proposal_id: number;

  stop_order: number;

  proposed_stop_order: number;

  terminal_id: number | null;

  stop_id: number | null;

  is_new_point: boolean;

  is_removed_from_route: boolean;

  replaces_stop_order: number | null;

  original_name: string | null;

  original_latitude: number | null;

  original_longitude: number | null;

  proposed_name: string | null;

  proposed_latitude: number | null;

  proposed_longitude: number | null;

  terminals: AdminTransitPointRecord | null;

  stops: AdminTransitPointRecord | null;

}

export interface AdminRouteChangeProposalGroupMemberSummary {

  proposal_id: number;

  contributor_display_name: string;

  contributor_remarks: string | null;

  created_at: string;

}

export interface AdminRouteChangeProposalGroupSummary {

  id: number;

  route_id: number;

  application_proposal_id: number;

  latest_proposal_id: number;

  status: "pending";

  member_count: number;

  members: AdminRouteChangeProposalGroupMemberSummary[];

}

export interface AdminRouteChangeProposalRecord {

  id: number;

  route_id: number;

  contributor_id: string | null;

  contributor_display_name: string;

  contributor_remarks: string | null;

  proposal_type: AdminRouteChangeProposalType;

  proposed_name: string | null;

  base_route_snapshot: Record<string, unknown>;

  status: AdminRouteChangeProposalStatus;

  moderation_note: string | null;

  moderated_by: string | null;

  moderator_display_name: string | null;

  moderated_at: string | null;

  applied_at: string | null;

  created_at: string;

  updated_at: string;

  route_change_proposal_points: AdminRouteChangeProposalPointRecord[];

  /** Structural group metadata; null for ungrouped/photo-only proposals. */
  proposal_group?: AdminRouteChangeProposalGroupSummary | null;

}

export interface AdminRouteChangeProposalModerationResult {

  proposalId: number;

  routeId: number;

  proposalType: AdminRouteChangeProposalType;

  status: "approved" | "rejected" | "conflicted";

  moderationNote: string | null;

  appliedAt: string | null;

  synchronization: Record<string, unknown> | null;

}

export interface AdminRouteChangeProposalGroupModerationResult {

  groupId: number;

  routeId: number;

  status: "approved" | "rejected" | "conflicted";

  moderationNote: string | null;

  applicationProposalId: number;

  latestProposalId: number;

  proposalIds: number[];

  memberCount: number;

  appliedAt: string | null;

  moderatedAt: string;

}

export type AdminMapImageModerationStatus = "pending" | "approved" | "rejected";

export type AdminMapImageLocationType = "stop" | "terminal";

export type AdminMapImageModerationAction = "approve" | "reject";

export interface AdminMapImage {

  id: number;

  terminalId: number | null;

  stopId: number | null;

  caption: string | null;

  createdBy: string | null;

  createdAt: string;

  isApproved: boolean;

  moderationStatus: AdminMapImageModerationStatus;

  moderationNote: string | null;

  moderatedBy: string | null;

  moderatedAt: string | null;

  isBanned: boolean;

  isDeleted: boolean;

  proposalId: number | null;

  proposalStopOrder: number | null;

  imageUrl: string | null;

}

// -----------------------------------------------------------------------------
// Route-Change Proposal Photo Queue
// -----------------------------------------------------------------------------

export type AdminRouteChangePhotoParentStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "conflicted"
  | "withdrawn"
  | "unknown";

export type AdminRouteChangePhotoGroupStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "conflicted"
  | "withdrawn"
  | "unknown";

export interface AdminRouteChangeProposalPhotoQueueItem {
  image: AdminMapImage;

  proposal: {
    id: number;
    routeId: number;
    contributorId: string | null;
    contributorDisplayName: string;
    contributorRemarks: string | null;
    proposalType: string;
    proposedName: string | null;
    status: AdminRouteChangePhotoParentStatus;
    moderationNote: string | null;
    createdAt: string;
    appliedAt: string | null;
  };

  route: {
    id: number;
    name: string;
    isActive: boolean;
    isApproved: boolean;
    isBanned: boolean;
    isDeleted: boolean;
    moderationStatus: string | null;
  };

  group: {
    id: number;
    status: AdminRouteChangePhotoGroupStatus;
    applicationProposalId: number | null;
    latestProposalId: number | null;
    memberCount: number;
    memberStatus: AdminRouteChangePhotoParentStatus;
  } | null;

  target: {
    locationType: AdminMapImageLocationType | null;
    locationId: number | null;
    locationName: string | null;
    proposedStopOrder: number;
  };

  canApprove: boolean;
  approvalBlockReason: string | null;
}

export type AdminUserRole = "registered_user" | "admin";

export type AdminUserRestrictionAction =

  | "mute"

  | "unmute"

  | "ban_temporary"

  | "ban_permanent"

  | "unban";

export type AdminUserManagementStatus =

  | "all"

  | "active"

  | "muted"

  | "banned"

  | "deleted";

export type AdminUserPageSize = 10 | 25 | 50 | 100;

export interface AdminUserRecord {

  id: string;

  email: string | null;

  displayName: string;

  searchUsername: string | null;

  createdAt: string;

  role: AdminUserRole;

  isDeleted: boolean;

  profilePhotoUrl: string | null;

  isBanned: boolean;

  isMuted: boolean;

  isPermanentBan: boolean;

  banExpiresAt: string | null;

  muteExpiresAt: string | null;

  banReason: string | null;

  muteReason: string | null;

  authBanSynced: boolean;

}

export interface AdminUsersPageRequest {

  page?: number;

  pageSize?: AdminUserPageSize;

  search?: string;

  status?: AdminUserManagementStatus;

}

export interface AdminUsersPage {

  users: AdminUserRecord[];

  totalCount: number;

  page: number;

  pageSize: AdminUserPageSize;

  totalPages: number;

}

export interface AdminUserRestrictionPayload {

  action: AdminUserRestrictionAction;

  durationSeconds?: number | null;

  reason?: string;

}

export interface AdminUserModerationHistoryItem {

  id: string;

  actionKey: string;

  title: string;

  description: string;

  adminDisplayName: string;

  occurredAt: string;

  metadata: Record<string, unknown>;

}

export interface AdminReportRecord {

  id: number;

  type: "Post" | "Comment" | "User";

  targetType: "post" | "comment" | "user";

  postId: string | null;

  commentId: string | null;

  reportedUserId: string | null;

  reason: string;

  reportedContent: string;

  reporter: string;

  reportedUser: string;

  date: string;

  status: "Pending" | "Reviewed" | "Dismissed";

  description: string;
  reportedUserProfilePhotoUrl: string | null;
reportedUserGoogleProfilePhotoUrl: string | null;

}

export interface AdminNotificationRecord {

  id: string;

  postId: string;

  reportId: number | null;

  title: string;

  message: string;

  createdAt: string;

  isRead: boolean;

}

export interface AdminNotificationList {

  notifications: AdminNotificationRecord[];

  unreadCount: number;

}

export type AdminMapReportStatus =

  | "Pending"

  | "Reviewed"

  | "Dismissed";

export type AdminMapReportTargetType =

  | "terminal"

  | "stop"

  | "route";

export interface AdminMapReportRecord {

  id: number;

  reporterId: string | null;

  reporterDisplayName: string | null;

  targetType: AdminMapReportTargetType;

  targetId: number;

  terminalId: number | null;

  stopId: number | null;

  routeId: number | null;

  contextRouteId: number | null;

  reason: string;

  description: string | null;

  targetSnapshot: Record<string, unknown>;

  status: AdminMapReportStatus;

  reviewedBy: string | null;

  reviewedAt: string | null;

  adminNote: string | null;

  createdAt: string;

  updatedAt: string;

}

/** Available action for the exact target associated with a Map Report. */
export type AdminMapReportTargetAction = "archive" | "reinstate";

/** One immutable target-management action recorded for a Map Report. */
export interface AdminMapReportTargetActionHistoryRecord {
  actionId: string;
  action: AdminMapReportTargetAction;
  adminUserId: string;
  adminDisplayName: string;
  adminNote: string;
  performedAt: string;
  notificationRecipientCount: number;
}

/** Live target lifecycle state and report-linked action history. */
export interface AdminMapReportTargetManagementState {
  reportId: number;
  reportStatus: AdminMapReportStatus;
  targetType: AdminMapReportTargetType;
  targetId: number;
  targetName: string | null;
  targetExists: boolean;
  isArchived: boolean | null;
  availableAction: AdminMapReportTargetAction | null;
  canConfirm: boolean;
  actionHistory: AdminMapReportTargetActionHistoryRecord[];
}

/** Result returned after a successful transactional target action. */
export interface AdminMapReportTargetActionResult {
  actionId: string;
  reportId: number;
  targetType: AdminMapReportTargetType;
  targetId: number;
  action: AdminMapReportTargetAction;
  performedAt: string;
  notificationRecipientCount: number;
  canConfirm: true;
}

/* -------------------------------------------------------------------------- */
/*                                 AUDIT LOGS                                 */
/* -------------------------------------------------------------------------- */

export type AdminAuditPageSize = 10 | 25 | 50 | 100;

export interface AdminAuditCategoryOption {
  key: string;
  name: string;
}

export interface AdminAuditLogDetailRecord extends AdminRecentActivityItem {
  categoryKey: string;
  adminUserId: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
}

export interface AdminAuditLogsPageRequest {
  page?: number;
  pageSize?: AdminAuditPageSize;
  search?: string;
  category?: string;
}

export interface AdminAuditLogsPage {
  logs: AdminAuditLogDetailRecord[];
  totalCount: number;
  page: number;
  pageSize: AdminAuditPageSize;
  totalPages: number;
  categories: AdminAuditCategoryOption[];
}
