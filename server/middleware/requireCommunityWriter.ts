import type { RequestHandler } from "express";
import {
  getSupabaseAdminClient,
  getSupabaseClientForAccessToken,
} from "../supabaseClient.ts";
import {
  formatBanMessage,
  formatMuteMessage,
  getEffectiveUserModerationStatus,
} from "../moderationStatus.ts";

const requireCommunityWriter: RequestHandler = async (_req, res, next) => {
  const user = res.locals.user as { id: string } | undefined;
  const accessToken = res.locals.accessToken as string | undefined;

  if (!user?.id || !accessToken) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });
    return;
  }

  try {
    const supabase = getSupabaseClientForAccessToken(accessToken);
    const { data, error } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);

    if (error) {
      console.error("[community] Role lookup failed:", error.message);
      res.status(500).json({
        success: false,
        message: "Unable to verify account permissions.",
      });
      return;
    }

    const roles = (data ?? []).map((row) => row.role);
    const role = roles.includes("admin")
      ? "admin"
      : roles.includes("registered_user")
        ? "registered_user"
        : null;

    if (!role) {
      res.status(403).json({
        success: false,
        message: "A Registered User or Admin account is required.",
      });
      return;
    }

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

      if (moderation.isMuted) {
        res.status(403).json({
          success: false,
          code: "ACCOUNT_MUTED",
          message: formatMuteMessage(moderation),
        });
        return;
      }
    }

    res.locals.communitySupabase = supabase;
    res.locals.communityRole = role;
    next();
  } catch (error: unknown) {
    console.error("[community] Role authorization failed:", error);
    res.status(500).json({
      success: false,
      message: "Unable to verify account permissions.",
    });
  }
};

export default requireCommunityWriter;
