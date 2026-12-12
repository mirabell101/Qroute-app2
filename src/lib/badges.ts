import { supabase } from "@/lib/supabase";

export const QROUTE_BADGE_KEYS = [
  "community_voice",
  "route_poster",
  "community_watcher",
  "route_builder",
  "nice_try",
] as const;

export type QRouteBadgeKey = (typeof QROUTE_BADGE_KEYS)[number];

export interface QRouteBadgeAward {
  badgeKey: QRouteBadgeKey;
  earnedAt: string;
}

export interface QRouteBadgeCollection {
  activeBadgeKeys: QRouteBadgeKey[];
  awards: QRouteBadgeAward[];
}

function isQRouteBadgeKey(value: string): value is QRouteBadgeKey {
  return (QROUTE_BADGE_KEYS as readonly string[]).includes(value);
}

/**
 * Loads the active QRoute badge catalog and the current user's awards.
 *
 * This uses the authenticated Supabase client. RLS remains responsible
 * for ensuring that a user can only read their own award records.
 */
export async function getQRouteBadgeCollection(
  expectedUserId: string,
): Promise<QRouteBadgeCollection> {
  if (!expectedUserId.trim()) {
    throw new Error("Please sign in to view your badges.");
  }

  // Do not load badge data for a different or stale account session.
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();

  if (sessionError) {
    throw new Error(sessionError.message);
  }

  if (sessionData.session?.user.id !== expectedUserId) {
    throw new Error(
      "The active account changed. Please refresh and try again.",
    );
  }

  const [definitionsResult, awardsResult] = await Promise.all([
    supabase
      .from("badge_definitions")
      .select("id, badge_key")
      .eq("is_active", true)
      .order("display_order", { ascending: true }),

    supabase
      .from("user_badge_awards")
      .select("badge_id, earned_at")
      .eq("user_id", expectedUserId)
      .order("earned_at", { ascending: true }),
  ]);

  if (definitionsResult.error) {
    throw new Error(definitionsResult.error.message);
  }

  if (awardsResult.error) {
    throw new Error(awardsResult.error.message);
  }

  const activeBadgeKeys = new Set<QRouteBadgeKey>();
  const badgeKeyById = new Map<string, QRouteBadgeKey>();

  for (const definition of definitionsResult.data ?? []) {
    if (!isQRouteBadgeKey(definition.badge_key)) {
      continue;
    }

    activeBadgeKeys.add(definition.badge_key);
    badgeKeyById.set(definition.id, definition.badge_key);
  }

  const awardByBadgeKey = new Map<QRouteBadgeKey, string>();

  for (const award of awardsResult.data ?? []) {
    const badgeKey = badgeKeyById.get(award.badge_id);

    if (badgeKey && !awardByBadgeKey.has(badgeKey)) {
      awardByBadgeKey.set(badgeKey, award.earned_at);
    }
  }

  return {
    activeBadgeKeys: [...activeBadgeKeys],
    awards: [...awardByBadgeKey.entries()].map(
      ([badgeKey, earnedAt]) => ({
        badgeKey,
        earnedAt,
      }),
    ),
  };
}