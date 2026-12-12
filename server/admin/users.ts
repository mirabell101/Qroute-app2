import type { SupabaseClient } from "@supabase/supabase-js";

import { getGoogleProfilePhotoUrl } from "../account.ts";
import {
  AdminAuthSyncError,
  AdminInputError,
  throwAdminRpcError,
} from "./errors.ts";
import {
  isNullableDatabaseString,
  isPlainRecord,
  isValidDateString,
} from "./helpers.ts";
import type {
  AdminUserManagementStatus,
  AdminUserModerationHistoryItem,
  AdminUserRecord,
  AdminUserRestrictionAction,
  AdminUserRestrictionResult,
  AdminUserRole,
  AdminUsersPage,
  AdminUsersPageRequest,
} from "./types.ts";

const profilePhotoBucket = "profile-photos";
const authBanSyncMaxAttempts = 3;
const permanentAuthBanDuration = "876000h";
const allowedAdminUserPageSizes = [10, 25, 50, 100] as const;
const defaultAdminUserPageSize = 25;

/**
 * Actions that can be applied directly from a Community Report.
 * Unmute and unban remain exclusive to User Management.
 */
export type AdminCommunityReportRestrictionAction =
  | "mute"
  | "ban_temporary"
  | "ban_permanent";

/**
 * Supabase's generated database types may not yet include the report-specific
 * wrapper RPC. This narrow signature keeps the call typed without weakening
 * the rest of the Supabase client.
 */
type AdminRestrictionRpc = (
  this: SupabaseClient,
  functionName: string,
  args: Record<string, unknown>,
) => PromiseLike<{
  data: unknown;
  error: unknown;
}>;

interface UserBanModerationState {
  is_banned: boolean;
  is_permanent_ban: boolean;
  ban_expires_at: string | null;
}

interface EffectiveBanSnapshot {
  isBanned: boolean;
  isPermanentBan: boolean;
  banExpiresAt: string | null;
}

function isEffectiveBan(
  moderation: UserBanModerationState | null,
  now = Date.now(),
): boolean {
  if (!moderation?.is_banned) return false;
  if (moderation.is_permanent_ban) return true;
  if (moderation.ban_expires_at === null) return true;

  const expiresAt = new Date(moderation.ban_expires_at).getTime();
  return !Number.isFinite(expiresAt) || expiresAt > now;
}

function getEffectiveBanSnapshot(
  moderation: UserBanModerationState | null,
  now = Date.now(),
): EffectiveBanSnapshot {
  const isBanned = isEffectiveBan(moderation, now);

  if (!isBanned || !moderation) {
    return {
      isBanned: false,
      isPermanentBan: false,
      banExpiresAt: null,
    };
  }

  return {
    isBanned: true,
    isPermanentBan: moderation.is_permanent_ban,
    banExpiresAt: moderation.ban_expires_at,
  };
}

function sameEffectiveBanSnapshot(
  left: EffectiveBanSnapshot,
  right: EffectiveBanSnapshot,
): boolean {
  return (
    left.isBanned === right.isBanned &&
    left.isPermanentBan === right.isPermanentBan &&
    left.banExpiresAt === right.banExpiresAt
  );
}

function getAuthBanDuration(
  moderation: UserBanModerationState | null,
  now = Date.now(),
): string | "none" {
  if (!isEffectiveBan(moderation, now)) return "none";

  if (
    moderation?.is_permanent_ban ||
    moderation?.ban_expires_at === null
  ) {
    return permanentAuthBanDuration;
  }

  if (!moderation?.ban_expires_at) return "none";

  const expiration = new Date(moderation.ban_expires_at).getTime();

  if (!Number.isFinite(expiration)) {
    // Fail closed: never lift an active database ban because its timestamp is invalid.
    return permanentAuthBanDuration;
  }

  const remainingSeconds = Math.ceil((expiration - now) / 1000);
  return remainingSeconds <= 0 ? "none" : `${remainingSeconds}s`;
}

async function getUserBanModerationState(
  adminClient: SupabaseClient,
  userId: string,
): Promise<UserBanModerationState | null> {
  const { data, error } = await adminClient
    .from("user_moderation")
    .select("is_banned, is_permanent_ban, ban_expires_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  if (
    typeof data.is_banned !== "boolean" ||
    typeof data.is_permanent_ban !== "boolean" ||
    !isNullableDatabaseString(data.ban_expires_at)
  ) {
    throw new Error("User moderation returned an invalid ban state.");
  }

  return {
    is_banned: data.is_banned,
    is_permanent_ban: data.is_permanent_ban,
    ban_expires_at: data.ban_expires_at,
  };
}

function getAdminProfilePhotoUrl(
  client: SupabaseClient,
  userId: string,
  profilePhotoPath: string | null,
  userMetadata: Record<string, unknown>,
): string | null {
  if (profilePhotoPath !== null) {
    const expectedPath = `${userId}/profile`;

    if (profilePhotoPath !== expectedPath) {
      throw new Error("Admin user query returned an invalid profile-photo path.");
    }

    const { data } = client.storage
      .from(profilePhotoBucket)
      .getPublicUrl(profilePhotoPath);

    if (
      typeof data.publicUrl === "string" &&
      data.publicUrl.startsWith("https://")
    ) {
      return data.publicUrl;
    }
  }

  return getGoogleProfilePhotoUrl(userMetadata);
}

function parseAdminUserPageRecord(
  client: SupabaseClient,
  value: unknown,
): AdminUserRecord {
  if (!isPlainRecord(value)) {
    throw new Error("Admin user query returned an invalid account record.");
  }

  const {
    id,
    displayName,
    email,
    searchUsername,
    createdAt,
    role,
    isDeleted,
    isBanned,
    isMuted,
    isPermanentBan,
    banExpiresAt,
    muteExpiresAt,
    banReason,
    muteReason,
    authBanSynced,
    profilePhotoPath,
    userMetadata,
  } = value;

  if (
    typeof id !== "string" ||
    !id ||
    !isNullableDatabaseString(displayName) ||
    !isNullableDatabaseString(email) ||
    !isNullableDatabaseString(searchUsername) ||
    typeof createdAt !== "string" ||
    !isValidDateString(createdAt) ||
    (role !== "registered_user" && role !== "admin") ||
    typeof isDeleted !== "boolean" ||
    typeof isBanned !== "boolean" ||
    typeof isMuted !== "boolean" ||
    typeof isPermanentBan !== "boolean" ||
    !isNullableDatabaseString(banExpiresAt) ||
    !isNullableDatabaseString(muteExpiresAt) ||
    !isNullableDatabaseString(banReason) ||
    !isNullableDatabaseString(muteReason) ||
    typeof authBanSynced !== "boolean" ||
    !isNullableDatabaseString(profilePhotoPath) ||
    !isPlainRecord(userMetadata)
  ) {
    throw new Error("Admin user query returned an invalid account record.");
  }

  const profilePhotoUrl = getAdminProfilePhotoUrl(
    client,
    id,
    profilePhotoPath,
    userMetadata,
  );

  return {
    id,
    displayName: displayName?.trim() || "Unnamed user",
    email,
    // Search-only value. The frontend must never display it.
    searchUsername,
    createdAt,
    role,
    isDeleted,
    profilePhotoUrl,
    isBanned,
    isMuted,
    isPermanentBan: isBanned && isPermanentBan,
    banExpiresAt,
    muteExpiresAt,
    banReason,
    muteReason,
    authBanSynced,
  };
}

/**
 * Validates the shared JSON response returned by both user-restriction RPCs.
 * For ordinary User Management, expectedUserId ensures the RPC cannot return
 * a result for a different account. Report moderation derives the user from
 * the pending report, so it validates that the returned ID is present instead.
 */
function parseAdminUserRestrictionResult(
  value: unknown,
  expectedAction: AdminUserRestrictionAction,
  expectedUserId?: string,
): AdminUserRestrictionResult {
  if (!isPlainRecord(value)) {
    throw new Error("The moderation RPC returned an invalid result.");
  }

  const {
    userId,
    action,
    isBanned,
    isMuted,
    isPermanentBan,
    isEffectivelyBanned,
    isEffectivelyMuted,
    banExpiresAt,
    muteExpiresAt,
  } = value;

  if (
    typeof userId !== "string" ||
    !userId.trim() ||
    (expectedUserId !== undefined && userId !== expectedUserId) ||
    action !== expectedAction ||
    typeof isBanned !== "boolean" ||
    typeof isMuted !== "boolean" ||
    typeof isPermanentBan !== "boolean" ||
    typeof isEffectivelyBanned !== "boolean" ||
    typeof isEffectivelyMuted !== "boolean" ||
    !isNullableDatabaseString(banExpiresAt) ||
    !isNullableDatabaseString(muteExpiresAt)
  ) {
    throw new Error("The moderation RPC returned an invalid result.");
  }

  return {
    userId,
    action: expectedAction,
    isBanned,
    isMuted,
    isPermanentBan,
    banExpiresAt,
    muteExpiresAt,
    isEffectivelyBanned,
    isEffectivelyMuted,
  };
}

/**
 * Calls a restriction RPC through a narrow compatibility signature. This is
 * needed for the report-specific wrapper until generated Supabase types know
 * about that function; it is also safe to use for the existing restriction RPC.
 */
async function callAdminUserRestrictionRpc(
  adminClient: SupabaseClient,
  functionName: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const rpc = adminClient.rpc as unknown as AdminRestrictionRpc;
  const { data, error } = await rpc.call(
    adminClient,
    functionName,
    args,
  );

  if (error) throwAdminRpcError(error);

  return data;
}

/**
 * Synchronizes Supabase Auth's ban with the authoritative database state.
 * The database is re-read after each Auth change to handle concurrent changes
 * and bans that expire while the Auth request is in flight.
 */
export async function syncAdminUserAuthBan(
  adminClient: SupabaseClient,
  userId: string,
): Promise<void> {
  for (
    let attempt = 1;
    attempt <= authBanSyncMaxAttempts;
    attempt += 1
  ) {
    const moderationBefore = await getUserBanModerationState(
      adminClient,
      userId,
    );
    const updateStartedAt = Date.now();
    const banDuration = getAuthBanDuration(moderationBefore, updateStartedAt);

    const { error: authError } = await adminClient.auth.admin.updateUserById(
      userId,
      { ban_duration: banDuration },
    );

    if (authError) {
      console.error(
        "[admin] Supabase Auth ban synchronization failed:",
        authError.message,
      );
      throw new AdminAuthSyncError(
        "The database restriction state is saved, but Supabase Auth sign-in access could not be synchronized.",
      );
    }

    const moderationAfter = await getUserBanModerationState(
      adminClient,
      userId,
    );
    const verificationTime = Date.now();
    const beforeSnapshot = getEffectiveBanSnapshot(
      moderationBefore,
      verificationTime,
    );
    const afterSnapshot = getEffectiveBanSnapshot(
      moderationAfter,
      verificationTime,
    );
    const databaseStateChanged = !sameEffectiveBanSnapshot(
      beforeSnapshot,
      afterSnapshot,
    );
    const banExpiredDuringSynchronization =
      !afterSnapshot.isBanned && banDuration !== "none";

    if (!databaseStateChanged && !banExpiredDuringSynchronization) {
      return;
    }
  }

  throw new AdminAuthSyncError(
    "The account's database ban changed repeatedly during synchronization. The database state remains authoritative; retry Auth synchronization.",
  );
}

/**
 * Performs post-commit Auth synchronization for actions that change ban state.
 * The database RPC has already committed before this helper runs, so failures
 * are reported as partial success rather than implying the DB action rolled back.
 */
async function syncAuthBanAfterRestriction(
  adminClient: SupabaseClient,
  result: AdminUserRestrictionResult,
  operationLabel: string,
): Promise<void> {
  if (
    result.action !== "ban_temporary" &&
    result.action !== "ban_permanent" &&
    result.action !== "unban"
  ) {
    return;
  }

  try {
    await syncAdminUserAuthBan(adminClient, result.userId);
  } catch (error: unknown) {
    const detail =
      error instanceof Error
        ? error.message
        : "Unknown Auth synchronization failure.";

    console.error(
      `[admin] ${operationLabel} was committed, but Auth synchronization failed:`,
      error,
    );

    throw new AdminAuthSyncError(
      `The database restriction was saved successfully, but Supabase Auth synchronization failed. ${detail}`,
    );
  }
}

export async function getAdminUsersPage(
  client: SupabaseClient,
  adminUserId: string,
  options: AdminUsersPageRequest = {},
): Promise<AdminUsersPage> {
  if (typeof adminUserId !== "string" || !adminUserId.trim()) {
    throw new AdminInputError("An administrator ID is required.");
  }

  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? defaultAdminUserPageSize;

  if (!Number.isSafeInteger(page) || page < 1) {
    throw new AdminInputError("Page must be a positive integer.");
  }

  if (!allowedAdminUserPageSizes.some((allowedSize) => allowedSize === pageSize)) {
    throw new AdminInputError("Page size must be 10, 25, 50, or 100.");
  }

  const search = typeof options.search === "string" ? options.search.trim() : "";

  if (search.length > 100) {
    throw new AdminInputError("Search text cannot exceed 100 characters.");
  }

  const status: AdminUserManagementStatus = options.status ?? "all";
  const allowedStatuses: readonly AdminUserManagementStatus[] = [
    "all",
    "active",
    "muted",
    "banned",
    "deleted",
  ];

  if (!allowedStatuses.includes(status)) {
    throw new AdminInputError("Invalid user status filter.");
  }

  const { data, error } = await client.rpc(
    "admin_get_user_management_page_v1",
    {
      p_admin_user_id: adminUserId,
      p_page: page,
      p_page_size: pageSize,
      p_search: search,
      p_status: status,
    },
  );

  if (error) throwAdminRpcError(error);

  if (!isPlainRecord(data)) {
    throw new Error("Admin user pagination returned an invalid response.");
  }

  const totalCount = data.totalCount;
  const returnedPage = data.page;
  const returnedPageSize = data.pageSize;
  const totalPages = data.totalPages;
  const rawUsers = data.users;

  if (
    typeof totalCount !== "number" ||
    !Number.isSafeInteger(totalCount) ||
    totalCount < 0 ||
    typeof returnedPage !== "number" ||
    !Number.isSafeInteger(returnedPage) ||
    returnedPage < 1 ||
    returnedPageSize !== pageSize ||
    typeof totalPages !== "number" ||
    !Number.isSafeInteger(totalPages) ||
    totalPages < 0 ||
    !Array.isArray(rawUsers)
  ) {
    throw new Error("Admin user pagination returned incomplete data.");
  }

  const expectedTotalPages =
    totalCount === 0 ? 0 : Math.ceil(totalCount / pageSize);

  if (
    totalPages !== expectedTotalPages ||
    (totalPages === 0 ? returnedPage !== 1 : returnedPage > totalPages) ||
    rawUsers.length > pageSize
  ) {
    throw new Error(
      "Admin user pagination returned inconsistent page information.",
    );
  }

  const users = rawUsers.map((row: unknown) =>
    parseAdminUserPageRecord(client, row),
  );

  return {
    users,
    totalCount,
    page: returnedPage,
    pageSize,
    totalPages,
  };
}

export async function updateAdminUserRole(
  client: SupabaseClient,
  adminUserId: string,
  userId: string,
  role: AdminUserRole,
): Promise<void> {
  const { error } = await client.rpc("admin_set_user_role", {
    p_admin_user_id: adminUserId,
    p_target_user_id: userId,
    p_new_role: role,
  });

  if (error) throwAdminRpcError(error);
}

/**
 * Applies a restriction through the regular User Management RPC.
 * This remains the only path used by User Management and intentionally does
 * not attach Community Report provenance to its audit event.
 */
export async function applyAdminUserRestriction(
  adminClient: SupabaseClient,
  adminUserId: string,
  userId: string,
  action: AdminUserRestrictionAction,
  durationSeconds: number | null,
  reason: string | null,
): Promise<AdminUserRestrictionResult> {
  const data = await callAdminUserRestrictionRpc(
    adminClient,
    "admin_set_user_restriction",
    {
      p_admin_user_id: adminUserId,
      p_target_user_id: userId,
      p_action: action,
      p_duration_seconds: durationSeconds,
      p_reason: reason,
    },
  );

  const result = parseAdminUserRestrictionResult(
    data,
    action,
    userId,
  );

  await syncAuthBanAfterRestriction(
    adminClient,
    result,
    "User Management restriction",
  );

  return result;
}

/**
 * Applies a mute or ban initiated from a specific Community Report.
 *
 * The database wrapper resolves the reported user from the report itself and
 * records exact report provenance in the audit event. This is intentionally
 * separate from applyAdminUserRestriction so ordinary User Management actions
 * cannot award the Community Watcher badge.
 */
export async function applyAdminUserRestrictionFromCommunityReport(
  adminClient: SupabaseClient,
  adminUserId: string,
  reportId: number,
  action: AdminCommunityReportRestrictionAction,
  durationSeconds: number | null,
  reason: string | null,
): Promise<AdminUserRestrictionResult> {
  if (typeof adminUserId !== "string" || !adminUserId.trim()) {
    throw new AdminInputError("An administrator ID is required.");
  }

  if (!Number.isSafeInteger(reportId) || reportId <= 0) {
    throw new AdminInputError("A valid Community Report ID is required.");
  }

  if (
    action !== "mute" &&
    action !== "ban_temporary" &&
    action !== "ban_permanent"
  ) {
    throw new AdminInputError(
      "Community Reports support mute and ban actions only.",
    );
  }

  const data = await callAdminUserRestrictionRpc(
    adminClient,
    "admin_set_user_restriction_from_community_report",
    {
      p_admin_user_id: adminUserId,
      p_report_id: reportId,
      p_action: action,
      p_duration_seconds: durationSeconds,
      p_reason: reason,
    },
  );

  const result = parseAdminUserRestrictionResult(
    data,
    action,
  );

  await syncAuthBanAfterRestriction(
    adminClient,
    result,
    "Community Report restriction",
  );

  return result;
}

export async function getAdminUserModerationHistory(
  client: SupabaseClient,
  userId: string,
): Promise<AdminUserModerationHistoryItem[]> {
  const moderationActionKeys = [
    "user_muted",
    "user_unmuted",
    "user_temporarily_banned",
    "user_permanently_banned",
    "user_unbanned",
    // Retain compatibility with older Auth-only ban audit entries.
    "user_banned",
  ];

  const { data, error } = await client
    .from("admin_audit_logs")
    .select(
      [
        "id",
        "action_key",
        "action_title",
        "description",
        "admin_display_name",
        "occurred_at",
        "metadata",
      ].join(", "),
    )
    .eq("target_type", "user")
    .eq("target_id", userId)
    .in("action_key", moderationActionKeys)
    .order("occurred_at", { ascending: false })
    .limit(100);

  if (error) throw error;

  // admin_audit_logs is not consistently represented in generated Supabase
  // table typings. Treat its selected rows as unknown and validate every field.
  const rawRows: unknown = data;

  if (!Array.isArray(rawRows)) {
    throw new Error("Moderation history returned incomplete data.");
  }

  return rawRows.map((rawRow: unknown) => {
    if (!isPlainRecord(rawRow)) {
      throw new Error("Moderation history returned an invalid record.");
    }

    const {
      id,
      action_key: actionKey,
      action_title: actionTitle,
      description,
      admin_display_name: adminDisplayName,
      occurred_at: occurredAt,
      metadata,
    } = rawRow;

    if (
      typeof id !== "string" ||
      typeof actionKey !== "string" ||
      typeof actionTitle !== "string" ||
      typeof occurredAt !== "string" ||
      !isNullableDatabaseString(description) ||
      !isNullableDatabaseString(adminDisplayName)
    ) {
      throw new Error("Moderation history returned an invalid record.");
    }

    return {
      id,
      actionKey,
      title: actionTitle,
      description: description ?? "",
      adminDisplayName: adminDisplayName?.trim() || "Administrator",
      occurredAt,
      metadata: isPlainRecord(metadata) ? metadata : {},
    };
  });
}
