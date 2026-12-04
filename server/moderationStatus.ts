import type { SupabaseClient } from "@supabase/supabase-js";

export interface EffectiveUserModerationStatus {
  isBanned: boolean;
  isPermanentBan: boolean;
  banExpiresAt: string | null;
  banReason: string | null;
  isMuted: boolean;
  muteExpiresAt: string | null;
  muteReason: string | null;
}

const EMPTY_MODERATION_STATUS: EffectiveUserModerationStatus = {
  isBanned: false,
  isPermanentBan: false,
  banExpiresAt: null,
  banReason: null,
  isMuted: false,
  muteExpiresAt: null,
  muteReason: null,
};

function isTimestampActive(expiresAt: string | null, nowMs: number): boolean {
  if (expiresAt === null) {
    return true;
  }

  const parsed = new Date(expiresAt).getTime();
  // Fail closed if a stored expiration timestamp is malformed.
  return !Number.isFinite(parsed) || parsed > nowMs;
}

/**
 * Queries `user_moderation` and computes the user's effective ban and mute
 * state at `nowMs`, ensuring expired temporary restrictions do not continue
 * blocking the user even before scheduled cleanup runs.
 */
export async function getEffectiveUserModerationStatus(
  adminClient: SupabaseClient,
  userId: string,
  nowMs = Date.now(),
): Promise<EffectiveUserModerationStatus> {
  const { data, error } = await adminClient
    .from("user_moderation")
    .select(
      "is_banned, is_permanent_ban, ban_expires_at, ban_reason, is_muted, mute_expires_at, mute_reason",
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (!data) {
    return EMPTY_MODERATION_STATUS;
  }

  const isBanned =
    data.is_banned === true &&
    (data.is_permanent_ban === true ||
      isTimestampActive(
        typeof data.ban_expires_at === "string" ? data.ban_expires_at : null,
        nowMs,
      ));

  const isMuted =
    data.is_muted === true &&
    isTimestampActive(
      typeof data.mute_expires_at === "string" ? data.mute_expires_at : null,
      nowMs,
    );

  return {
    isBanned,
    isPermanentBan: isBanned && data.is_permanent_ban === true,
    banExpiresAt:
      isBanned && typeof data.ban_expires_at === "string"
        ? data.ban_expires_at
        : null,
    banReason:
      isBanned && typeof data.ban_reason === "string" && data.ban_reason.trim()
        ? data.ban_reason.trim()
        : null,
    isMuted,
    muteExpiresAt:
      isMuted && typeof data.mute_expires_at === "string"
        ? data.mute_expires_at
        : null,
    muteReason:
      isMuted && typeof data.mute_reason === "string" && data.mute_reason.trim()
        ? data.mute_reason.trim()
        : null,
  };
}

export function formatBanMessage(status: EffectiveUserModerationStatus): string {
  const base = status.isPermanentBan
    ? "Your account has been permanently banned."
    : status.banExpiresAt
      ? `Your account is temporarily banned until ${new Date(status.banExpiresAt).toUTCString()}.`
      : "Your account is currently banned.";

  return status.banReason ? `${base} Reason: ${status.banReason}` : base;
}

export function formatMuteMessage(status: EffectiveUserModerationStatus): string {
  const base = status.muteExpiresAt
    ? `Your account is muted from community interactions until ${new Date(status.muteExpiresAt).toUTCString()}.`
    : "Your account is currently muted from community interactions.";

  return status.muteReason ? `${base} Reason: ${status.muteReason}` : base;
}
