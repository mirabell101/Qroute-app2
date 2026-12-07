import { useMemo, useState } from "react";
import { ArrowLeft, Bell, CheckCheck, CircleCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useNotifications } from "@/components/notifications/NotificationContext";

type Filter = "all" | "unread";
export default function UserNotifications({ currentUserId: _currentUserId, isAdmin: _isAdmin = false }: { currentUserId: string; isAdmin?: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const navigate = useNavigate();
  const visible = useMemo(() => notifications.filter((item) => filter === "all" || !item.read), [notifications, filter]);

  return (
    <main className="min-h-screen w-full bg-[#F7F8FC]">
      <section className="min-h-screen w-full px-4 pb-12 pt-8 sm:px-8 lg:px-12">
        <div className="mx-auto max-w-4xl">
          {/* TOP NAVIGATION (maximized screens only) */}
          <div className="hidden lg:fixed lg:left-[80px] lg:top-[64px] lg:z-20 lg:block">
            <button
              type="button"
              onClick={() => navigate("/home")}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#12395A] transition hover:bg-white"
            >
              <ArrowLeft size={18} />
              Back to Home
            </button>
          </div>

          {/* PAGE INTRODUCTION — matches the Badges page heading layout */}
          <div className="mt-2 mb-7 lg:mt-12 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-sm font-semibold uppercase tracking-[0.18em] text-[#6355F5]">
                Updates
              </p>
              <h1 className="mt-2 text-3xl font-bold tracking-tight text-[#12395A] sm:text-4xl">
                Notifications
              </h1>
              <p className="mt-2 text-sm text-gray-500">
                Stay updated with your QRoute activity.
              </p>
            </div>

            <button
              type="button"
              onClick={markAllAsRead}
              disabled={unreadCount === 0}
              className="mb-1 flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 shadow-sm hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CheckCheck size={15} />
              Mark All as Read
            </button>
          </div>

          <div className="mt-6 flex items-center justify-between border-b border-gray-200">
            <div className="flex gap-6">
              <button type="button" onClick={() => setFilter("all")} className={`border-b-2 px-1 pb-3 text-sm font-semibold ${filter === "all" ? "border-[#6355F5] text-[#6355F5]" : "border-transparent text-gray-500"}`}>All <span className="ml-1 text-xs text-gray-400">{notifications.length}</span></button>
              <button type="button" onClick={() => setFilter("unread")} className={`border-b-2 px-1 pb-3 text-sm font-semibold ${filter === "unread" ? "border-[#6355F5] text-[#6355F5]" : "border-transparent text-gray-500"}`}>Unread <span className="ml-1 text-xs text-gray-400">{unreadCount}</span></button>
            </div>
          </div>
          <div className="mt-4 space-y-3">
            {visible.length ? visible.map((item) => (
              <article key={item.id} className={`flex gap-3 rounded-xl border p-3 sm:gap-4 sm:p-4 shadow-sm transition-colors ${item.read ? "border-gray-100 bg-white" : "border-[#E5E2FF] bg-[#FBFAFF]"}`}>
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center self-start rounded-full bg-[#EEEDFF] text-[#6355F5]"><Bell size={17} /></span>
                <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-sm font-semibold text-gray-800">{item.title}</h2>{!item.read && <span className="rounded-full bg-[#EEEDFF] px-2 py-0.5 text-[10px] font-semibold text-[#6355F5]">NEW</span>}</div><p className="mt-1 text-sm leading-relaxed text-gray-600">{item.message}</p><p className="mt-2 text-xs text-gray-400">{item.createdAt}</p></div>
                {!item.read && <button type="button" onClick={() => markAsRead(item.id)} aria-label={`Mark ${item.title} as read`} className="self-center whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold text-[#6355F5] hover:bg-[#EEEDFF]"><CircleCheck size={14} className="inline sm:mr-1" /><span className="hidden sm:inline">Mark read</span></button>}
              </article>
            )) : <div className="rounded-xl border border-dashed border-gray-300 bg-white px-6 py-14 text-center"><CheckCheck className="mx-auto text-gray-300" size={30} /><h2 className="mt-3 text-sm font-semibold text-gray-700">You're all caught up</h2><p className="mt-1 text-xs text-gray-500">There are no unread notifications right now.</p></div>}
          </div>
          <p className="mt-6 text-center text-[11px] text-gray-400">You've reached the end of your notifications. We'll let you know when there's something new!</p>
          {/* BACK TO HOME (below the content, smaller screens only) */}
          <div className="mt-4 flex justify-center lg:hidden">
            <button
              type="button"
              onClick={() => navigate("/home")}
              className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-[#12395A] transition hover:bg-white"
            >
              <ArrowLeft size={18} />
              Back to Home
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
