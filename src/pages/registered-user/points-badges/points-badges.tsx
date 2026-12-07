
import {
  ArrowLeft,
  Award,
  Coins,
  FileText,
  Radio,
  Crown,
  Trophy,
  Sparkles,
  MessageCircle,
  Gift,
  Medal,
} from "lucide-react";
import { useNavigate } from "react-router-dom";

const badges = [
  {
    name: "First Post",
    tier: "Bronze",
    description: "Publish your first route status post.",
    requirement: "Publish 1 route status post",
    icon: FileText,
    color: "text-amber-700",
    background: "bg-amber-50",
  },
  {
    name: "Route Poster",
    tier: "Silver",
    description: "Share route condition updates with the community.",
    requirement: "Publish 25 route condition posts",
    icon: MessageCircle,
    color: "text-slate-500",
    background: "bg-slate-100",
  },
  {
    name: "Traffic Broadcaster",
    tier: "Gold",
    description: "Help commuters through real-time traffic updates.",
    requirement: "Post 10 real-time live route updates",
    icon: Radio,
    color: "text-yellow-600",
    background: "bg-yellow-50",
  },
  {
    name: "Content Master",
    tier: "Platinum",
    description: "Become a consistent route information contributor.",
    requirement: "Publish 100 route posts",
    icon: Crown,
    color: "text-violet-600",
    background: "bg-violet-50",
  },
  {
    name: "QRoute Legend",
    tier: "Diamond",
    description: "Reach an outstanding posting points milestone.",
    requirement: "Earn 2,500 posting points",
    icon: Trophy,
    color: "text-sky-600",
    background: "bg-sky-50",
  },
];

const activities = [
  {
    title: "Published Route Status Post",
    description: "Route posting activity",
    icon: FileText,
  },
  {
    title: "Community Reacted to Route Post",
    description: "Community engagement",
    icon: MessageCircle,
  },
  {
    title: "Posted Traffic Condition Update",
    description: "Live route update",
    icon: Radio,
  },
  {
    title: "Daily Posting Bonus Claimed",
    description: "Daily posting reward",
    icon: Gift,
  },
];

export default function PointsBadges() {
  const navigate = useNavigate();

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
            QRoute Points and Badges
          </h1>

          <p className="mt-2 text-sm text-gray-500">
            Keep sharing route updates and earn achievements in QRoute.
          </p>
        </div>

        {/* MEMBER OVERVIEW */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">

            {/* MEMBER MEDAL */}
            <div className="flex shrink-0 justify-center sm:justify-start">
              <div className="flex h-24 w-24 items-center justify-center rounded-full border-[5px] sm:h-28 sm:w-28 border-[#E5EAF0] bg-[#F5F8FC] text-[#315D85]">
                <Medal size={66} strokeWidth={1.5} />
              </div>
            </div>

            {/* MEMBER DETAILS */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-xl font-bold text-[#12395A] sm:text-2xl">
                  Your Membership
                </h2>

                <span className="rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs font-semibold text-gray-500">
                  Level — 
                </span>
              </div>

              <p className="mt-1 text-sm text-gray-500">
                Your posting achievements and membership progress.
              </p>

              {/* MEMBERSHIP PROGRESS */}
              <div className="mt-5">
                <div className="h-2.5 overflow-hidden rounded-full bg-gray-200">
                  <div className="h-full w-0 rounded-full bg-[#12395A]" />
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <p className="text-gray-500">
                    Membership progress: <strong>Awaiting data</strong>
                  </p>

                  <p className="text-gray-500">
                    Next Level: <strong>—</strong>
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* MEMBER STATISTICS */}
          <div className="mt-7 grid grid-cols-1 gap-3 border-t border-gray-100 pt-6 sm:grid-cols-3">
            <div className="rounded-xl border border-gray-100 bg-[#F8FAFD] p-4 text-center">
              <p className="text-sm text-gray-500">Total Earned</p>
              <p className="mt-1 text-xl font-bold text-[#12395A]">
                —
              </p>
              <p className="text-xs text-gray-400">QPoints</p>
            </div>

            <div className="rounded-xl border border-gray-100 bg-[#F8FAFD] p-4 text-center">
              <p className="text-sm text-gray-500">Posts Published</p>
              <p className="mt-1 text-xl font-bold text-[#12395A]">
                —
              </p>
              <p className="text-xs text-gray-400">Posts</p>
            </div>

            <div className="rounded-xl border border-gray-100 bg-[#F8FAFD] p-4 text-center">
              <p className="text-sm text-gray-500">Unlocked Badges</p>
              <p className="mt-1 text-xl font-bold text-[#1687B5]">
                — / 5
              </p>
              <p className="text-xs text-gray-400">Achievements</p>
            </div>
          </div>
        </section>

        {/* BADGE MATRIX */}
        <section className="mt-7 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-[#12395A]">
              Your Badges
            </h2>

            <p className="mt-1 text-sm text-gray-500">
              Complete posting milestones to unlock new achievements.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {badges.map((badge, index) => {
              const Icon = badge.icon;

              return (
                <article
                  key={badge.name}
                  className={`rounded-xl border border-gray-200 bg-white p-5 transition hover:shadow-md ${
                    index === 4 ? "md:col-span-2" : ""
                  }`}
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

                        <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-500">
                          Awaiting data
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

                        <div className="mt-3 h-2 overflow-hidden rounded-full bg-gray-100">
                          <div className="h-full w-0 rounded-full bg-[#6355F5]" />
                        </div>

                        <p className="mt-2 text-xs text-gray-400">
                          Progress will appear once connected to your account.
                        </p>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* POSTING ACTIVITY */}
        <section className="mt-7 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-7">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F0EDFF] text-[#6355F5]">
              <Sparkles size={24} />
            </div>

            <div>
              <h2 className="text-lg font-bold text-[#12395A]">
                Posting Activity
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                Your recent activities and posting contributions.
              </p>
            </div>
          </div>

          <div className="mt-6 rounded-xl border border-dashed border-gray-200 bg-[#F8FAFD] px-5 py-10 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F0EDFF] text-[#6355F5]">
              <Sparkles size={24} />
            </div>

            <h3 className="mt-4 text-sm font-semibold text-[#12395A]">
              No activity yet
            </h3>

            <p className="mt-1 text-sm text-gray-500">
              Your posting activity will appear here once connected.
            </p>
          </div>
        </section>

        {/* FOOTER */}
        <p className="py-8 text-center text-xs text-gray-400">
          QRoute Poster Achievements
        </p>
      </div>
    </main>
  );
}
