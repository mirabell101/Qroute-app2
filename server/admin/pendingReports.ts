
import type { SupabaseClient } from "@supabase/supabase-js";

export interface AdminPendingReportCounts {
  communityPendingCount: number;
  mapPendingCount: number;
  totalPendingCount: number;
}

function parsePendingCount(
  value: number | null,
  label: string,
): number {
  const count = value ?? 0;

  if (!Number.isSafeInteger(count) || count < 0) {
    throw new Error(
      `Unable to retrieve a valid ${label} pending report count.`,
    );
  }

  return count;
}

/**
 * Retrieves the complete pending counts for both report systems.
 *
 * Community Reports use the authenticated administrator client,
 * preserving their existing RLS behavior.
 *
 * Map Reports use the trusted server-side admin client, matching
 * the existing complete Map Reports moderation queue.
 *
 * Only aggregate counts are returned. No report records are loaded.
 */
export async function getAdminPendingReportCounts(
  authenticatedClient: SupabaseClient,
  adminClient: SupabaseClient,
): Promise<AdminPendingReportCounts> {
  const [communityResult, mapResult] = await Promise.all([
    authenticatedClient
      .from("community_reports")
      .select("id", { count: "exact", head: true })
      .eq("status", "Pending"),

    adminClient
      .from("map_reports")
      .select("id", { count: "exact", head: true })
      .eq("status", "Pending"),
  ]);

  if (communityResult.error) {
    throw communityResult.error;
  }

  if (mapResult.error) {
    throw mapResult.error;
  }

  const communityPendingCount = parsePendingCount(
    communityResult.count,
    "Community Reports",
  );

  const mapPendingCount = parsePendingCount(
    mapResult.count,
    "Map Reports",
  );

  return {
    communityPendingCount,
    mapPendingCount,
    totalPendingCount:
      communityPendingCount + mapPendingCount,
  };
}
