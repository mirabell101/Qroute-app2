import { useMemo, useState } from "react";
import { ArrowLeft, Bell, Check, CheckCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { AppSidebar } from "@/components/sidebar";
import { useNotifications } from "@/components/notifications/NotificationContext";

function formatDate(value: string) { return new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
export default function NotificationsPage({ currentUserId }: { currentUserId: string }) {
  const navigate = useNavigate();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const visible = useMemo(() => notifications.filter((item) => filter === "all" || !item.isRead), [notifications, filter]);
  return <main className="min-h-screen bg-[#f5f7fb]">
    <AppSidebar currentUserId={currentUserId} onLogoClick={() => navigate("/home")} />
    <section className="min-h-screen pl-[76px] sm:pl-[84px] lg:pl-[250px]">
      <header className="sticky top-0 z-20 flex min-h-[76px] items-center justify-between border-b border-gray-100 bg-white/95 px-5 shadow-sm backdrop-blur sm:px-8">
        <div className="flex items-center gap-3"><button type="button" onClick={() => navigate(-1)} aria-label="Go back" className="rounded-full p-2 text-gray-600 hover:bg-gray-100"><ArrowLeft size={19}/></button><div><h1 className="text-lg font-bold text-[#12395A]">Notifications</h1><p className="text-xs text-gray-500">Stay up to date with QRoute</p></div></div>
        <button type="button" onClick={markAllAsRead} disabled={!unreadCount} className="flex items-center gap-2 rounded-lg bg-[#6355F5] px-3 py-2 text-xs font-semibold text-white hover:bg-[#5547E8] disabled:cursor-not-allowed disabled:opacity-40"><CheckCheck size={15}/> <span className="hidden sm:inline">Mark All as Read</span><span className="sm:hidden">Mark all</span></button>
      </header>
      <div className="mx-auto max-w-4xl px-4 py-7 sm:px-8">
        <div className="mb-5 flex items-center justify-between"><div><h2 className="text-base font-bold text-gray-900">Your activity</h2><p className="mt-1 text-xs text-gray-500">{unreadCount} unread notification{unreadCount === 1 ? "" : "s"}</p></div><div className="flex rounded-lg bg-gray-200/70 p-1"><button type="button" onClick={() => setFilter("all")} className={`rounded-md px-4 py-2 text-xs font-semibold ${filter === "all" ? "bg-white text-[#12395A] shadow-sm" : "text-gray-500"}`}>All <span className="ml-1 text-[10px]">{notifications.length}</span></button><button type="button" onClick={() => setFilter("unread")} className={`rounded-md px-4 py-2 text-xs font-semibold ${filter === "unread" ? "bg-white text-[#12395A] shadow-sm" : "text-gray-500"}`}>Unread <span className="ml-1 text-[10px]">{unreadCount}</span></button></div></div>
        <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
          {visible.length ? visible.map((item) => <article key={item.id} className={`flex gap-4 border-b border-gray-100 p-5 last:border-b-0 sm:p-6 ${!item.isRead ? "bg-indigo-50/30" : ""}`}><div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${item.isRead ? "bg-gray-100 text-gray-500" : "bg-indigo-100 text-[#6355F5]"}`}><Bell size={18}/></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-bold text-gray-900">{item.title}</h3>{!item.isRead && <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-[#6355F5]">New</span>}</div><p className="mt-1 text-sm leading-relaxed text-gray-600">{item.message}</p><div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-gray-400"><span>{item.category}</span><span>•</span><time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time></div></div>{!item.isRead && <button type="button" onClick={() => markAsRead(item.id)} title="Mark as read" aria-label={`Mark ${item.title} as read`} className="self-start rounded-lg p-2 text-[#6355F5] hover:bg-indigo-50"><Check size={17}/></button>}</article>) : <div className="px-6 py-16 text-center"><div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-400"><Bell size={21}/></div><h3 className="mt-4 text-sm font-bold text-gray-800">{filter === "unread" ? "You're all caught up" : "No notifications yet"}</h3><p className="mt-1 text-xs text-gray-500">{filter === "unread" ? "You have no unread notifications." : "New updates will appear here."}</p></div>}
        </div>
      </div>
    </section>
  </main>;
}
