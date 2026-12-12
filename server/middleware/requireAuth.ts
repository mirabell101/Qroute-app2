
import type { RequestHandler } from "express";

import {
  getSupabaseAdminClient,
  getSupabaseClientForAccessToken,
} from "../supabaseClient.ts";
import {
  formatBanMessage,
  getEffectiveUserModerationStatus,
} from "../moderationStatus.ts";

interface UserModerationState {
  is_banned: boolean;
  is_permanent_ban: boolean;
  ban_expires_at: string | null;
  is_muted: boolean;
  mute_expires_at: string | null;
}

interface EffectiveRestrictions {
  isBanned: boolean;
  isMuted: boolean;
}

function isActiveRestriction(
  enabled: boolean,
  expiresAt: string | null,
  now: number,
  permanent = false,
): boolean {
  if (!enabled) return false;

  if (permanent || expiresAt === null) {
    return true;
  }

  const expiration = new Date(expiresAt).getTime();

  // Fail closed for invalid expiry data.
  return !Number.isFinite(expiration) || expiration > now;
}


async function getEffectiveUserRestrictions(
  userId: string,
): Promise<EffectiveRestrictions> {
  const { data, error } = await getSupabaseAdminClient()
    .from("user_moderation")
    .select(
      [
        "is_banned",
        "is_permanent_ban",
        "ban_expires_at",
        "is_muted",
        "mute_expires_at",
      ].join(", "),
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  /**
   * The generated Supabase database typings may not contain
   * the user_moderation table definition.
   *
   * Treat the response as untrusted data and validate it
   * before accessing individual columns.
   */
  const rawData: unknown = data;

  if (rawData === null) {
    return {
      isBanned: false,
      isMuted: false,
    };
  }

  if (
    typeof rawData !== "object" ||
    Array.isArray(rawData)
  ) {
    throw new Error(
      "The account moderation query returned an invalid record.",
    );
  }

  const record = rawData as Record<string, unknown>;

  if (
    typeof record.is_banned !== "boolean" ||
    typeof record.is_permanent_ban !== "boolean" ||
    typeof record.is_muted !== "boolean" ||
    !(
      record.ban_expires_at === null ||
      typeof record.ban_expires_at === "string"
    ) ||
    !(
      record.mute_expires_at === null ||
      typeof record.mute_expires_at === "string"
    )
  ) {
    throw new Error(
      "The account moderation record contains invalid restriction data.",
    );
  }

  const state: UserModerationState = {
    is_banned: record.is_banned,
    is_permanent_ban: record.is_permanent_ban,
    ban_expires_at: record.ban_expires_at,
    is_muted: record.is_muted,
    mute_expires_at: record.mute_expires_at,
  };

  const now = Date.now();

  return {
    isBanned: isActiveRestriction(
      state.is_banned,
      state.ban_expires_at,
      now,
      state.is_permanent_ban,
    ),

    isMuted: isActiveRestriction(
      state.is_muted,
      state.mute_expires_at,
      now,
    ),
  };
}


const requireAuth: RequestHandler = async (
  req,
  res,
  next,
) => {
  const authorization = req.headers.authorization;

  res.setHeader("Cache-Control", "no-store");

  if (!authorization?.startsWith("Bearer ")) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });

    return;
  }

  const accessToken = authorization.slice(7).trim();

  if (!accessToken) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });

    return;
  }

  try {
    const authClient =
      getSupabaseClientForAccessToken(accessToken);

    const {
      data: { user },
      error,
    } = await authClient.auth.getUser(accessToken);

    if (error || !user) {
      res.status(401).json({
        success: false,
        message: "Invalid or expired access token.",
      });

      return;
    }

<<<<<<< HEAD
    if (process.env.SUPABASE_SECRET_KEY) {
      const moderation = await getEffectiveUserModerationStatus(
        getSupabaseAdminClient(),
        user.id,
      );

      if (moderation.isBanned) {
        res.status(403).json({
          success: false,
          code: "ACCOUNT_BANNED",
          message: formatBanMessage(moderation),
        });

        return;
      }
    }

    /**
     * These values are attached only after Supabase
     * independently verifies the supplied access token.
     *
     * Preserve the existing locals for compatibility with
     * all downstream routes and middleware.
     */
=======
    // The token must be verified before checking its owner
    // against the authoritative moderation record.
    let restrictions: EffectiveRestrictions;

    try {
      restrictions = await getEffectiveUserRestrictions(user.id);
    } catch (error: unknown) {
      console.error(
        "[auth] Account restriction verification failed:",
        error instanceof Error
          ? error.message
          : "Unknown moderation lookup error.",
      );

      // Fail closed. Do not allow protected API access
      // when the account's restriction state is unknown.
      res.status(503).json({
        success: false,
        code: "ACCOUNT_STATUS_UNAVAILABLE",
        message:
          "Unable to verify your account status. Please try again.",
      });

      return;
    }

    if (restrictions.isBanned) {
      const message =
        restrictions.isBanned && restrictions.isMuted
          ? "Your account is currently muted and banned."
          : restrictions.isMuted
            ? "Your account is currently muted and cannot access QRoute."
            : "Your account is currently banned and cannot access QRoute.";

      res.status(403).json({
        success: false,
        code: "ACCOUNT_RESTRICTED",
        message,
        restrictions: {
          isMuted: restrictions.isMuted,
          isBanned: restrictions.isBanned,
        },
      });

      return;
    }

    // Preserve all existing authenticated request locals.
>>>>>>> 1a60dfd1c321ef1d8515d6a3f1d0fda6b68579c5
    res.locals.user = user;
    res.locals.userId = user.id;
    res.locals.authenticatedUserId = user.id;
    res.locals.accessToken = accessToken;

    next();
  } catch (error: unknown) {
    console.error(
      "[auth] Token validation failed:",
      error instanceof Error
        ? error.message
        : "Unknown authentication error",
    );

    res.status(500).json({
      success: false,
      message: "Unable to authenticate the request.",
    });
  }
};

export default requireAuth;
