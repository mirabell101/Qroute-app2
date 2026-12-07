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

export interface AdminUserRecord {
  id: string;
  displayName: string;
  email: string | null;
  /** Internal search support only. Never render this in User Management. */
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
  pageSize?: number;
  search?: string;
  status?: AdminUserManagementStatus;
}

export interface AdminUsersPage {
  users: AdminUserRecord[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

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

export type AdminTransitModerationStatus = "pending" | "approved" | "rejected";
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

export interface AdminRoutePointRecord {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  is_approved: boolean;
  moderation_status: AdminTransitModerationStatus;
}

export interface AdminRouteStopRecord {
  id: number;
  route_id: number;
  stop_order: number;
  terminal_id: number | null;
  stop_id: number | null;
  terminals: AdminRoutePointRecord | null;
  stops:
    | (AdminRoutePointRecord & {
        description: string | null;
        stop_type: "road_stop" | "train_station";
      })
    | null;
}

export interface AdminRouteRecord {
  id: number;
  name: string;
  transport_type_id: number;
  is_active: boolean;
  is_approved: boolean;
  is_banned: boolean;
  is_deleted: boolean;
  moderation_status: AdminTransitModerationStatus;
  moderation_note: string | null;
  transport_types: { name: string; color: string } | null;
  transport_variants: {
    id: number;
    code: string;
    name: string;
    fare_model: "distance" | "matrix";
  } | null;
  route_stops: AdminRouteStopRecord[];
}

export interface AdminTransitPointRecord {
  id: number;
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
  moderation_status: AdminTransitModerationStatus;
  moderation_note: string | null;
  transport_types: { name: string; color: string } | null;
}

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
}

export interface AdminTransportTypeRecord {
  id: number;
  name: string;
  color: string;
}

export interface AdminRouteManagementData {
  routes: AdminRouteRecord[];
  /** Pending proposal-owned stops are excluded from this standalone list. */
  stops: AdminTransitPointRecord[];
  /** Pending proposal-owned terminals are excluded from this standalone list. */
  terminals: AdminTransitPointRecord[];
  transportTypes: AdminTransportTypeRecord[];
  routeChangeProposals: AdminRouteChangeProposalRecord[];
}

export interface AdminUserRestrictionResult {
  userId: string;
  action: AdminUserRestrictionAction;
  isBanned: boolean;
  isMuted: boolean;
  isPermanentBan: boolean;
  banExpiresAt: string | null;
  muteExpiresAt: string | null;
  isEffectivelyBanned: boolean;
  isEffectivelyMuted: boolean;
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

export interface AdminReportStatusUpdateResult {
  updatedReportIds: number[];
  targetType: "post" | "comment" | "user";
  targetId: string | null;
}

export interface AdminCommunityPostRecord {
  id: string;
  author_id: string;
  author_display_name: string;
  title: string;
  content: string;
  start_name: string;
  start_latitude: number;
  start_longitude: number;
  destination_name: string;
  destination_latitude: number;
  destination_longitude: number;
  transport_type_id: number | null;
  transport_type: string | null;
  photo_paths: string[];
  is_hidden: boolean;
  created_at: string;
  comment_count: number;
  upvotes: number;
  downvotes: number;
}
