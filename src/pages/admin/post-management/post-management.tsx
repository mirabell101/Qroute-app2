
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import AdminNotificationBell from "@/components/admin/AdminNotificationBell";
import AdminProfileMenu from "@/components/admin/AdminProfileMenu";
import { useAccountProfile } from "@/components/account/accountProfileStore";
import { AdminCommunityPhoto } from "@/components/admin/AdminCommunityPhoto";
import AccountAvatar from "@/components/account/AccountAvatar";
import { CommunityPostMap } from "@/components/map/CommunityPostMap";
import {
  getCommunityPosts,
  getCommunityPost,
  getCommunityProfilePhotoUrls,
  withPhotoUrls,
  type CommunityPost,
  type CommunityComment,
  type CommunityAuthorPhotoUrls,
} from "@/lib/community";
import {
  deleteAdminCommunityPost,
  setAdminPostVisibility,
} from "@/lib/adminApi";
import AdminSidebar from "@/components/admin/AdminSidebar";
import { supabase } from "@/lib/supabase";
import { logoutCurrentDevice } from "@/lib/authLogout";
import {
  Search,
  X,
  ChevronDown,
  Eye,
  EyeOff,
  ArrowRight,
  MessageSquare,
  ThumbsUp,
  ThumbsDown,
} from "lucide-react";
import {
  getTransportOptions,
  type TransportTypeOption,
} from "@/lib/contributions";
import {
  applyPostVisibility,
  filterCommunityPosts,
  getPostVisibility,
  type PostVisibility,
} from "./postManagementModel";

function formatPostDate(value: string): string {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "Date unavailable"
    : date.toLocaleString();
}

/** Uses the same avatar component and sizing as the Community feed. */
function CommunityAuthorAvatar({
  photoUrl,
  googlePhotoUrl,
}: {
  photoUrl?: string | null;
  googlePhotoUrl?: string | null;
}) {
  return (
    <AccountAvatar
      account={{
        email: "",
        username: null,
        displayName: null,
        profilePhotoUrl: photoUrl ?? null,
        googleProfilePhotoUrl: googlePhotoUrl ?? null,
      }}
      className="h-10 w-10 bg-[#e8eef3] text-[#12395A]"
      iconSize={22}
    />
  );
}

/** Matches the date format used by the Community feed. */
function formatCommunityDate(value: string): string {
  return new Date(value).toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function PostManagement() {
  const navigate = useNavigate();
  const { userId, account } = useAccountProfile();

  const adminDisplayName =
    account?.displayName?.trim() ||
    account?.username?.trim() ||
    (account?.email ? account.email.split("@")[0] : null) ||
    "Admin";

  const adminEmail = account?.email || "Administrator";

  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [transportFilter, setTransportFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState<"All" | PostVisibility>(
    "All",
  );
  const [selectedPost, setSelectedPost] =
    useState<CommunityPost | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [visibilityUpdatingId, setVisibilityUpdatingId] = useState<
    string | null
  >(null);
  const [visibilityError, setVisibilityError] = useState<string | null>(null);

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  // Community preview data
  const [previewComments, setPreviewComments] = useState<CommunityComment[]>([]);
  const [previewCommentsLoading, setPreviewCommentsLoading] = useState(false);
  const [previewCommentsError, setPreviewCommentsError] = useState<
    string | null
  >(null);
  const [previewReloadCount, setPreviewReloadCount] = useState(0);

  const [previewAuthorPhotos, setPreviewAuthorPhotos] = useState<
    Record<string, CommunityAuthorPhotoUrls>
  >({});

  const [transportTypes, setTransportTypes] = useState<
    TransportTypeOption[]
  >([]);

  const selectedPostId = selectedPost?.id ?? null;
  const selectedPostAuthorId = selectedPost?.author_id ?? null;

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    setLogoutError(null);

    try {
      await logoutCurrentDevice();
      navigate("/login", { replace: true });
    } catch (error: unknown) {
      setLogoutError(
        error instanceof Error
          ? error.message
          : "Unable to sign out. Please try again.",
      );
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!userId) {
      setDeleteError("Please sign in to continue.");
      return;
    }

    setIsDeleting(true);

    try {
      await deleteAdminCommunityPost(userId, postId);

      setPosts((current) =>
        current.filter((post) => post.id !== postId),
      );

      closePostDetails();
      setActionMessage("Post deleted successfully.");
    } catch (error: unknown) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : "Unable to delete the community post.",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  function openPostDetails(post: CommunityPost) {
    setSelectedPost(post);
    setDeleteError(null);
    setVisibilityError(null);
    setPreviewReloadCount(0);
  }

  function closePostDetails() {
    setSelectedPost(null);
    setDeleteError(null);
    setPreviewComments([]);
    setPreviewCommentsError(null);
    setPreviewAuthorPhotos({});
  }

  const handleToggleVisibility = async (post: CommunityPost) => {
    if (!userId) {
      setVisibilityError("Please sign in to continue.");
      return;
    }

    const nextHidden = !post.is_hidden;

    setVisibilityUpdatingId(post.id);
    setVisibilityError(null);

    try {
      await setAdminPostVisibility(userId, post.id, nextHidden);

      setPosts((current) =>
        applyPostVisibility(current, post.id, nextHidden).map((item) =>
          item.id === post.id ? withPhotoUrls(item) : item,
        ),
      );

      setSelectedPost((current) =>
        current?.id === post.id
          ? withPhotoUrls({ ...current, is_hidden: nextHidden })
          : current,
      );

      setActionMessage(
        nextHidden
          ? "Post hidden successfully."
          : "Post is visible again.",
      );
    } catch (error: unknown) {
      setVisibilityError(
        error instanceof Error
          ? error.message
          : "Unable to update the post visibility.",
      );
    } finally {
      setVisibilityUpdatingId(null);
    }
  };

  // Load posts using the verified admin session.
  useEffect(() => {
    let active = true;

    const loadPosts = async () => {
      if (!userId) {
        throw new Error("The active admin account could not be verified.");
      }

      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError) throw new Error(sessionError.message);

      if (sessionData.session?.user.id !== userId) {
        throw new Error("The active account changed. Please try again.");
      }

      return getCommunityPosts();
    };

    void loadPosts()
      .then((data) => {
        if (active) {
          setPosts(data);
          setErrorMessage(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setPosts([]);
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unable to load community posts.",
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [retryCount, userId]);

  // Load transport colors so the preview map uses the same route color
  // as the Community feed.
  useEffect(() => {
    let active = true;

    if (!userId) {
      setTransportTypes([]);
      return;
    }

    void getTransportOptions(userId)
      .then((options) => {
        if (active) setTransportTypes(options.types);
      })
      .catch(() => {
        if (active) setTransportTypes([]);
      });

    return () => {
      active = false;
    };
  }, [userId]);

  // Load the selected post's comments and the profile photos of its authors.
  // This effect is read-only: it does not create comments or votes.
  useEffect(() => {
    let active = true;

    if (!selectedPostId) {
      setPreviewComments([]);
      setPreviewCommentsLoading(false);
      setPreviewCommentsError(null);
      setPreviewAuthorPhotos({});

      return () => {
        active = false;
      };
    }

    setPreviewComments([]);
    setPreviewCommentsLoading(true);
    setPreviewCommentsError(null);
    setPreviewAuthorPhotos({});

    if (!userId) {
      setPreviewCommentsError(
        "The active admin account could not be verified.",
      );
      setPreviewCommentsLoading(false);

      return () => {
        active = false;
      };
    }

    const expectedUserId = userId;

    const loadPreviewDetails = async () => {
      try {
        const detail = await getCommunityPost(
          selectedPostId,
          expectedUserId,
        );

        if (!active) return;

        const comments = detail.comments ?? [];
        setPreviewComments(comments);
        setPreviewCommentsError(null);
        setPreviewCommentsLoading(false);

        const authorIds = [
          ...new Set(
            [
              selectedPostAuthorId,
              ...comments.map((comment) => comment.author_id),
            ].filter(
              (authorId): authorId is string =>
                typeof authorId === "string" &&
                authorId.trim().length > 0,
            ),
          ),
        ];

        if (authorIds.length > 0) {
          try {
            const photoUrls = await getCommunityProfilePhotoUrls(
              expectedUserId,
              authorIds,
            );

            if (active) {
              setPreviewAuthorPhotos(photoUrls);
            }
          } catch {
            // A profile-photo failure should not prevent the post or
            // comments from being displayed. AccountAvatar will fall back.
            if (active) setPreviewAuthorPhotos({});
          }
        }
      } catch (error: unknown) {
        if (active) {
          setPreviewCommentsError(
            error instanceof Error
              ? error.message
              : "Unable to load this post's comments.",
          );
        }
      } finally {
        if (active) setPreviewCommentsLoading(false);
      }
    };

    void loadPreviewDetails();

    return () => {
      active = false;
    };
  }, [
    selectedPostId,
    selectedPostAuthorId,
    userId,
    previewReloadCount,
  ]);

  const transportFilters = useMemo(
    () => [
      "All",
      ...new Set(
        posts
          .map((post) => post.transport_type ?? "Unknown")
          .filter(Boolean),
      ),
    ],
    [posts],
  );

  const filteredPosts = useMemo(
    () =>
      filterCommunityPosts(posts, {
        searchTerm,
        transportFilter,
        statusFilter,
      }),
    [posts, searchTerm, transportFilter, statusFilter],
  );

  const selectedAuthorPhotos = selectedPost
    ? previewAuthorPhotos[selectedPost.author_id ?? ""]
    : undefined;

  return (
    <div className="min-h-screen bg-[#F4F8FC] text-slate-800">
      {/* Sidebar */}
      <AdminSidebar
        activeLabel="Post Management"
        onLogout={() => void handleLogout()}
        isLoggingOut={isLoggingOut}
        logoutError={logoutError}
      />

      {/* Main content */}
      <main className="min-h-screen ml-[64px] sm:ml-[72px] lg:ml-[250px]">
        {/* Header */}
        <header className="sticky top-0 z-20 flex min-h-[86px] items-center justify-between border-b border-slate-200 bg-white/95 px-5 backdrop-blur sm:px-8 lg:px-10">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-[#102E4D] sm:text-2xl">
                Post Management
              </h2>
              <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                Review and manage community posts
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-5">
            <AdminNotificationBell adminUserId={userId ?? ""} />

            <div className="hidden h-9 w-px bg-slate-200 sm:block" />

            <AdminProfileMenu
              account={account}
              name={adminDisplayName}
              email={adminEmail}
              onLogout={() => void handleLogout()}
              isLoggingOut={isLoggingOut}
              logoutError={logoutError}
            />
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] p-5 sm:p-8 lg:p-10">
          {visibilityError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {visibilityError}
            </div>
          )}

          {actionMessage && (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
            >
              <span>{actionMessage}</span>
              <button
                type="button"
                onClick={() => setActionMessage(null)}
                className="rounded-lg border border-green-300 px-3 py-1.5 font-semibold transition hover:bg-green-100"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Search */}
          <section className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 shadow-sm focus-within:border-[#102E4D] focus-within:ring-2 focus-within:ring-blue-100">
              <Search size={18} className="shrink-0 text-slate-500" />

              <input
                type="text"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Search post, user, route, or transport..."
                aria-label="Search posts, users or routes"
                className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
              />

              {searchTerm && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchTerm("")}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X size={17} />
                </button>
              )}
            </div>

            <div className="relative sm:w-[160px]">
              <select
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as "All" | PostVisibility)
                }
                aria-label="Filter by visibility"
                className="h-12 w-full appearance-none rounded-xl border border-slate-200 bg-white px-4 pr-10 text-sm shadow-sm outline-none transition focus:border-[#102E4D] focus:ring-2 focus:ring-blue-100"
              >
                <option value="All">All Statuses</option>
                <option value="Visible">Visible</option>
                <option value="Hidden">Hidden</option>
              </select>

              <ChevronDown
                size={16}
                className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-500"
              />
            </div>
          </section>

          {/* Transport filters */}
          <section className="mb-7 flex flex-wrap gap-2.5">
            {transportFilters.map((type) => {
              const active = transportFilter === type;

              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setTransportFilter(type)}
                  className={`min-w-[70px] rounded-full border px-5 py-2.5 text-sm font-medium shadow-sm transition ${
                    active
                      ? "border-[#102E4D] bg-[#102E4D] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-[#102E4D] hover:text-[#102E4D]"
                  }`}
                >
                  {type}
                </button>
              );
            })}
          </section>

          {/* Posts table */}
          <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-[0_3px_14px_rgba(15,23,42,0.035)]">
            <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div>
                <h4 className="font-bold text-slate-900">Community Posts</h4>
                <p className="mt-1 text-xs text-slate-500">
                  {posts.length} posts loaded from the community service.
                </p>
              </div>

              <span className="text-xs font-medium text-slate-500">
                {filteredPosts.length}{" "}
                {filteredPosts.length === 1 ? "post" : "posts"} found
              </span>
            </div>

            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
                <thead className="bg-[#DFEAF4] text-xs text-slate-700">
                  <tr>
                    <th className="px-4 py-4 font-semibold">Type</th>
                    <th className="px-4 py-4 font-semibold">Route</th>
                    <th className="px-4 py-4 font-semibold">Author</th>
                    <th className="px-4 py-4 font-semibold">Post</th>
                    <th className="px-4 py-4 font-semibold">Submitted</th>
                    <th className="px-4 py-4 font-semibold">Responses</th>
                    <th className="px-4 py-4 font-semibold">Status</th>
                    <th className="px-4 py-4 text-center font-semibold">
                      Actions
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                  {filteredPosts.map((post) => (
                    <tr
                      key={post.id}
                      className="transition hover:bg-[#F8FAFD]"
                    >
                      <td className="px-4 py-4">
                        <span className="inline-flex rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#102E4D]">
                          {post.transport_type ?? "Unknown"}
                        </span>
                      </td>

                      <td className="max-w-[180px] px-4 py-4 font-medium text-slate-700">
                        {post.start_name} → {post.destination_name}
                      </td>

                      <td className="px-4 py-4 text-slate-600">
                        {post.author_display_name}
                      </td>

                      <td className="max-w-[210px] px-4 py-4">
                        <p
                          className="truncate text-slate-600"
                          title={post.title}
                        >
                          {post.title}
                        </p>
                      </td>

                      <td className="whitespace-nowrap px-4 py-4 text-slate-500">
                        {formatPostDate(post.created_at)}
                      </td>

                      <td className="whitespace-nowrap px-4 py-4 text-slate-600">
                        {post.comment_count} comments · {post.upvotes} upvotes ·{" "}
                        {post.downvotes} downvotes
                      </td>

                      <td className="px-4 py-4">
                        {(() => {
                          const visibility = getPostVisibility(post);

                          return (
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                                visibility === "Visible"
                                  ? "bg-green-50 text-green-700"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  visibility === "Visible"
                                    ? "bg-green-500"
                                    : "bg-slate-400"
                                }`}
                              />
                              {visibility}
                            </span>
                          );
                        })()}
                      </td>

                      <td className="px-4 py-4">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            disabled={visibilityUpdatingId !== null}
                            onClick={() => void handleToggleVisibility(post)}
                            title={
                              getPostVisibility(post) === "Visible"
                                ? "Hide post from community users"
                                : "Show post to community users"
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-[#102E4D] hover:bg-blue-50 hover:text-[#102E4D] disabled:opacity-50"
                          >
                            {getPostVisibility(post) === "Visible" ? (
                              <EyeOff size={14} />
                            ) : (
                              <Eye size={14} />
                            )}

                            {visibilityUpdatingId === post.id
                              ? "Saving…"
                              : getPostVisibility(post) === "Visible"
                                ? "Hide"
                                : "Show"}
                          </button>

                          <button
                            type="button"
                            onClick={() => openPostDetails(post)}
                            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition hover:border-[#102E4D] hover:bg-blue-50 hover:text-[#102E4D]"
                          >
                            View
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}

                  {filteredPosts.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-6 py-16 text-center">
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                          <Search size={22} />
                        </div>

                        <p className="mt-3 font-semibold text-slate-700">
                          {isLoading
                            ? "Loading community posts..."
                            : errorMessage
                              ? "Community posts could not be loaded"
                              : posts.length === 0
                                ? "No community posts are available"
                                : "No posts found"}
                        </p>

                        <p className="mt-1 text-sm text-slate-500">
                          {errorMessage ??
                            (isLoading
                              ? "Loading post records from the server."
                              : posts.length === 0
                                ? "The community service returned no posts."
                                : "Try changing your search or transport filter.")}
                        </p>

                        {errorMessage ? (
                          <button
                            type="button"
                            onClick={() => {
                              setErrorMessage(null);
                              setIsLoading(true);
                              setRetryCount((count) => count + 1);
                            }}
                            className="mt-4 rounded-lg bg-[#102E4D] px-4 py-2.5 text-sm font-semibold text-white"
                          >
                            Retry
                          </button>
                        ) : (
                          (searchTerm || transportFilter !== "All") && (
                            <button
                              type="button"
                              onClick={() => {
                                setSearchTerm("");
                                setTransportFilter("All");
                                setStatusFilter("All");
                              }}
                              className="mt-4 text-sm font-semibold text-[#102E4D] underline underline-offset-4"
                            >
                              Clear filters
                            </button>
                          )
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="border-t border-slate-100 bg-white px-5 py-4 sm:px-6">
              <p className="text-xs text-slate-400">
                QRoute Community Post Management
              </p>
            </div>
          </section>
        </div>
      </main>

      {/* Community-style post preview */}
      {selectedPost && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-6"
          onClick={closePostDetails}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="post-modal-title"
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[94vh] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
          >
            {/* Preview modal header */}
            <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
              <div>
                <h3
                  id="post-modal-title"
                  className="text-lg font-bold text-[#102E4D] sm:text-xl"
                >
                  Community Post Preview
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
                  Preview of how this post appears in the Community feed.
                </p>
              </div>

              <button
                type="button"
                aria-label="Close post preview"
                onClick={closePostDetails}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              >
                <X size={20} />
              </button>
            </header>

            {/* Scrollable Community post */}
            <div className="min-h-0 flex-1 overflow-y-auto bg-[#f7f7f7] p-4 sm:p-5">
              <article className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                {/* Author header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <CommunityAuthorAvatar
                      photoUrl={selectedAuthorPhotos?.profilePhotoUrl}
                      googlePhotoUrl={
                        selectedAuthorPhotos?.googleProfilePhotoUrl
                      }
                    />

                    <div className="min-w-0">
                      <p className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold">
                        <span className="truncate">
                          {selectedPost.author_display_name}
                        </span>

                        {selectedPost.author_is_admin && (
                          <span
                            aria-label="Admin"
                            className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#12395A]"
                          >
                            Admin
                          </span>
                        )}
                      </p>

                      <p className="text-xs text-gray-500">
                        {formatCommunityDate(selectedPost.created_at)}
                      </p>
                    </div>
                  </div>

                  {selectedPost.is_hidden && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
                      <EyeOff size={13} />
                      Hidden
                    </span>
                  )}
                </div>

                {/* Post title and content */}
                <div className="mt-3">
                  <h2 className="break-words text-base font-bold text-gray-900">
                    {selectedPost.title}
                  </h2>

                  <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">
                    {selectedPost.content}
                  </p>
                </div>

                {/* Route summary */}
                <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-[#f4f8fb] px-3 py-2 text-xs text-gray-700">
                  <span className="font-semibold">
                    {selectedPost.start_name}
                  </span>

                  <ArrowRight size={14} />

                  <span className="font-semibold">
                    {selectedPost.destination_name}
                  </span>

                  {selectedPost.transport_type && (
                    <span className="ml-auto rounded-full bg-white px-2.5 py-1 text-[#12395A]">
                      {selectedPost.transport_type}
                    </span>
                  )}
                </div>

                {/* Attached photos */}
                {selectedPost.photos.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {selectedPost.photos.map((photo) => (
                      <AdminCommunityPhoto
                        key={photo.path}
                        src={photo.url}
                        alt={`Photo attached to ${selectedPost.title}`}
                        className="h-32 w-full object-cover"
                      />
                    ))}
                  </div>
                )}

                {/* Actual Community post map */}
                <div className="mt-3">
                  <CommunityPostMap
                    start={{
                      name: selectedPost.start_name,
                      latitude: selectedPost.start_latitude,
                      longitude: selectedPost.start_longitude,
                    }}
                    destination={{
                      name: selectedPost.destination_name,
                      latitude: selectedPost.destination_latitude,
                      longitude: selectedPost.destination_longitude,
                    }}
                    transportType={selectedPost.transport_type ?? ""}
                    routeColor={
                      transportTypes.find(
                        (type) =>
                          type.id === selectedPost.transport_type_id,
                      )?.color ?? "#2563eb"
                    }
                    height="h-[300px]"
                  />

                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-gray-600">
                    <p>
                      <strong>Start</strong>
                      <br />
                      {selectedPost.start_name}
                    </p>

                    <p>
                      <strong>Destination</strong>
                      <br />
                      {selectedPost.destination_name}
                    </p>
                  </div>

                  <p className="mt-2 text-xs text-gray-500">
                    The line visualizes submitted locations and does not
                    necessarily show a transit route.
                  </p>
                </div>

                {/* Read-only engagement information */}
                <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2">
                  <span className="community-reaction community-reaction-like inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600">
                    <ThumbsUp size={16} />
                    {selectedPost.upvotes}
                  </span>

                  <span className="community-reaction community-reaction-dislike inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600">
                    <ThumbsDown size={16} />
                    {selectedPost.downvotes}
                  </span>

                  <span className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600">
                    <MessageSquare size={16} />
                    {selectedPost.comment_count} Comments
                  </span>
                </div>

                {/* Read-only comments section */}
                <div className="mt-2 space-y-2 border-t border-gray-100 pt-3">
                  {previewCommentsLoading && (
                    <p
                      role="status"
                      className="text-sm text-gray-500"
                    >
                      Loading comments…
                    </p>
                  )}

                  {previewCommentsError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-3"
                    >
                      <p className="text-sm text-red-700">
                        {previewCommentsError}
                      </p>

                      <button
                        type="button"
                        onClick={() =>
                          setPreviewReloadCount((count) => count + 1)
                        }
                        className="mt-2 text-xs font-semibold text-red-800 underline underline-offset-2"
                      >
                        Retry loading comments
                      </button>
                    </div>
                  )}

                  {!previewCommentsLoading &&
                    !previewCommentsError &&
                    previewComments.map((comment) => {
                      const commentPhotos =
                        previewAuthorPhotos[comment.author_id ?? ""];

                      return (
                        <div
                          key={comment.id}
                          className="rounded-lg bg-gray-50 px-3 py-2"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-2">
                              <CommunityAuthorAvatar
                                photoUrl={commentPhotos?.profilePhotoUrl}
                                googlePhotoUrl={
                                  commentPhotos?.googleProfilePhotoUrl
                                }
                              />

                              <strong className="flex min-w-0 items-center gap-1.5 truncate text-xs">
                                <span className="truncate">
                                  {comment.author_display_name}
                                </span>

                                {comment.author_is_admin && (
                                  <span
                                    aria-label="Admin"
                                    className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#12395A]"
                                  >
                                    Admin
                                  </span>
                                )}
                              </strong>
                            </div>

                            <time className="shrink-0 text-[11px] text-gray-500">
                              {formatCommunityDate(comment.created_at)}
                            </time>
                          </div>

                          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700">
                            {comment.content}
                          </p>
                        </div>
                      );
                    })}

                  {!previewCommentsLoading &&
                    !previewCommentsError &&
                    previewComments.length === 0 && (
                      <p className="text-sm text-gray-500">
                        No comments yet.
                      </p>
                    )}
                </div>
              </article>

              {deleteError && (
                <p
                  role="alert"
                  className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  {deleteError}
                </p>
              )}
            </div>

            {/* Admin moderation actions */}
            <footer className="flex shrink-0 flex-col gap-3 border-t border-slate-200 bg-white px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="flex items-center justify-between gap-3 sm:justify-start">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                    Post visibility
                  </p>

                  <p className="mt-0.5 text-sm font-semibold text-[#102E4D]">
                    {getPostVisibility(selectedPost)}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={visibilityUpdatingId !== null}
                  onClick={() => void handleToggleVisibility(selectedPost)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 transition hover:border-[#102E4D] hover:bg-blue-50 hover:text-[#102E4D] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {getPostVisibility(selectedPost) === "Visible" ? (
                    <EyeOff size={15} />
                  ) : (
                    <Eye size={15} />
                  )}

                  {visibilityUpdatingId === selectedPost.id
                    ? "Saving…"
                    : getPostVisibility(selectedPost) === "Visible"
                      ? "Hide post"
                      : "Show post"}
                </button>
              </div>

              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={closePostDetails}
                  className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  Close
                </button>

                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void handleDeletePost(selectedPost.id)}
                  className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isDeleting ? "Deleting..." : "Delete Post"}
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
