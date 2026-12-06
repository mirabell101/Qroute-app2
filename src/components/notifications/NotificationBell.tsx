import { useState } from "react";
import { Bell, CheckCheck, ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useNotifications } from "./NotificationContext";
import SignInPrompt from "./SignInPrompt";

export default function NotificationBell({ currentUserId }: { currentUserId: string | null }) {
  const [open, setOpen] = useState(false);
  const [showSignIn, setShowSignIn] = useState(false);
  const { notifications, unreadCount, markAsRead } = useNotifications();
  const navigate = useNavigate();

  const handleBellClick = () => {
    if (!currentUserId) { setShowSignIn(true); return; }
    setOpen((value) => !value);
  };

  return (
    <>
      <div className="relative">
        <button type="button" onClick={handleBellClick} title="Notifications" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`} aria-expanded={open}
          className="group relative flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.15)] transition-all duration-200 hover:scale-105 hover:bg-gray-100 hover:shadow-[0_4px_12px_rgba(0,0,0,0.22)]">
          <Bell size={18} strokeWidth={2} className="transition-transform duration-200 group-hover:rotate-6" />
          {unreadCount > 0 && <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#EF4444] px-1 text-[10px] font-bold text-white">{unreadCount}</span>}
        </button>
        {open && (
          <div className="absolute right-0 top-[54px] z-[4500] w-[min(360px,calc(100vw-90px))] overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-[0_12px_35px_rgba(0,0,0,0.18)]">
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <div><h3 className="text-sm font-semibold text-[#12395A]">Notifications</h3><p className="text-[11px] text-gray-500">{unreadCount} unread</p></div>
              <button type="button" onClick={() => navigate("/notifications")} className="text-xs font-semibold text-[#6355F5] hover:underline">See all</button>
            </div>
            <div className="max-h-[340px] overflow-y-auto">
              {notifications.slice(0, 4).map((item) => (
                <button key={item.id} type="button" onClick={() => markAsRead(item.id)} className={`flex w-full gap-3 border-b border-gray-50 px-4 py-3 text-left transition-colors hover:bg-gray-50 ${!item.read ? "bg-[#F7F7FF]" : ""}`}>
                  <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${item.read ? "bg-transparent" : "bg-[#6355F5]"}`} />
                  <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-gray-800">{item.title}</span><span className="mt-1 block text-[11px] leading-relaxed text-gray-600">{item.message}</span><span className="mt-1 block text-[10px] text-gray-400">{item.createdAt}</span></span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => { setOpen(false); navigate("/notifications"); }} className="flex w-full items-center justify-center gap-1 px-4 py-3 text-xs font-semibold text-[#6355F5] hover:bg-gray-50">See All Notifications <ChevronRight size={14} /></button>
          </div>
        )}
      </div>
      {showSignIn && <SignInPrompt onCancel={() => setShowSignIn(false)} onSignIn={() => { setShowSignIn(false); navigate("/login"); }} />}
    </>
  );
}
