import "jsr:@supabase/functions-js/edge-runtime.d.ts";

import { withSupabase } from "jsr:@supabase/server@^1";

interface ExpirationRpcResult {
  expiredBansCount?: number;
  expiredMutesCount?: number;
  expiredBanUserIds?: string[];
  expiredMuteUserIds?: string[];
  processedAt?: string;
}

Deno.serve(
  withSupabase(
    { auth: ["secret"] },
    async (req, ctx) => {
      try {
        if (req.method !== "POST") {
          return new Response(
            JSON.stringify({
              status: "error",
              message: "Only POST requests are allowed.",
            }),
            {
              headers: { "Content-Type": "application/json" },
              status: 405,
            },
          );
        }

        const { data, error } = await ctx.supabaseAdmin.rpc(
          "expire_user_moderation_restrictions",
        );

        if (error) {
          console.error(
            "[expire-user-moderation] RPC execution failed:",
            error.message,
          );

          return new Response(
            JSON.stringify({
              status: "error",
              message: "Failed to expire user moderation restrictions.",
            }),
            {
              headers: { "Content-Type": "application/json" },
              status: 500,
            },
          );
        }

        const result = (data ?? {}) as ExpirationRpcResult;
        const expiredBanUserIds = Array.isArray(result.expiredBanUserIds)
          ? result.expiredBanUserIds.filter(
              (id): id is string => typeof id === "string" && id.length > 0,
            )
          : [];

        let authSyncedCount = 0;
        const authSyncFailures: Array<{ userId: string; error: string }> = [];

        for (const userId of expiredBanUserIds) {
          const { error: authError } =
            await ctx.supabaseAdmin.auth.admin.updateUserById(userId, {
              ban_duration: "none",
            });

          if (authError) {
            console.error(
              `[expire-user-moderation] Auth unban sync failed for ${userId}:`,
              authError.message,
            );
            authSyncFailures.push({
              userId,
              error: authError.message,
            });
          } else {
            authSyncedCount += 1;
          }
        }

        return new Response(
          JSON.stringify({
            status: authSyncFailures.length > 0 ? "partial" : "ok",
            expiredBansCount: result.expiredBansCount ?? 0,
            expiredMutesCount: result.expiredMutesCount ?? 0,
            expiredBanUserIds,
            expiredMuteUserIds: Array.isArray(result.expiredMuteUserIds)
              ? result.expiredMuteUserIds
              : [],
            authSyncedCount,
            authSyncFailures,
            processedAt: result.processedAt ?? new Date().toISOString(),
          }),
          {
            headers: { "Content-Type": "application/json" },
            status: 200,
          },
        );
      } catch (error) {
        console.error("[expire-user-moderation] Unexpected error:", error);

        return new Response(
          JSON.stringify({
            status: "error",
            message: "Moderation expiration encountered an unexpected error.",
          }),
          {
            headers: { "Content-Type": "application/json" },
            status: 500,
          },
        );
      }
    },
  ),
);
