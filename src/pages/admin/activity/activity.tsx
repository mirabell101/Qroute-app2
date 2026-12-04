import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

import qrouteWhiteLogo from "@/assets/White Qroute Logo.png";
import AccountAvatar from "@/components/account/AccountAvatar";
import AdminNotificationBell from "@/components/admin/AdminNotificationBell";
import { useAccountProfile } from "@/components/account/accountProfileStore";

import {
  getAdminAuditLogsPage,
  type AdminAuditCategoryOption,
  type AdminAuditLogDetailRecord,
  type AdminAuditPageSize,
} from "@/lib/adminApi";

import { logoutCurrentDevice } from "@/lib/authLogout";
import { getAdminNavigationDestination } from "@/pages/admin/adminNavigation";

import {
  Activity,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FileText,
  Flag,
  LayoutDashboard,
  LogOut,
  Map,
  MapPinned,
  Menu,
  Route as RouteIcon,
  Search,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";

import type { LucideIcon } from "lucide-react";

const navigationItems = [
  { label: "Dashboard", icon: LayoutDashboard, active: true },
  { label: "Route Management", icon: RouteIcon, active: false },
  { label: "Fare Management", icon: FileText, active: false },
  { label: "Post Management", icon: FileText, active: false },
  { label: "Reports", icon: Flag, active: false },
  { label: "User Management", icon: Users, active: false },
  { label: "Settings", icon: Settings, active: false },
];

const PAGE_SIZE_OPTIONS: readonly AdminAuditPageSize[] = [10, 25, 50, 100];

function formatActivityTime(value: string): string {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Time unavailable"
    : date.toLocaleString();
}

function getActivityIcon(categoryKey: string): LucideIcon {
  switch (categoryKey.toLowerCase()) {
    case "moderation":
      return ShieldCheck;
    case "route_management":
      return RouteIcon;
    case "map_management":
      return Map;
    case "report_management":
      return Flag;
    case "account_management":
    case "user_management":
      return UserCog;
    case "system_management":
      return Settings;
    default:
      return Activity;
  }
}

export default function AdminActivity() {
  const navigate = useNavigate();
  const { userId, account } = useAccountProfile();

  const [logs, setLogs] = useState<AdminAuditLogDetailRecord[]>([]);
  const [categories, setCategories] = useState<AdminAuditCategoryOption[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<AdminAuditPageSize>(25);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const adminDisplayName =
    account?.displayName?.trim() ||
    account?.username?.trim() ||
    (account?.email ? account.email.split("@")[0] : null) ||
    "Admin";

  const adminEmail = account?.email || "Administrator";

  const handleLogout = async (): Promise<void> => {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    setLogoutError(null);

    try {
      await logoutCurrentDevice();
      navigate("/login", { replace: true });
    } catch (error: unknown) {
      console.error("Activity page logout failed:", error);
      setLogoutError("Unable to sign out. Please try again.");
    } finally {
      setIsLoggingOut(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(searchInput.trim());
      setPage(1);
    }, 300);

    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;

    const loadAuditLogs = async (): Promise<void> => {
      if (!userId) {
        throw new Error("Please sign in to continue.");
      }

      setIsLoading(true);
      const result = await getAdminAuditLogsPage(userId, {
        page,
        pageSize,
        search: appliedSearch,
        category: categoryFilter,
      });

      if (!active) return;

      setLogs(result.logs);
      setTotalCount(result.totalCount);
      setTotalPages(result.totalPages);
      setCategories(result.categories);
      if (result.page !== page) {
        setPage(result.page);
      }
      setErrorMessage(null);
    };

    void loadAuditLogs()
      .catch((error: unknown) => {
        if (!active) return;
        setLogs([]);
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load admin audit logs.",
        );
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [userId, page, pageSize, appliedSearch, categoryFilter, retryCount]);

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[250px] flex-col bg-[#102E4D] text-white md:flex">
        <div className="flex h-[105px] items-center border-b border-white/10 px-6">
          <img src={qrouteWhiteLogo} alt="QRoute" className="h-9 w-auto" />
        </div>

        <nav className="flex-1 space-y-1 px-3 py-5">
          {navigationItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  const dest = getAdminNavigationDestination(item.label);
                  if (dest) navigate(dest);
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-medium transition ${
                  item.active
                    ? "bg-white/15 text-white"
                    : "text-white/75 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon size={18} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4 space-y-2">
          <button
            type="button"
            onClick={() => navigate("/admin/base")}
            className="flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm text-white/80 hover:bg-white/10 hover:text-white"
          >
            <MapPinned size={18} />
            <span>Preview of the System</span>
          </button>

          <button
            type="button"
            onClick={() => void handleLogout()}
            disabled={isLoggingOut}
            className="flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm text-white/80 hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <LogOut size={18} />
            <span>{isLoggingOut ? "Signing out..." : "Logout"}</span>
          </button>

          {logoutError && (
            <p className="px-2 text-xs text-red-200">{logoutError}</p>
          )}
        </div>
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative z-50 flex w-[250px] flex-col bg-[#102E4D] p-4 text-white">
            <div className="mb-4 flex items-center justify-between">
              <img src={qrouteWhiteLogo} alt="QRoute" className="h-8 w-auto" />
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg px-2 py-1 text-sm text-white/80 hover:bg-white/10"
              >
                Close
              </button>
            </div>

            <nav className="flex-1 space-y-1">
              {navigationItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      setSidebarOpen(false);
                      const dest = getAdminNavigationDestination(item.label);
                      if (dest) navigate(dest);
                    }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-white/80 hover:bg-white/10 hover:text-white"
                  >
                    <Icon size={18} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      <main className="min-h-screen md:pl-[250px]">
        <header className="sticky top-0 z-20 flex h-[84px] items-center justify-between border-b border-slate-200 bg-white px-5 sm:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 md:hidden"
            >
              <Menu size={20} />
            </button>

            <button
              type="button"
              onClick={() => navigate("/admin/dashboard")}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft size={16} />
              <span>Back to Dashboard</span>
            </button>
          </div>

          <div className="flex items-center gap-4">
            <AdminNotificationBell adminUserId={userId ?? ""} />
            <div className="flex items-center gap-3">
              <AccountAvatar
                account={account}
                className="h-10 w-10 bg-[#DCE9F7] font-bold text-[#102E4D]"
                iconSize={20}
              />
              <div className="hidden text-left sm:block">
                <p className="text-sm font-semibold text-slate-800">
                  {adminDisplayName}
                </p>
                <p className="text-xs text-slate-500">{adminEmail}</p>
              </div>
            </div>
          </div>
        </header>

        <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
          <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold text-[#102E4D]">
                Activity &amp; Audit Logs
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Complete history of administrative actions and system moderation events.
              </p>
            </div>
            <p className="text-xs font-medium text-slate-500">
              {totalCount.toLocaleString()} total {totalCount === 1 ? "record" : "records"}
            </p>
          </div>

          <section className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_3px_14px_rgba(15,23,42,0.035)]">
            <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search by action, admin, target, or details..."
                  maxLength={100}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={categoryFilter}
                  onChange={(event) => {
                    setCategoryFilter(event.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by category"
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#102E4D]"
                >
                  <option value="all">All categories</option>
                  {categories.map((cat) => (
                    <option key={cat.key} value={cat.key}>
                      {cat.name}
                    </option>
                  ))}
                </select>

                <select
                  value={pageSize}
                  onChange={(event) => {
                    setPageSize(Number(event.target.value) as AdminAuditPageSize);
                    setPage(1);
                  }}
                  aria-label="Rows per page"
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-[#102E4D]"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size} / page
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="p-5">
              {isLoading ? (
                <p role="status" className="py-8 text-center text-sm text-slate-500">
                  Loading audit logs...
                </p>
              ) : errorMessage ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  <p>{errorMessage}</p>
                  <button
                    type="button"
                    onClick={() => setRetryCount((count) => count + 1)}
                    className="mt-3 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800"
                  >
                    Retry
                  </button>
                </div>
              ) : logs.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  No matching audit log records found.
                </p>
              ) : (
                <ul className="space-y-3">
                  {logs.map((item) => {
                    const Icon = getActivityIcon(item.categoryKey);
                    const reason =
                      typeof item.metadata.reason === "string" && item.metadata.reason.trim()
                        ? item.metadata.reason.trim()
                        : null;

                    return (
                      <li
                        key={item.id}
                        className="flex items-start gap-3 rounded-xl border border-slate-100 bg-[#F8FAFD] px-4 py-3.5"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-200/70 text-[#102E4D]">
                          <Icon size={16} />
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-slate-800">
                                {item.title}
                              </p>
                              <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                                {item.category}
                              </span>
                            </div>
                            <span className="text-xs text-slate-400">
                              {formatActivityTime(item.occurredAt)}
                            </span>
                          </div>

                          <p className="mt-1 break-words text-sm text-slate-600">
                            {item.detail}
                          </p>

                          {reason && (
                            <p className="mt-1 break-words text-xs text-slate-500">
                              Reason: {reason}
                            </p>
                          )}

                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                            <span>
                              Actor:{" "}
                              <strong className="font-medium text-slate-700">
                                {item.adminDisplayName}
                              </strong>
                              {item.adminUsername ? ` (@${item.adminUsername})` : ""}
                            </span>

                            {(item.targetLabel || item.targetType) && (
                              <span>
                                Target:{" "}
                                <strong className="font-medium text-slate-700">
                                  {item.targetLabel ?? item.targetType}
                                </strong>
                                {item.targetType && item.targetLabel
                                  ? ` (${item.targetType})`
                                  : ""}
                              </span>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 px-5 py-4 text-sm text-slate-600">
                <span>
                  Page {page} of {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1 || isLoading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft size={14} />
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages || isLoading}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
