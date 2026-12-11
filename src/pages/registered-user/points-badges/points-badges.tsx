import { useEffect, useState } from "react";
import {
  ArrowLeft,
  FileText,
  Medal,
  MessageCircle,
  Route,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useAccountProfile } from "@/components/account/accountProfileStore";
import {
  getQRouteBadgeCollection,
  type QRouteBadgeKey,
} from "@/lib/badges";

type BadgeDefinition = {
  badgeKey: QRouteBadgeKey;
  name: string;
  tier: string;
  description: string;
  requirement: string;
  eligibilityNote?: string;
  icon: LucideIcon;
  color: string;
  background: string;
};

const badges: BadgeDefinition[] = [
  {
    badgeKey: "community_voice",
    name: "Community Voice",
    tier: "Bronze",
    description:
      "Start sharing helpful transportation updates and information with the QRoute community.",
    requirement: "Publish at least 1 Community post",
    icon: MessageCircle,
    color: "text-amber-700",
    background: "bg-amber-50",
  },
  {
    badgeKey: "route_poster",
    name: "Route Poster",
    tier: "Silver",
    description:
      "Become an active member of the QRoute community by consistently sharing useful updates.",
    requirement: "Publish at least 25 Community posts",
    icon: FileText,
    color: "text-slate-500",
    background: "bg-slate-100",
  },
  {
    badgeKey: "community_watcher",
    name: "Community Watcher",
    tier: "Gold",
    description:
      "Help maintain a safer and more accurate QRoute community by reporting issues that result in actual administrative action.",
    requirement:
      "Have at least 1 submitted report result in a successful administrative action",
    eligibilityNote:
      "Qualifying actions include archiving a reported route, stop, or terminal; hiding or deleting a reported Community post through Reports Management; and applying a new mute or ban through the exact Community Report. When reports for the same target are grouped for one moderation decision, every distinct reporter can qualify. Reviewing or dismissing a report, restoring an archived target, or applying a restriction through User Management does not count. Comment hide/delete actions can qualify once that moderation functionality is implemented.",
    icon: ShieldCheck,
    color: "text-blue-600",
    background: "bg-blue-50",
  },
  {
    badgeKey: "route_builder",
    name: "Route Builder",
    tier: "Platinum",
    description:
      "Help expand and improve QRoute's transportation information through approved route and terminal contributions.",
    requirement:
      "Have at least 1 eligible route or terminal contribution approved",
    eligibilityNote:
      "Includes an approved standalone new route, an approved standalone new terminal, or the canonical structural proposal for an existing route once its changes have been successfully applied. Standalone stop submissions, photo-only proposals, and duplicate proposals dismissed in favor of another contributor's accepted proposal do not qualify.",
    icon: Route,
    color: "text-emerald-600",
    background: "bg-emerald-50",
  },
  {
    badgeKey: "nice_try",
    name: "Nice Try",
    tier: "Bronze",
    description:
      "Recognize the effort and initiative of members who submit improvements to QRoute, even when their proposals are not accepted.",
    requirement:
      "Have at least 1 eligible contribution explicitly rejected by an administrator",
    eligibilityNote:
      "Only an explicit rejection of an eligible standalone route or terminal contribution, or the canonical structural route-change proposal, qualifies. Automatically dismissed duplicate proposals, conflicted proposals, withdrawn proposals, and photo-only proposals do not count.",
    icon: Medal,
    color: "text-violet-600",
    background: "bg-violet-50",
  },
];

function formatEarnedDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-PH", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

export default function PointsBadges() {
  const navigate = useNavigate();
  const { userId } = useAccountProfile();

  const [activeBadgeKeys, setActiveBadgeKeys] = useState<QRouteBadgeKey[]>([]);
  const [earnedAtByBadgeKey, setEarnedAtByBadgeKey] = useState<
    Partial<Record<QRouteBadgeKey, string>>
  >({});

  const [isBadgeLoading, setIsBadgeLoading] = useState(false);
  const [badgeDataReady, setBadgeDataReady] = useState(false);
  const [badgeError, setBadgeError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let active = true;

    setBadgeDataReady(false);
    setBadgeError(null);
    setActiveBadgeKeys([]);
    setEarnedAtByBadgeKey({});

    if (!userId) {
      setIsBadgeLoading(false);

      return () => {
        active = false;
      };
    }

    setIsBadgeLoading(true);

    void getQRouteBadgeCollection(userId)
      .then((collection) => {
        if (!active) return;

        const nextAwards: Partial<Record<QRouteBadgeKey, string>> = {};

        for (const award of collection.awards) {
          nextAwards[award.badgeKey] = award.earnedAt;
        }

        setActiveBadgeKeys(collection.activeBadgeKeys);
        setEarnedAtByBadgeKey(nextAwards);
        setBadgeDataReady(true);
        setBadgeError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;

        setBadgeDataReady(false);
        setBadgeError(
          error instanceof Error
            ? error.message
            : "Unable to load your QRoute badges.",
        );
      })
      .finally(() => {
        if (active) {
          setIsBadgeLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [userId, retryCount]);

  const visibleBadges = badgeDataReady
    ? badges.filter((badge) => activeBadgeKeys.includes(badge.badgeKey))
    : badges;

  const earnedBadgeCount = visibleBadges.filter(
    (badge) => Boolean(earnedAtByBadgeKey[badge.badgeKey]),
  ).length;

  const badgeAwardHistory = visibleBadges
    .flatMap((badge) => {
      const earnedAt = earnedAtByBadgeKey[badge.badgeKey];

      return earnedAt ? [{ badge, earnedAt }] : [];
    })
    .sort(
      (first, second) =>
        new Date(second.earnedAt).getTime() -
        new Date(first.earnedAt).getTime(),
    );

  function getBadgeStatus(badgeKey: QRouteBadgeKey): string {
    if (isBadgeLoading) return "Loading";
    if (!userId) return "Sign in";
    if (badgeError) return "Unavailable";
    if (!badgeDataReady) return "Loading";

    return earnedAtByBadgeKey[badgeKey] ? "Earned" : "Locked";
  }

  return (
    <main className="min-h-screen bg-[#F5F8FC] px-4 py-6 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-[1050px]">
        {/* TOP NAVIGATION */}
        <div className="mb-2 lg:fixed lg:left-[80px] lg:top-[64px] lg:z-20 lg:mb-0">
          <button
            type="button"
            onClick={() => navigate("/home")}
            className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#12395A] transition hover:bg-white"
          >
            <ArrowLeft size={18} />
            Back to Home
          </button>
        </div>

        {/* PAGE INTRODUCTION */}
        <div className="mt-2 mb-7 lg:mt-12">
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#6355F5]">
            Achievements
          </p>

          <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#12395A] sm:text-4xl">
            QRoute Badges
          </h1>

          <p className="mt-2 text-sm text-gray-500">
            Earn recognition through community participation, meaningful
            reports, and transportation contributions.
          </p>
        </div>

        {/* BADGE COLLECTION OVERVIEW */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            {/* MEMBER MEDAL */}
            <div className="flex shrink-0 justify-center sm:justify-start">
              <div className="flex h-24 w-24 items-center justify-center rounded-full border-[5px] border-[#E5EAF0] bg-[#F5F8FC] text-[#315D85] sm:h-28 sm:w-28">
                <Medal size={66} strokeWidth={1.5} />
              </div>
            </div>

            {/* MEMBER DETAILS */}
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-bold text-[#12395A] sm:text-2xl">
                Your Badge Collection
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                Your badges are awarded automatically when your activity meets
                the eligibility requirements.
              </p>

              {badgeError && (
                <div
                  role="alert"
                  className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3"
                >
                  <p className="text-sm text-rose-700">{badgeError}</p>

                  <button
                    type="button"
                    onClick={() => setRetryCount((current) => current + 1)}
                    className="mt-2 text-sm font-semibold text-rose-700 underline underline-offset-2"
                  >
                    Try again
                  </button>
                </div>
              )}

              {!userId && (
                <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                  Sign in to view which badges you have earned.
                </p>
              )}
            </div>
          </div>

          {/* BADGE COLLECTION COUNTS */}
          <div className="mt-7 grid grid-cols-1 gap-3 border-t border-gray-100 pt-6 sm:grid-cols-2">
            <div className="rounded-xl border border-gray-100 bg-[#F8FAFD] p-4 text-center">
              <p className="text-sm text-gray-500">Badges Earned</p>
              <p className="mt-1 text-2xl font-bold text-[#1687B5]">
                {badgeDataReady ? earnedBadgeCount : "—"}
              </p>
              <p className="text-xs text-gray-400">Achievements</p>
            </div>

            <div className="rounded-xl border border-gray-100 bg-[#F8FAFD] p-4 text-center">
              <p className="text-sm text-gray-500">Available Badges</p>
              <p className="mt-1 text-2xl font-bold text-[#12395A]">
                {badgeDataReady ? visibleBadges.length : badges.length}
              </p>
              <p className="text-xs text-gray-400">Active achievements</p>
            </div>
          </div>
        </section>

        {/* BADGE COLLECTION */}
        <section className="mt-7 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-[#12395A]">
              Your Badges
            </h2>

            <p className="mt-1 text-sm text-gray-500">
              Unlock achievements by participating in the community, submitting
              actionable reports, and contributing to QRoute.
            </p>
          </div>

          {badgeDataReady && visibleBadges.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 bg-[#F8FAFD] px-5 py-8 text-center">
              <p className="text-sm font-semibold text-[#12395A]">
                No active badges are currently available.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {visibleBadges.map((badge) => {
                const Icon = badge.icon;
                const earnedAt = earnedAtByBadgeKey[badge.badgeKey];
                const status = getBadgeStatus(badge.badgeKey);
                const isEarned = status === "Earned";

                return (
                  <article
                    key={badge.badgeKey}
                    className="rounded-xl border border-gray-200 bg-white p-5 transition hover:shadow-md"
                  >
                    <div className="flex items-start gap-4">
                      <div
                        className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-xl ${badge.background} ${badge.color}`}
                      >
                        <Icon size={30} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-bold text-[#12395A]">
                              {badge.name}
                            </h3>

                            <p className="mt-0.5 text-xs font-semibold text-gray-400">
                              {badge.tier} Badge
                            </p>
                          </div>

                          <span
                            className={`rounded-full px-3 py-1 text-xs font-semibold ${
                              isEarned
                                ? "bg-emerald-50 text-emerald-700"
                                : "bg-gray-100 text-gray-500"
                            }`}
                          >
                            {status}
                          </span>
                        </div>

                        <p className="mt-3 text-sm leading-relaxed text-gray-500">
                          {badge.description}
                        </p>

                        <div className="mt-4">
                          <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">
                            Requirement
                          </p>

                          <p className="mt-1 text-sm font-medium text-gray-700">
                            {badge.requirement}
                          </p>

                          {badge.eligibilityNote && (
                            <div className="mt-3 rounded-lg bg-[#F8FAFD] p-3">
                              <p className="text-xs leading-relaxed text-gray-500">
                                {badge.eligibilityNote}
                              </p>
                            </div>
                          )}

                          <p className="mt-4 text-xs text-gray-400">
                            {isEarned && earnedAt
                              ? `Awarded on ${formatEarnedDate(earnedAt)}`
                              : isBadgeLoading
                                ? "Checking your badge status..."
                                : badgeError
                                  ? "Badge status could not be loaded."
                                  : !userId
                                    ? "Sign in to view your badge status."
                                    : "This badge is awarded automatically once its requirement is met."}
                          </p>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* BADGE AWARD HISTORY */}
        <section className="mt-7 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F0EDFF] text-[#6355F5]">
              <Sparkles size={24} />
            </div>

            <div>
              <h2 className="text-lg font-bold text-[#12395A]">
                Badge Award History
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                A record of the badges awarded to your account.
              </p>
            </div>
          </div>

          {isBadgeLoading ? (
            <div className="mt-6 rounded-xl border border-dashed border-gray-200 bg-[#F8FAFD] px-5 py-8 text-center">
              <p className="text-sm text-gray-500">
                Loading your badge awards...
              </p>
            </div>
          ) : badgeError ? (
            <div className="mt-6 rounded-xl border border-dashed border-gray-200 bg-[#F8FAFD] px-5 py-8 text-center">
              <p className="text-sm text-gray-500">
                Your badge award history is currently unavailable.
              </p>
            </div>
          ) : !userId ? (
            <div className="mt-6 rounded-xl border border-dashed border-gray-200 bg-[#F8FAFD] px-5 py-8 text-center">
              <p className="text-sm text-gray-500">
                Sign in to view your badge award history.
              </p>
            </div>
          ) : badgeDataReady && badgeAwardHistory.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-gray-200 bg-[#F8FAFD] px-5 py-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F0EDFF] text-[#6355F5]">
                <Sparkles size={24} />
              </div>

              <h3 className="mt-4 text-sm font-semibold text-[#12395A]">
                No badges earned yet
              </h3>

              <p className="mt-1 text-sm text-gray-500">
                Your earned badges will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {badgeAwardHistory.map(({ badge, earnedAt }) => {
                const Icon = badge.icon;

                return (
                  <div
                    key={badge.badgeKey}
                    className="flex items-center gap-3 rounded-xl border border-gray-100 bg-white p-4"
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${badge.background} ${badge.color}`}
                    >
                      <Icon size={21} />
                    </div>

                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[#12395A]">
                        {badge.name}
                      </h3>

                      <p className="mt-1 text-xs text-gray-500">
                        Earned {formatEarnedDate(earnedAt)}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* FOOTER */}
        <p className="py-8 text-center text-xs text-gray-400">
          QRoute Community and Contribution Badges
        </p>
      </div>
    </main>
  );
}