import type { SupabaseClient } from "@supabase/supabase-js";

import { getRecentAdminAuditLogsWithClient } from "../adminAudit.ts";
import type {
  AdminRecentActivityItem,
  AdminSummary,
} from "./types.ts";

const recentActivityLimit = 5;

export async function getAdminSummary(
  client: SupabaseClient,
  reportClient: SupabaseClient,
): Promise<AdminSummary> {
  const [
    userRolesResult,
    routesResult,
    communityPostsResult,
    reportsCountResult,
  ] = await Promise.all([
    client
      .from("user_roles")
      .select("user_id")
      .eq("role", "registered_user"),
    client
      .from("routes")
      .select("id", { count: "exact", head: true })
      .eq("is_deleted", false),
    client
      .from("community_posts")
      .select("id", { count: "exact", head: true }),
    reportClient
      .from("community_reports")
      .select("id", { count: "exact", head: true }),
  ]);

  if (userRolesResult.error) throw userRolesResult.error;
  if (routesResult.error) throw routesResult.error;
  if (communityPostsResult.error) throw communityPostsResult.error;

  if (
    !Array.isArray(userRolesResult.data) ||
    routesResult.count === null ||
    communityPostsResult.count === null
  ) {
    throw new Error("Admin summary returned incomplete database results.");
  }

  const registeredUserIds = new Set<string>();

  for (const row of userRolesResult.data) {
    if (typeof row.user_id !== "string" || !row.user_id) {
      throw new Error("Admin summary returned an invalid user-role record.");
    }

    registeredUserIds.add(row.user_id);
  }

  // Report totals are auxiliary; a report-count failure does not hide the dashboard.
  let reports: number | null = null;

  if (reportsCountResult.error) {
    console.warn(
      "[admin] Report totals are unavailable:",
      reportsCountResult.error.message,
    );
  } else if (reportsCountResult.count !== null) {
    reports = reportsCountResult.count;
  }

  // Dashboard Recent Activity continues to come exclusively from audit logs.
  let recentActivity: AdminRecentActivityItem[] | null = null;

  try {
    recentActivity = await getRecentAdminAuditLogsWithClient(
      client,
      recentActivityLimit,
    );
  } catch (error: unknown) {
    console.warn(
      "[admin] Recent audit activity is unavailable:",
      error instanceof Error ? error.message : error,
    );
  }

  return {
    registeredUsers: registeredUserIds.size,
    routes: routesResult.count,
    communityPosts: communityPostsResult.count,
    reports,
    recentActivity,
  };
}
