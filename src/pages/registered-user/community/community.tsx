import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  EyeOff,
  FileText,
  Flag,
  ImagePlus,
  Medal,
  MessageCircle,
  MessageSquare,
  Plus,
  Route,
  Send,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  X,
  type LucideIcon,
} from "lucide-react";
import {useLocation,useNavigate,} from "react-router-dom";
import { CommunityPostMap } from "@/components/map/CommunityPostMap";
import PageHeader from "@/components/map-layout/PageHeader";
import AccountAvatar from "@/components/account/AccountAvatar";
import { useAccountProfile } from "@/components/account/accountProfileStore";
import ProfileDropdown from "@/components/account/profiledropdown";
import { AppSidebar } from "@/components/sidebar";
import {
  createCommunityComment,
  createCommunityPost,
  getCommunityAccess,
  getCommunityAuthorBadges,
  getCommunityComments,
  getCommunityPost,
  getCommunityProfilePhotoUrls,
  getCommunityPosts,
  getMyCommunityVotes,
  getCommunityVoteStates,
  isCommunityMutedError,
  removeCommunityVote,
  removeCommunityPostPhotos,
  reportCommunityTarget,
  setCommunityVote,
  uploadCommunityPostPhotos,
} from "@/lib/community";
import { supabase } from "@/lib/supabase";
import { createCommunityVoteMutationQueue } from "@/lib/communityVoteQueue";
import {
  mergeCommunityCommentRows,
  selectCurrentCommunityVoteStates,
} from "@/lib/communityRealtimeState";
import type {
  CommunityAuthorPhotoUrls,
  CommunityComment,
  CommunityPoint,
  CommunityPost,
  CommunityReportTarget,
  CommunityVoteType,
} from "@/lib/community";
import type { QRouteBadgeKey } from "@/lib/badges";
import {
  COMMUNITY_REPORT_REASONS,
  validateCommunityReportDraft,
} from "@/lib/communityReport";
import {
  getTransitCatalog,
  getTransportOptions,
} from "@/lib/contributions";
import { validateImage } from "@/lib/mapImages";
import type {
  ExistingPoint,
  TransportTypeOption,
} from "@/lib/contributions";

interface CommunityProps {
  currentUserId: string | null;
  isAdmin?: boolean;
  onLogout: () => void;
}

type FeedFilter = "Public Feed" | "My Posts";
type Target = "start" | "destination";
type PendingPhoto = { file: File; name: string; dataUrl: string };

const MAX_PHOTOS = 5;
// ============================================================
// NOTIFICATION SHORTCUT TYPES
// ============================================================

interface CommunityNotificationShortcut {
  relatedEntityType?: unknown;
  relatedEntityId?: unknown;
  metadata?: unknown;
}

// ============================================================
// NOTIFICATION SHORTCUT HELPERS
// ============================================================

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

/**
 * Reads the target community post ID from React Router state.
 *
 * The notification's relatedEntityId is the community post ID.
 * Metadata is retained as a fallback for older notification rows.
 */
function getNotificationCommunityPostId(
  state: unknown,
): string | null {
  if (!isRecord(state)) {
    return null;
  }

  const shortcut = state.notificationShortcut as
    | CommunityNotificationShortcut
    | undefined;

  if (!shortcut || !isRecord(shortcut)) {
    return null;
  }

  if (
    typeof shortcut.relatedEntityType !== "string" ||
    shortcut.relatedEntityType.trim().toLowerCase() !==
      "community_post"
  ) {
    return null;
  }

  if (
    typeof shortcut.relatedEntityId === "string" &&
    shortcut.relatedEntityId.trim()
  ) {
    return shortcut.relatedEntityId.trim();
  }

  if (!isRecord(shortcut.metadata)) {
    return null;
  }

  const metadataPostId =
    shortcut.metadata.post_id ??
    shortcut.metadata.postId;

  return typeof metadataPostId === "string" &&
    metadataPostId.trim()
    ? metadataPostId.trim()
    : null;
}
const formatDate = (value: string) =>
  new Date(value).toLocaleString("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
  });

function CommunityPhoto({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    const load = async () => {
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      const headers = new Headers();
      if (data.session?.access_token) {
        headers.set("Authorization", `Bearer ${data.session.access_token}`);
      }
      const response = await fetch(src, { headers, cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load this community photo.");
      const blob = await response.blob();
      createdUrl = URL.createObjectURL(blob);
      if (active) setObjectUrl(createdUrl);
      else URL.revokeObjectURL(createdUrl);
    };

    void load().catch(() => {
      if (active) setObjectUrl("");
    });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [src]);

  if (objectUrl === null) {
    return <div aria-hidden="true" className={`${className ?? ""} animate-pulse bg-gray-100`} />;
  }
  if (!objectUrl) {
    return <div role="img" aria-label="Photo unavailable" className={`${className ?? ""} flex items-center justify-center bg-gray-100 text-xs text-gray-500`}>Photo unavailable</div>;
  }
  return (
    <a href={objectUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-gray-200">
      <img src={objectUrl} alt={alt} loading="lazy" className={className} />
    </a>
  );
}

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

type CommunityBadgePresentation = {
  label: string;
  icon: LucideIcon;
  color: string;
  background: string;
};

const COMMUNITY_BADGE_PRESENTATION: Record<
  QRouteBadgeKey,
  CommunityBadgePresentation
> = {
  community_voice: {
    label: "Community Voice",
    icon: MessageCircle,
    color: "text-amber-700",
    background: "bg-amber-50",
  },
  route_poster: {
    label: "Route Poster",
    icon: FileText,
    color: "text-slate-600",
    background: "bg-slate-100",
  },
  community_watcher: {
    label: "Community Watcher",
    icon: ShieldCheck,
    color: "text-blue-700",
    background: "bg-blue-50",
  },
  route_builder: {
    label: "Route Builder",
    icon: Route,
    color: "text-emerald-700",
    background: "bg-emerald-50",
  },
  nice_try: {
    label: "Nice Try",
    icon: Medal,
    color: "text-violet-700",
    background: "bg-violet-50",
  },
};

function CommunityAuthorBadges({
  badgeKeys,
}: {
  badgeKeys: QRouteBadgeKey[];
}) {
  if (!badgeKeys.length) return null;

  const badgeNames = badgeKeys
    .map((badgeKey) => COMMUNITY_BADGE_PRESENTATION[badgeKey].label);

  return (
    <span
      className="inline-flex shrink-0 items-center gap-1"
      role="group"
      aria-label={`Earned badges: ${badgeNames.join(", ")}`}
    >
      {badgeKeys.map((badgeKey) => {
        const badge = COMMUNITY_BADGE_PRESENTATION[badgeKey];
        const Icon = badge.icon;

        return (
          <span
            key={badgeKey}
            title={badge.label}
            role="img"
            aria-label={badge.label}
            className={`inline-flex h-5 w-5 items-center justify-center rounded-full ${badge.background} ${badge.color}`}
          >
            <Icon size={12} aria-hidden="true" strokeWidth={2.4} />
          </span>
        );
      })}
    </span>
  );
}

export default function Community({
  currentUserId,
  isAdmin = false,
  onLogout,
}: CommunityProps) {
  const navigate = useNavigate();
  const location = useLocation();

  const notificationPostIdFromState =
    getNotificationCommunityPostId(location.state);
  const { account, userId: profileUserId } = useAccountProfile();
  const profileAccount = profileUserId === currentUserId ? account : null;
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const postsRef = useRef(posts);
  const [communityPhotos, setCommunityPhotos] = useState<{
    userId: string | null;
    urls: Record<string, CommunityAuthorPhotoUrls>;
  }>({ userId: null, urls: {} });
  const [communityBadges, setCommunityBadges] = useState<{
    authorIdsKey: string;
    byAuthorId: Record<string, QRouteBadgeKey[]>;
  }>({ authorIdsKey: "", byAuthorId: {} });
  const [votes, setVotes] = useState<Record<string, CommunityVoteType>>({});
  const [voteAnimationTokens, setVoteAnimationTokens] = useState<Record<string, { like: number; dislike: number }>>({});
  const [votesUserId, setVotesUserId] = useState<string | null>(null);
  const [communityAccessUserId, setCommunityAccessUserId] = useState<string | null>(null);
  const [hasCommunityRole, setHasCommunityRole] = useState(false);
  const [canReceiveRealtime, setCanReceiveRealtime] = useState(false);
  const [locations, setLocations] = useState<ExistingPoint[]>([]);
  const [transportTypes, setTransportTypes] = useState<TransportTypeOption[]>([]);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  // ============================================================
  // NOTIFICATION POST SHORTCUT STATE
  // ============================================================

  const [notificationPost, setNotificationPost] =
    useState<CommunityPost | null>(null);

  const [notificationPostId, setNotificationPostId] =
    useState<string | null>(null);

  const [notificationPostLoading, setNotificationPostLoading] =
    useState(false);

  const [notificationPostError, setNotificationPostError] =
    useState("");

  const notificationPostRef = useRef<CommunityPost | null>(null);

  const activeNotificationPostIdRef =
    useRef<string | null>(null);

  const notificationPostRequestRef = useRef(0);
  const [mapRecenterRequests, setMapRecenterRequests] = useState<Record<string, number>>({});
  const [feedFilter, setFeedFilter] = useState<FeedFilter>("Public Feed");
  const [comments, setComments] = useState<Record<string, CommunityComment[]>>({});
  const commentsRef = useRef(comments);
  const [commentsOpen, setCommentsOpen] = useState<Record<string, boolean>>({});
  const commentsOpenRef = useRef(commentsOpen);
  const [commentsLoading, setCommentsLoading] = useState<Record<string, boolean>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [hasLoadedInitialPosts, setHasLoadedInitialPosts] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loginPrompt, setLoginPrompt] = useState("");
  const [showMutedActionPopup, setShowMutedActionPopup] = useState(false);
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reportTarget, setReportTarget] = useState<CommunityReportTarget | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportDetails, setReportDetails] = useState("");
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportError, setReportError] = useState("");
  const [reportSuccess, setReportSuccess] = useState("");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [transportTypeId, setTransportTypeId] = useState<number | null>(null);
  const [start, setStart] = useState<CommunityPoint | null>(null);
  const [destination, setDestination] = useState<CommunityPoint | null>(null);
  const [activeTarget, setActiveTarget] = useState<Target | null>("start");
  const [startSearch, setStartSearch] = useState("");
  const [destinationSearch, setDestinationSearch] = useState("");
  const [selectedPhotos, setSelectedPhotos] = useState<PendingPhoto[]>([]);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const voteMutationQueueRef = useRef(createCommunityVoteMutationQueue());
  const voteRevisionRef = useRef(new Map<string, number>());
  const requestedVotesRef = useRef<Record<string, CommunityVoteType | null>>({});
  const seenCommentIdsRef = useRef(new Map<string, Set<string>>());
  const pendingCommentsRef = useRef(new Map<string, CommunityComment[]>());
  const commentRevisionRef = useRef(new Map<string, number>());
  const isCommunityUser = Boolean(
    currentUserId && currentUserId === communityAccessUserId && hasCommunityRole,
  );
  const communityAuthorIds = useMemo(() => [...new Set([
    ...posts.map((post) => post.author_id),
    notificationPost?.author_id,
    ...Object.values(comments).flat().map((comment) => comment.author_id),
  ].filter((authorId): authorId is string =>
    typeof authorId === "string" && authorId.trim().length > 0,
  ))].sort(), [posts, comments, notificationPost]);
  const communityAuthorIdsKey = communityAuthorIds.join(",");
  const communityBadgesByAuthorId =
    communityBadges.authorIdsKey === communityAuthorIdsKey
      ? communityBadges.byAuthorId
      : {};
  const communityPhotoUrls =
    communityPhotos.userId === (currentUserId ?? "anonymous")
      ? communityPhotos.urls
      : {};

  const getVoteRevision = useCallback((postId: string) => voteRevisionRef.current.get(postId) ?? 0, []);
  const advanceVoteRevision = useCallback((postId: string) => {
    const next = getVoteRevision(postId) + 1;
    voteRevisionRef.current.set(postId, next);
    return next;
  }, [getVoteRevision]);

  useEffect(() => { postsRef.current = posts; }, [posts]);
  useEffect(() => { commentsRef.current = comments; }, [comments]);
  useEffect(() => { commentsOpenRef.current = commentsOpen; }, [commentsOpen]);

  const applyVoteStates = useCallback((
    states: Awaited<ReturnType<typeof getCommunityVoteStates>>,
    expectedRevisions?: Map<string, number>,
  ) => {
    const accepted = expectedRevisions === undefined
      ? states
      : selectCurrentCommunityVoteStates(states, expectedRevisions, voteRevisionRef.current);
    if (!accepted.length) return;

    for (const state of accepted) {
      if (state.vote_type) requestedVotesRef.current[state.post_id] = state.vote_type;
      else delete requestedVotesRef.current[state.post_id];
    }
    setPosts((previous) => previous.map((post) => {
      const state = accepted.find((item) => item.post_id === post.id);
      return state
        ? { ...post, upvotes: state.upvotes, downvotes: state.downvotes }
        : post;
    }));
    setVotes((previous) => {
      const next = { ...previous };
      for (const state of accepted) {
        if (state.vote_type) next[state.post_id] = state.vote_type;
        else delete next[state.post_id];
      }
      return next;
    });
    if (currentUserId) setVotesUserId(currentUserId);
  }, [currentUserId]);

  const mergeCommunityComments = useCallback((postId: string, incoming: CommunityComment[]) => {
    const seen = seenCommentIdsRef.current.get(postId) ?? new Set<string>();
    const pending = pendingCommentsRef.current.get(postId) ?? [];
    const existing = commentsRef.current[postId] ?? [];
    for (const comment of [...existing, ...pending, ...incoming]) {
      seen.add(comment.id);
    }
    seenCommentIdsRef.current.set(postId, seen);
    pendingCommentsRef.current.delete(postId);
    const merged = mergeCommunityCommentRows(existing, pending, incoming);
    commentsRef.current = { ...commentsRef.current, [postId]: merged };
    setComments((previous) => ({ ...previous, [postId]: merged }));
  }, []);

  const addCommunityCommentOnce = useCallback((comment: CommunityComment) => {
    const seen = seenCommentIdsRef.current.get(comment.post_id) ?? new Set<string>();
    if (seen.has(comment.id)) return;
    seen.add(comment.id);
    seenCommentIdsRef.current.set(comment.post_id, seen);
    commentRevisionRef.current.set(
      comment.post_id,
      (commentRevisionRef.current.get(comment.post_id) ?? 0) + 1,
    );

    if (Object.prototype.hasOwnProperty.call(commentsRef.current, comment.post_id)) {
      commentsRef.current = {
        ...commentsRef.current,
        [comment.post_id]: mergeCommunityCommentRows(
          commentsRef.current[comment.post_id] ?? [],
          [comment],
        ),
      };
    setComments((previous) => {
      const current = previous[comment.post_id] ?? [];
      if (current.some((item) => item.id === comment.id)) return previous;
      return {
        ...previous,
        [comment.post_id]: [...current, comment].sort(
          (left, right) =>
            right.created_at.localeCompare(left.created_at) ||
            right.id.localeCompare(left.id),
        ),
      };
    });
    } else {
      const pending = pendingCommentsRef.current.get(comment.post_id) ?? [];
      pendingCommentsRef.current.set(comment.post_id, [...pending, comment]);
    }
    setPosts((previous) => previous.map((post) =>
      post.id === comment.post_id
        ? { ...post, comment_count: post.comment_count + 1 }
        : post,
    ));
  }, []);

  const reloadPosts = async () => {
    setLoading(true);
    setError("");
    try {
      const nextPosts = await getCommunityPosts(feedFilter === "My Posts" ? "mine" : "feed", currentUserId);
      setPosts(nextPosts);
      setSelectedPostId((current) =>
        current && nextPosts.some((post) => post.id === current)
          ? current
          : activeNotificationPostIdRef.current ??
            nextPosts[0]?.id ??
            null,
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load community posts.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void getTransitCatalog(currentUserId)
      .then((catalog) => { if (active) setLocations(catalog.points); })
      .catch(() => { if (active) setNotice("Transit point search is unavailable. You can still select locations on the map."); });
    void getTransportOptions(currentUserId)
      .then((options) => { if (active) setTransportTypes(options.types); })
      .catch(() => { if (active) setNotice("Transportation types could not be loaded; you can leave that field empty."); });
    return () => {
      active = false;
    };
  }, [currentUserId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const scope = feedFilter === "My Posts" ? "mine" : "feed";
    void getCommunityPosts(scope, currentUserId)
      .then((nextPosts) => {
        if (!active) return;
        setPosts(nextPosts);
        setSelectedPostId((current) =>
          current && nextPosts.some((post) => post.id === current)
            ? current
            : nextPosts[0]?.id ?? null,
        );
      })
      .catch((loadError: unknown) => {
        if (active) {
          setPosts([]);
          setSelectedPostId(null);
          setError(loadError instanceof Error ? loadError.message : "Unable to load community posts.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setHasLoadedInitialPosts(true);
        }
      });
    return () => { active = false; };
  }, [feedFilter, currentUserId]);
// ============================================================
// OPEN COMMUNITY POST FROM NOTIFICATION
// ============================================================

useEffect(() => {
  const requestedPostId = notificationPostIdFromState;

  if (!requestedPostId) {
    return;
  }

  let active = true;

  const requestVersion =
    ++notificationPostRequestRef.current;

  activeNotificationPostIdRef.current = requestedPostId;

  setNotificationPostId(requestedPostId);
  setNotificationPost(null);
  notificationPostRef.current = null;

  setNotificationPostError("");
  setNotificationPostLoading(true);

  setSelectedPostId(requestedPostId);

  // The post detail request supplies its own comments.
  setCommentsOpen((previous) => ({
    ...previous,
    [requestedPostId]: true,
  }));

  const consumeShortcut = () => {
    navigate(
      `${location.pathname}${location.search}${location.hash}`,
      {
        replace: true,
        state: null,
      },
    );
  };

  if (!currentUserId) {
    setNotificationPostError(
      "Sign in to open this Community post.",
    );

    setNotificationPostLoading(false);
    consumeShortcut();

    return () => {
      active = false;
    };
  }

  void getCommunityPost(
    requestedPostId,
    currentUserId,
  )
    .then(({ post, comments: postComments }) => {
      if (
        !active ||
        requestVersion !== notificationPostRequestRef.current
      ) {
        return;
      }

      if (post.id !== requestedPostId) {
        throw new Error("The returned Community post did not match the requested post.");
      }

      // Keep the exact notification target available even when it
      // is older than the normal feed limit or hidden from the feed.
      notificationPostRef.current = post;
      setNotificationPost(post);

      setPosts((previous) => {
        const alreadyExists = previous.some(
          (item) => item.id === post.id,
        );

        if (alreadyExists) {
          return previous.map((item) =>
            item.id === post.id ? post : item,
          );
        }

        return [post, ...previous];
      });

      setSelectedPostId(post.id);

      // Reuse the existing comment merge logic and avoid
      // replacing comments that arrived through realtime.
      mergeCommunityComments(
        post.id,
        postComments,
      );

      setCommentsOpen((previous) => ({
        ...previous,
        [post.id]: true,
      }));

      // Hidden posts are available in the owner's My Posts view.
      // The server remains responsible for deciding whether the
      // signed-in user is allowed to retrieve the hidden post.
      if (
        post.is_hidden &&
        post.author_id === currentUserId
      ) {
        setFeedFilter("My Posts");
      }
    })
    .catch((loadError: unknown) => {
      if (
        !active ||
        requestVersion !== notificationPostRequestRef.current
      ) {
        return;
      }

      console.warn(
        "Unable to open Community notification post:",
        loadError,
      );

      setNotificationPostError(
        "This post is no longer available in your Community view. It may have been hidden or removed, or your account may not have permission to view it.",
      );
    })
    .finally(() => {
      if (
        !active ||
        requestVersion !== notificationPostRequestRef.current
      ) {
        return;
      }

      setNotificationPostLoading(false);

      // Consume the shortcut after the request finishes. This
      // prevents the same navigation state from reopening it
      // when the user refreshes or revisits this history entry.
      consumeShortcut();
    });

  return () => {
    active = false;
  };
}, [
  notificationPostIdFromState,
  currentUserId,
  navigate,
  location.pathname,
  location.search,
  location.hash,
  mergeCommunityComments,
]);
  useEffect(() => {
    let active = true;
    if (!currentUserId) return;
    void getCommunityAccess(currentUserId)
      .then((access) => {
        if (active) {
          setCommunityAccessUserId(currentUserId);
          setHasCommunityRole(access.canPublishAndVote);
          setCanReceiveRealtime(access.canReceiveRealtime);
        }
      })
      .catch(() => {
        if (active) {
          setCommunityAccessUserId(currentUserId);
          setHasCommunityRole(false);
          setCanReceiveRealtime(false);
        }
      });
    return () => { active = false; };
  }, [currentUserId]);

  useEffect(() => {
    const photoOwnerKey = currentUserId ?? "anonymous";
    const existingUrls = communityPhotos.userId === photoOwnerKey
      ? communityPhotos.urls
      : {};
    const missingAuthorIds = communityAuthorIds.filter(
      (authorId) => !Object.prototype.hasOwnProperty.call(existingUrls, authorId),
    );
    if (!missingAuthorIds.length) return;

    let active = true;
    void getCommunityProfilePhotoUrls(
      currentUserId && isCommunityUser ? currentUserId : null,
      missingAuthorIds,
    )
      .then((urls) => {
        if (!active) return;
        setCommunityPhotos((previous) => {
          const nextUrls = previous.userId === photoOwnerKey
            ? { ...previous.urls }
            : {};
          for (const authorId of missingAuthorIds) {
            if (urls[authorId]) nextUrls[authorId] = urls[authorId];
          }
          return { userId: photoOwnerKey, urls: nextUrls };
        });
      })
      .catch((photoError: unknown) => {
        if (active) {
          setError(
            photoError instanceof Error
              ? photoError.message
              : "Unable to load Community profile pictures.",
          );
        }
      });

    return () => { active = false; };
  }, [
    currentUserId,
    isCommunityUser,
    communityAuthorIds,
    communityPhotos,
  ]);

  // Badges are public Community identity markers. The database RPC returns
  // only earned badge keys for authors who appear in visible posts/comments.
  useEffect(() => {
    let active = true;
    const authorIds = communityAuthorIdsKey
      ? communityAuthorIdsKey.split(",")
      : [];

    if (!authorIds.length) {
      setCommunityBadges({ authorIdsKey: "", byAuthorId: {} });
      return () => {
        active = false;
      };
    }

    void getCommunityAuthorBadges(authorIds)
      .then((byAuthorId) => {
        if (!active) return;
        setCommunityBadges({ authorIdsKey: communityAuthorIdsKey, byAuthorId });
      })
      .catch((badgeError: unknown) => {
        if (!active) return;
        setCommunityBadges({
          authorIdsKey: communityAuthorIdsKey,
          byAuthorId: {},
        });
        console.warn("Unable to load Community author badges:", badgeError);
      });

    return () => {
      active = false;
    };
  }, [communityAuthorIdsKey]);

  useEffect(() => {
    let active = true;
    if (!currentUserId) {
      return;
    }
    const voteRevisions = new Map(
      postsRef.current.map((post) => [post.id, getVoteRevision(post.id)]),
    );
    void getMyCommunityVotes()
      .then((rows) => {
        if (active) {
          const votesByPost = new Map(rows.map((row) => [row.post_id, row.vote_type]));
          const unchangedPostIds = [...new Set([
            ...postsRef.current.map((post) => post.id),
            ...rows.map((row) => row.post_id),
          ])].filter((postId) =>
            getVoteRevision(postId) === (voteRevisions.get(postId) ?? 0),
          );
          for (const postId of unchangedPostIds) {
            const vote = votesByPost.get(postId);
            if (vote) requestedVotesRef.current[postId] = vote;
            else delete requestedVotesRef.current[postId];
          }
          setVotes((previous) => {
            const next = { ...previous };
            for (const postId of unchangedPostIds) {
              const vote = votesByPost.get(postId);
              if (vote) next[postId] = vote;
              else delete next[postId];
            }
            return next;
          });
          setVotesUserId(currentUserId);
        }
      })
      .catch(() => {
        if (active) {
          setVotesUserId(currentUserId);
        }
      });
    return () => {
      active = false;
    };
  }, [currentUserId, getVoteRevision]);

  useEffect(() => {
    if (
      !currentUserId ||
      !canReceiveRealtime ||
      communityAccessUserId !== currentUserId ||
      !hasLoadedInitialPosts
    ) return;
    let active = true;
    let hasSubscribed = false;
    let voteRefreshTimer: ReturnType<typeof setTimeout> | null = null;
    const pendingVotePostIds = new Set<string>();

    const reconcileAfterConnection = async () => {
      const startingPosts = postsRef.current;
      const voteRevisions = new Map(startingPosts.map((post) => [post.id, getVoteRevision(post.id)]));
      const commentRevisions = new Map(startingPosts.map((post) => [
        post.id,
        commentRevisionRef.current.get(post.id) ?? 0,
      ]));
      const openPostIds = Object.keys(commentsOpenRef.current)
        .filter((postId) => commentsOpenRef.current[postId]);
      const [freshPosts, ownVotes, freshComments] = await Promise.all([
        getCommunityPosts(feedFilter === "My Posts" ? "mine" : "feed", currentUserId),
        currentUserId ? getMyCommunityVotes() : Promise.resolve([]),
        getCommunityComments(openPostIds, currentUserId),
      ]);
      if (!active) return;

      setPosts((previous) => freshPosts.map((freshPost) => {
        const previousPost = previous.find((post) => post.id === freshPost.id);
        const voteUnchanged = getVoteRevision(freshPost.id) === (voteRevisions.get(freshPost.id) ?? 0);
        const commentUnchanged = (commentRevisionRef.current.get(freshPost.id) ?? 0) ===
          (commentRevisions.get(freshPost.id) ?? 0);
        return {
          ...freshPost,
          upvotes: voteUnchanged ? freshPost.upvotes : previousPost?.upvotes ?? freshPost.upvotes,
          downvotes: voteUnchanged ? freshPost.downvotes : previousPost?.downvotes ?? freshPost.downvotes,
          comment_count: commentUnchanged
            ? freshPost.comment_count
            : previousPost?.comment_count ?? freshPost.comment_count,
        };
      }));
      setSelectedPostId((current) =>
        current && freshPosts.some((post) => post.id === current)
          ? current
          : activeNotificationPostIdRef.current ??
            freshPosts[0]?.id ??
            null,
      );

      const votesByPost = new Map(ownVotes.map((vote) => [vote.post_id, vote.vote_type]));
      const unchangedPostIds = freshPosts
        .filter((post) => getVoteRevision(post.id) === (voteRevisions.get(post.id) ?? 0))
        .map((post) => post.id);
      for (const postId of unchangedPostIds) {
        const vote = votesByPost.get(postId);
        if (vote) requestedVotesRef.current[postId] = vote;
        else delete requestedVotesRef.current[postId];
      }
      setVotes((previous) => {
        const next = { ...previous };
        for (const postId of unchangedPostIds) {
          const vote = votesByPost.get(postId);
          if (vote) next[postId] = vote;
          else delete next[postId];
        }
        return next;
      });
      setVotesUserId(currentUserId);
      for (const postId of openPostIds) {
        mergeCommunityComments(postId, freshComments.filter((comment) => comment.post_id === postId));
      }
    };

    const flushVoteRefresh = async () => {
      voteRefreshTimer = null;
      const postIds = [...pendingVotePostIds];
      pendingVotePostIds.clear();
      if (!postIds.length) return;
      await voteMutationQueueRef.current.waitFor(postIds);
      if (!active) return;
      const revisions = new Map(postIds.map((postId) => [postId, getVoteRevision(postId)]));
      try {
        const states = await getCommunityVoteStates(postIds);
        if (active) applyVoteStates(states, revisions);
      } catch (refreshError) {
        console.warn("Could not refresh Community vote totals:", refreshError);
      }
    };

    const channel = supabase.channel("community:feed", { config: { private: true } });
    channel
      .on("broadcast", { event: "vote_changed" }, ({ payload }) => {
        const postId = typeof payload?.post_id === "string" ? payload.post_id : "";
        if (!postId || !postsRef.current.some((post) => post.id === postId)) return;
        advanceVoteRevision(postId);
        pendingVotePostIds.add(postId);
        if (voteRefreshTimer) clearTimeout(voteRefreshTimer);
        voteRefreshTimer = setTimeout(() => { void flushVoteRefresh(); }, 120);
      })
      .on("broadcast", { event: "comment_created" }, ({ payload }) => {
        if (
          typeof payload?.id !== "string" ||
          typeof payload?.post_id !== "string" ||
          typeof payload?.author_display_name !== "string" ||
          typeof payload?.content !== "string" ||
          typeof payload?.created_at !== "string"
        ) return;
        addCommunityCommentOnce({
          id: payload.id,
          post_id: payload.post_id,
          author_display_name: payload.author_display_name,
          content: payload.content,
          created_at: payload.created_at,
          is_deleted: false,
        });
        if (commentsOpenRef.current[payload.post_id]) {
          void getCommunityComments([payload.post_id], currentUserId)
            .then((freshComments) => {
              if (active) mergeCommunityComments(payload.post_id, freshComments);
            })
            .catch((refreshError: unknown) => {
              if (active) {
                console.warn(
                  "Could not refresh Community comment authors:",
                  refreshError,
                );
              }
            });
        }
      });

    const handleChannelStatus = (status: string) => {
      if (!active) return;
      if (status === "SUBSCRIBED") {
        hasSubscribed = true;
        setNotice((current) => current === "Live updates are reconnecting…" ? "" : current);
        void reconcileAfterConnection().catch((syncError: unknown) => {
          console.warn("Could not resync Community after reconnect:", syncError);
        });
      } else if (hasSubscribed && (status === "CHANNEL_ERROR" || status === "TIMED_OUT")) {
        setNotice("Live updates are reconnecting…");
      }
    };

    const connect = async () => {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (!active || sessionError || data.session?.user.id !== currentUserId) return;
      await supabase.realtime.setAuth(data.session.access_token);
      if (active) channel.subscribe(handleChannelStatus);
    };
    void connect().catch((connectionError: unknown) => {
      console.warn("Could not authorize Community realtime:", connectionError);
    });

    const handleVisible = () => {
      if (document.visibilityState === "visible") {
        void reconcileAfterConnection().catch((syncError: unknown) => {
          console.warn("Could not refresh Community after returning to the page:", syncError);
        });
      }
    };
    document.addEventListener("visibilitychange", handleVisible);

    return () => {
      active = false;
      if (voteRefreshTimer) clearTimeout(voteRefreshTimer);
      document.removeEventListener("visibilitychange", handleVisible);
      void supabase.removeChannel(channel);
    };
  }, [
    currentUserId,
    feedFilter,
    canReceiveRealtime,
    communityAccessUserId,
    hasLoadedInitialPosts,
    applyVoteStates,
    mergeCommunityComments,
    addCommunityCommentOnce,
    advanceVoteRevision,
    getVoteRevision,
  ]);

// ============================================================
// VISIBLE POSTS
// ============================================================

// Keep the notification target visible even when it is outside
// the normal feed limit or absent from the current feed response.
const visiblePosts = useMemo(() => {
  if (
    !notificationPost ||
    posts.some((post) => post.id === notificationPost.id)
  ) {
    return posts;
  }

  return [
    notificationPost,
    ...posts,
  ];
}, [
  posts,
  notificationPost,
]);

const selectedPost =
  visiblePosts.find(
    (post) => post.id === selectedPostId,
  ) ??
  visiblePosts[0] ??
  null;

// ============================================================
// SCROLL TO NOTIFICATION POST
// ============================================================

useEffect(() => {
  if (
    loading ||
    !notificationPostId ||
    !notificationPost ||
    notificationPost.id !== notificationPostId
  ) {
    return;
  }

  const target = document.getElementById(
    `community-post-${notificationPostId}`,
  );

  target?.scrollIntoView({
    behavior: "smooth",
    block: "center",
  });
}, [
  loading,
  notificationPostId,
  notificationPost,
  visiblePosts,
]);

  const filteredLocations = (query: string) => {
    const normalized = query.trim().toLowerCase();
    return locations
      .filter((point) =>
        transportTypeId === null ||
        point.transportTypeId === null ||
        point.transportTypeId === transportTypeId,
      )
      .filter((point) => !normalized || point.name.toLowerCase().includes(normalized))
      .slice(0, 6);
  };

  const promptLogin = () => {
    setLoginPrompt("Sign in with a registered QRoute account to participate in the Community.");
  };

  const chooseLocation = (target: Target, point: ExistingPoint) => {
    const nextPoint = {
      name: point.name,
      latitude: point.latitude,
      longitude: point.longitude,
    };
    if (target === "start") setStart(nextPoint);
    else setDestination(nextPoint);
    setActiveTarget(target === "start" ? "destination" : null);
    if (target === "start") setStartSearch("");
    else setDestinationSearch("");
  };

  const handleMapPick = (coordinates: [number, number]) => {
    if (!activeTarget) return;
    const [latitude, longitude] = coordinates;
    const point = {
      name: `Map point ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
      latitude,
      longitude,
    };
    if (activeTarget === "start") setStart(point);
    else setDestination(point);
    setActiveTarget(activeTarget === "start" ? "destination" : null);
  };

  const resetComposer = () => {
    setTitle("");
    setContent("");
    setTransportTypeId(null);
    setStart(null);
    setDestination(null);
    setActiveTarget("start");
    setStartSearch("");
    setDestinationSearch("");
    setSelectedPhotos([]);
  };

  const handlePhotoSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.target.files ?? []);
    const remaining = MAX_PHOTOS - selectedPhotos.length;
    const nextFiles = selectedFiles.slice(0, remaining);
    if (selectedFiles.length > remaining) {
      setError(`You can attach up to ${MAX_PHOTOS} photos per post.`);
    }
    try {
      const nextPhotos = await Promise.all(nextFiles.map(async (file) => {
        const validationError = validateImage(file);
        if (validationError) throw new Error(validationError);
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new Error("Unable to preview this photo."));
          reader.onerror = () => reject(new Error("Unable to preview this photo."));
          reader.readAsDataURL(file);
        });
        return { file, name: file.name, dataUrl };
      }));
      setSelectedPhotos((previous) => [...previous, ...nextPhotos].slice(0, MAX_PHOTOS));
      setError("");
    } catch (photoError) {
      setError(photoError instanceof Error ? photoError.message : "Unable to read a photo.");
    } finally {
      event.target.value = "";
    }
  };

  const submitPost = async () => {
    if (!currentUserId || !isCommunityUser) {
      if (currentUserId) {
        setError("A Registered User or Admin account is required to publish community posts.");
        return;
      }
      promptLogin();
      return;
    }
    if (!title.trim() || !content.trim() || !start || !destination) {
      setError("Add a title, description, starting point, and destination.");
      return;
    }
    setIsSubmitting(true);
    setError("");
    let uploadedPhotoPaths: string[] = [];
    try {
      uploadedPhotoPaths = await uploadCommunityPostPhotos(selectedPhotos.map((photo) => photo.file));
      const created = await createCommunityPost({
        title: title.trim(),
        content: content.trim(),
        start,
        destination,
        transportTypeId,
        photoPaths: uploadedPhotoPaths,
      });
      setPosts((previous) => [created, ...previous]);
      setSelectedPostId(created.id);
      setShowCreatePost(false);
      resetComposer();
      setNotice("Your post is now public.");
    } catch (submitError) {
      if (uploadedPhotoPaths.length) {
        await removeCommunityPostPhotos(uploadedPhotoPaths).catch(() => undefined);
      }

      if (isCommunityMutedError(submitError)) {
        setError("");
        setShowMutedActionPopup(true);
      } else {
        setError(
          submitError instanceof Error
            ? submitError.message
            : "Unable to publish your post.",
        );
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const reactToPost = (post: CommunityPost, type: CommunityVoteType) => {
    if (!currentUserId || !isCommunityUser) {
      if (currentUserId) {
        setError("A Registered User or Admin account is required to vote.");
        return;
      }
      promptLogin();
      return;
    }
    setError("");
    const currentVote = Object.prototype.hasOwnProperty.call(requestedVotesRef.current, post.id)
      ? requestedVotesRef.current[post.id]
      : votesUserId === currentUserId ? votes[post.id] ?? null : null;
    const nextVote = currentVote === type ? null : type;
    requestedVotesRef.current[post.id] = nextVote;
    const revision = advanceVoteRevision(post.id);
    setVotesUserId(currentUserId);
    setVotes((previous) => {
      const next = { ...previous };
      if (nextVote) next[post.id] = nextVote;
      else delete next[post.id];
      return next;
    });

    void voteMutationQueueRef.current.run(post.id, async () => {
      try {
        const savedState = nextVote
          ? await setCommunityVote(post.id, nextVote)
          : await removeCommunityVote(post.id);
        applyVoteStates([savedState], new Map([[post.id, revision]]));
      } catch (voteError) {
        // A mute only blocks creating/changing a vote. Removing an existing
        // vote is intentionally still allowed.
        const mutedFailure =
          nextVote !== null && isCommunityMutedError(voteError);

        if (mutedFailure) {
          setError("");
          setShowMutedActionPopup(true);
        }

        if (getVoteRevision(post.id) === revision) {
          let refreshed = false;

          try {
            const [savedState] = await getCommunityVoteStates([post.id]);

            if (savedState) {
              applyVoteStates(
                [savedState],
                new Map([[post.id, revision]]),
              );
              refreshed = true;
            }
          } catch {
            // Fall through and restore the last known vote below.
          }

          if (!refreshed) {
            if (currentVote) {
              requestedVotesRef.current[post.id] = currentVote;
            } else {
              delete requestedVotesRef.current[post.id];
            }

            setVotes((previous) => {
              const next = { ...previous };

              if (currentVote) {
                next[post.id] = currentVote;
              } else {
                delete next[post.id];
              }

              return next;
            });

            if (!mutedFailure) {
              setError(
                voteError instanceof Error
                  ? voteError.message
                  : "Unable to save your vote.",
              );
            }
          }
        }
      }
    });
  };

  const toggleComments = async (postId: string) => {
    const opening = !commentsOpenRef.current[postId];
    const nextOpen = { ...commentsOpenRef.current, [postId]: opening };
    commentsOpenRef.current = nextOpen;
    setCommentsOpen(nextOpen);
    if (!opening || comments[postId]) return;
    setCommentsLoading((previous) => ({ ...previous, [postId]: true }));
    try {
      const detail = await getCommunityPost(postId, currentUserId);
      mergeCommunityComments(postId, detail.comments);
    } catch (commentError) {
      setError(commentError instanceof Error ? commentError.message : "Unable to load comments.");
    } finally {
      setCommentsLoading((previous) => ({ ...previous, [postId]: false }));
    }
  };

  const submitComment = async (postId: string) => {
    if (!currentUserId || !isCommunityUser) {
      if (currentUserId) {
        setError("A Registered User or Admin account is required to comment.");
        return;
      }
      promptLogin();
      return;
    }
    const text = (commentDrafts[postId] ?? "").trim();
    if (!text) return;
    try {
      const created = await createCommunityComment(postId, text);
      addCommunityCommentOnce(created);
      setCommentDrafts((previous) => ({ ...previous, [postId]: "" }));
    } catch (commentError) {
      if (isCommunityMutedError(commentError)) {
        setError("");
        setShowMutedActionPopup(true);
        return;
      }

      setError(
        commentError instanceof Error
          ? commentError.message
          : "Unable to submit your comment.",
      );
    }
  };

  const openReportDialog = (target: CommunityReportTarget) => {
    if (!currentUserId || !isCommunityUser) {
      if (currentUserId) {
        setError("A Registered User or Admin account is required to submit a report.");
        return;
      }
      promptLogin();
      return;
    }
    setReportTarget(target);
    setReportReason("");
    setReportDetails("");
    setReportError("");
    setReportSuccess("");
  };

  const closeReportDialog = () => {
    if (reportSubmitting) return;
    setReportTarget(null);
    setReportError("");
    setReportSuccess("");
  };

  const submitReport = async () => {
    if (!reportTarget || reportSubmitting || reportSuccess) return;
    const reason = COMMUNITY_REPORT_REASONS.find(
      (option) => option === reportReason.trim(),
    );
    const details = reportDetails.trim();
    if (!reason) {
      setReportError("Select a valid report reason.");
      return;
    }
    const validationError = validateCommunityReportDraft(reason, details);
    if (validationError) {
      setReportError(validationError);
      return;
    }

    setReportSubmitting(true);
    setReportError("");
    try {
      await reportCommunityTarget(
        reportTarget,
        reason,
        details,
      );
      setReportSuccess("Report submitted. Thank you for helping keep the community safe.");
      setError("");
      setNotice("Your report was submitted successfully.");
    } catch (reportErrorValue) {
      if (isCommunityMutedError(reportErrorValue)) {
        setReportError("");
        setShowMutedActionPopup(true);
      } else {
        setReportError(
          reportErrorValue instanceof Error
            ? reportErrorValue.message
            : "Unable to submit your report.",
        );
      }
    } finally {
      setReportSubmitting(false);
    }
  };

  const locationPicker = (target: Target, value: CommunityPoint | null, query: string) => {
    const setQuery = target === "start" ? setStartSearch : setDestinationSearch;
    const results = filteredLocations(query);
    return (
      <div className="relative rounded-lg border border-gray-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              {target === "start" ? "Starting point" : "Destination"}
            </p>
            <p className="mt-1 text-sm font-medium text-gray-800">
              {value?.name ?? "Choose a transit point or map location"}
            </p>
            {value && (
              <p className="text-xs text-gray-500">
                {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setActiveTarget(activeTarget === target ? null : target)}
            className={`rounded-lg px-3 py-2 text-xs font-semibold ${activeTarget === target ? "bg-[#12395A] text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
          >
            {activeTarget === target ? "Click the map" : "Choose on map"}
          </button>
        </div>
        <label className="mt-3 block text-xs font-medium text-gray-600">
          Search existing approved points
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search terminal or stop"
            className="mt-1 h-9 w-full rounded-lg border border-gray-200 px-3 text-sm outline-none focus:border-[#12395A]"
          />
        </label>
        {query && (
          <div className="absolute inset-x-3 top-[116px] z-[1000] max-h-44 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
            {results.length ? results.map((point) => (
              <button
                type="button"
                key={`${point.kind}-${point.id}`}
                onClick={() => chooseLocation(target, point)}
                className="block w-full border-b border-gray-100 px-3 py-2 text-left hover:bg-blue-50"
              >
                <span className="block text-sm font-medium text-gray-800">{point.name}</span>
                <span className="text-xs text-gray-500">{point.kind === "terminal" ? "Terminal" : point.stopType === "train_station" ? "Station" : "Stop"}</span>
              </button>
            )) : <p className="px-3 py-3 text-sm text-gray-500">No matching approved points.</p>}
          </div>
        )}
      </div>
    );
  };

  return (
    <main className="relative min-h-screen bg-[#f7f7f7] text-gray-900">
      <AppSidebar
        currentUserId={currentUserId}
        isAdmin={isAdmin}
        activeItem="Community"
        onRequireLogin={promptLogin}
      />

      <div className="ml-[64px] min-h-screen sm:ml-[72px] lg:ml-[250px]">
        <PageHeader title="QRoute Community" description="Share commute questions and local experiences." className="fixed left-[64px] right-0 top-0 z-[1500] min-h-[104px] min-w-0 sm:left-[72px] lg:left-[250px]">
          <div className="relative flex items-center gap-3">
  <ProfileDropdown
    currentUserId={currentUserId}
    onLogout={async () => {
      onLogout();
    }}
  />
</div>
        </PageHeader>

        <div className="mx-auto max-w-[1050px] px-5 pb-10 pt-[124px]">
          <section className="min-w-0">
            <button
              type="button"
              onClick={() => currentUserId && isCommunityUser ? setShowCreatePost(true) : currentUserId ? setError("A Registered User or Admin account is required to publish community posts.") : promptLogin()}
              className="group flex w-full items-center gap-4 rounded-xl border border-gray-200 bg-white px-5 py-4 text-left shadow-sm transition hover:bg-gray-50 hover:shadow-md"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#12395A] text-white"><Plus size={21} /></span>
              <span><strong className="block text-sm">Create a community post</strong><small className="text-gray-500">Ask a question or share a commute experience</small></span>
            </button>

            <div className="mt-5 flex gap-2">
              {(["Public Feed", "My Posts"] as FeedFilter[]).map((filter) => (
                <button key={filter} type="button" onClick={() => {
                  if (filter === "My Posts" && !currentUserId) { promptLogin(); return; }
                  setFeedFilter(filter);
                }} className={`rounded-lg px-4 py-2 text-sm font-semibold ${feedFilter === filter ? "bg-[#12395A] text-white" : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-100"}`}>
                  {filter}
                </button>
              ))}
              <button type="button" onClick={() => void reloadPosts()} aria-label="Refresh posts" className="ml-auto rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-600 hover:bg-gray-100">Refresh</button>
            </div>

            {notificationPostLoading && (
              <p
                role="status"
                className="mt-4 rounded-lg border border-[#6355F5]/20 bg-[#F7F6FF] px-4 py-3 text-sm text-[#5145C9]"
              >
                Opening the Community post from your notification…
              </p>
            )}

            {notificationPostError && (
              <p
                role="alert"
                className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
              >
                {notificationPostError}
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {error}
              </p>
            )}

            {notice && (
              <p
                role="status"
                className="mt-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
              >
                {notice}
              </p>
            )}
            {loading ? <p role="status" className="mt-6 rounded-xl bg-white p-8 text-center text-sm text-gray-500">Loading community posts…</p> : (
              <div className="mt-4 space-y-3">
                {visiblePosts.map((post) => (
                  <article
                    id={`community-post-${post.id}`}
                    key={post.id}
                    className={`rounded-xl border bg-white p-4 shadow-sm transition-all duration-300 ${
                      notificationPostId === post.id
                        ? "border-[#6355F5] ring-2 ring-[#6355F5]/20"
                        : selectedPost?.id === post.id
                          ? "border-[#12395A] ring-1 ring-[#12395A]/15"
                          : "border-gray-200"
                    }`}
                  >
                    {notificationPostId === post.id && (
                      <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-[#EEEDFF] px-3 py-1.5 text-[11px] font-semibold text-[#6355F5]">
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 rounded-full bg-[#6355F5]"
                        />
                        Opened from notification
                      </div>
                    )}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <CommunityAuthorAvatar
                          photoUrl={communityPhotoUrls[post.author_id ?? ""]?.profilePhotoUrl}
                          googlePhotoUrl={
                            communityPhotoUrls[post.author_id ?? ""]?.googleProfilePhotoUrl ??
                            (post.author_id === currentUserId
                              ? profileAccount?.googleProfilePhotoUrl
                              : null)
                          }
                        />
                        <div className="min-w-0">
                          <p className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold">
                            <span className="truncate">{post.author_display_name}</span>
                            <CommunityAuthorBadges
                              badgeKeys={communityBadgesByAuthorId[post.author_id ?? ""] ?? []}
                            />
                            {post.author_is_admin && (
                              <span aria-label="Admin" className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#12395A]">
                                Admin
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-gray-500">{formatDate(post.created_at)}</p>

                          {feedFilter === "My Posts" && post.is_hidden && (
                            <div className="mt-2">
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
                                <EyeOff size={14} />
                                Hidden
                              </span>
                              <p className="mt-1 text-xs leading-relaxed text-red-600">
                                This post is hidden from the public feed. Only you and authorized moderators can view it.
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPostId(post.id);
                          setMapRecenterRequests((previous) => ({
                            ...previous,
                            [post.id]: (previous[post.id] ?? 0) + 1,
                          }));
                          window.requestAnimationFrame(() => {
                            document
                              .querySelector<HTMLElement>(
                                `[data-community-map-post="${post.id}"]`,
                              )
                              ?.scrollIntoView({ behavior: "smooth", block: "center" });
                          });
                        }}
                        className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#12395A] hover:bg-blue-50"
                      >
                        Locate on Map
                      </button>
                    </div>
                    <button type="button" onClick={() => setSelectedPostId(post.id)} className="mt-3 block w-full text-left">
                      <h2 className="text-base font-bold text-gray-900">{post.title}</h2>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">{post.content}</p>
                    </button>
                    <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-[#f4f8fb] px-3 py-2 text-xs text-gray-700">
                      <span className="font-semibold">{post.start_name}</span><ArrowRight size={14} /><span className="font-semibold">{post.destination_name}</span>
                      {post.transport_type && <span className="ml-auto rounded-full bg-white px-2.5 py-1 text-[#12395A]">{post.transport_type}</span>}
                    </div>
                    {post.photos.length > 0 && (
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {post.photos.map((photo) => (
                          <CommunityPhoto
                            key={photo.path}
                            src={photo.url}
                            alt={`Photo attached to ${post.title}`}
                            className="h-32 w-full object-cover"
                          />
                        ))}
                      </div>
                    )}
                    {selectedPost?.id === post.id && (
                      <div className="mt-3">
                        <div data-community-map-post={post.id}>
                          <CommunityPostMap
                          start={{ name: post.start_name, latitude: post.start_latitude, longitude: post.start_longitude }}
                          destination={{ name: post.destination_name, latitude: post.destination_latitude, longitude: post.destination_longitude }}
                          transportType={post.transport_type ?? ""}
                          routeColor={transportTypes.find((type) => type.id === post.transport_type_id)?.color ?? "#2563eb"}
                          recenterRequest={mapRecenterRequests[post.id] ?? 0}
                          height="h-[300px]"
                          />
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-gray-600">
                          <p><strong>Start</strong><br />{post.start_name}</p>
                          <p><strong>Destination</strong><br />{post.destination_name}</p>
                        </div>
                        <p className="mt-2 text-xs text-gray-500">The line visualizes submitted locations and does not necessarily show a transit route.</p>
                      </div>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2">
                      <button type="button" onClick={() => { setVoteAnimationTokens((previous) => ({ ...previous, [post.id]: { like: (previous[post.id]?.like ?? 0) + 1, dislike: previous[post.id]?.dislike ?? 0 } })); void reactToPost(post, "upvote"); }} aria-pressed={currentUserId === votesUserId && votes[post.id] === "upvote"} className={`community-reaction community-reaction-like inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm ${currentUserId === votesUserId && votes[post.id] === "upvote" ? "bg-green-50 text-green-700" : "text-gray-600 hover:bg-gray-100"}`}><span key={`like-${post.id}-${voteAnimationTokens[post.id]?.like ?? 0}`} className={`community-reaction-icon ${(voteAnimationTokens[post.id]?.like ?? 0) > 0 ? "community-reaction-animate-like" : ""}`}><ThumbsUp size={16} /></span>{post.upvotes}</button>
                      <button type="button" onClick={() => { setVoteAnimationTokens((previous) => ({ ...previous, [post.id]: { like: previous[post.id]?.like ?? 0, dislike: (previous[post.id]?.dislike ?? 0) + 1 } })); void reactToPost(post, "downvote"); }} aria-pressed={currentUserId === votesUserId && votes[post.id] === "downvote"} className={`community-reaction community-reaction-dislike inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm ${currentUserId === votesUserId && votes[post.id] === "downvote" ? "bg-red-50 text-red-700" : "text-gray-600 hover:bg-gray-100"}`}><span key={`dislike-${post.id}-${voteAnimationTokens[post.id]?.dislike ?? 0}`} className={`community-reaction-icon ${(voteAnimationTokens[post.id]?.dislike ?? 0) > 0 ? "community-reaction-animate-dislike" : ""}`}><ThumbsDown size={16} /></span>{post.downvotes}</button>
                      <button type="button" onClick={() => void toggleComments(post.id)} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600 hover:bg-gray-100"><MessageSquare size={16} />{post.comment_count} Comments</button>
                      {isCommunityUser && (
                        <>
                          <button type="button" onClick={() => openReportDialog({ kind: "post", postId: post.id })} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600 hover:bg-gray-100"><Flag size={16} />Report post</button>
                          <button type="button" onClick={() => openReportDialog({ kind: "post-author", postId: post.id })} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600 hover:bg-gray-100"><Flag size={16} />Report author</button>
                        </>
                      )}
                    </div>

                    {commentsOpen[post.id] && (
                      <div className="mt-2 space-y-2 border-t border-gray-100 pt-3">
                        {commentsLoading[post.id] && <p role="status" className="text-sm text-gray-500">Loading comments…</p>}
                        {(comments[post.id] ?? []).map((comment) => <div key={comment.id} className="rounded-lg bg-gray-50 px-3 py-2"><div className="flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-2"><CommunityAuthorAvatar photoUrl={communityPhotoUrls[comment.author_id ?? ""]?.profilePhotoUrl} googlePhotoUrl={communityPhotoUrls[comment.author_id ?? ""]?.googleProfilePhotoUrl ?? (comment.author_id === currentUserId ? profileAccount?.googleProfilePhotoUrl : null)} /><strong className="flex min-w-0 items-center gap-1.5 truncate text-xs"><span className="truncate">{comment.author_display_name}</span><CommunityAuthorBadges badgeKeys={communityBadgesByAuthorId[comment.author_id ?? ""] ?? []} />{comment.author_is_admin && <span aria-label="Admin" className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#12395A]">Admin</span>}</strong></div><time className="shrink-0 text-[11px] text-gray-500">{formatDate(comment.created_at)}</time></div><p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700">{comment.content}</p>{isCommunityUser && <div className="mt-1 flex gap-2"><button type="button" onClick={() => openReportDialog({ kind: "comment", commentId: comment.id })} className="inline-flex items-center gap-1 rounded px-1 py-1 text-xs text-gray-600 hover:bg-gray-100"><Flag size={13} />Report comment</button><button type="button" onClick={() => openReportDialog({ kind: "comment-author", commentId: comment.id })} className="inline-flex items-center gap-1 rounded px-1 py-1 text-xs text-gray-600 hover:bg-gray-100"><Flag size={13} />Report author</button></div>}</div>)}
                        {!commentsLoading[post.id] && (comments[post.id]?.length ?? 0) === 0 && <p className="text-sm text-gray-500">No comments yet.</p>}
                        {currentUserId && isCommunityUser ? <div className="flex gap-2"><input maxLength={1000} value={commentDrafts[post.id] ?? ""} onChange={(event) => setCommentDrafts((previous) => ({ ...previous, [post.id]: event.target.value }))} onKeyDown={(event) => { if (event.key === "Enter") void submitComment(post.id); }} placeholder="Write a comment…" className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-[#12395A]" /><button type="button" onClick={() => void submitComment(post.id)} aria-label="Send comment" className="rounded-lg bg-[#12395A] px-3 text-white"><Send size={16} /></button></div> : <button type="button" onClick={currentUserId ? () => setError("A Registered User or Admin account is required to comment.") : promptLogin} className="text-sm font-medium text-[#12395A] underline">{currentUserId ? "Registered Users and Admins can comment" : "Sign in to comment"}</button>}
                      </div>
                    )}
                  </article>
                ))}
                {!visiblePosts.length && <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center"><MessageSquare size={28} className="mx-auto text-gray-400" /><p className="mt-3 font-semibold">{feedFilter === "My Posts" ? "You haven’t published a post yet." : "No community posts yet."}</p><p className="mt-1 text-sm text-gray-500">Posts from QRoute members appear here as soon as they are published.</p></div>}
              </div>
            )}
          </section>

        </div>
      </div>

      {showCreatePost && (
        <div className="fixed inset-0 z-[5000] flex items-center justify-center bg-black/50 p-3 sm:p-6" onClick={() => setShowCreatePost(false)}>
          <section role="dialog" aria-modal="true" aria-labelledby="community-create-title" onClick={(event) => event.stopPropagation()} className="max-h-[94vh] w-full max-w-[900px] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="mb-5 flex items-start justify-between gap-3"><div><h2 id="community-create-title" className="text-xl font-bold text-[#12395A]">Create a public post</h2><p className="mt-1 text-sm text-gray-500">Your post will be visible as soon as you publish it.</p></div><button type="button" onClick={() => setShowCreatePost(false)} aria-label="Close" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X size={20} /></button></div>
            {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div className="space-y-4">
                <label className="block text-sm font-medium">Title<input maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-gray-200 px-3 outline-none focus:border-[#12395A]" placeholder="What should commuters know?" /></label>
                <label className="block text-sm font-medium">Description<textarea maxLength={5000} rows={5} value={content} onChange={(event) => setContent(event.target.value)} className="mt-1 w-full resize-y rounded-lg border border-gray-200 px-3 py-2 outline-none focus:border-[#12395A]" placeholder="Share your question or experience…" /></label>
                <div>
                  <input ref={photoInputRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(event) => void handlePhotoSelection(event)} />
                  <button type="button" onClick={() => photoInputRef.current?.click()} disabled={selectedPhotos.length >= MAX_PHOTOS} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
                    <ImagePlus size={17} /> Add photos ({selectedPhotos.length}/{MAX_PHOTOS})
                  </button>
                  {selectedPhotos.length > 0 && (
                    <div className="mt-3 grid grid-cols-3 gap-2">
                      {selectedPhotos.map((photo, index) => (
                        <div key={`${photo.name}-${index}`} className="relative overflow-hidden rounded-lg border border-gray-200">
                          <img src={photo.dataUrl} alt={`Preview of ${photo.name}`} className="h-24 w-full object-cover" />
                          <button type="button" aria-label={`Remove ${photo.name}`} onClick={() => setSelectedPhotos((previous) => previous.filter((_, photoIndex) => photoIndex !== index))} className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-gray-700 shadow"><X size={14} /></button>
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="mt-1 text-xs text-gray-500">JPEG, PNG, or WebP, up to 5 MB each. Up to five photos.</p>
                </div>
                <label className="block text-sm font-medium">Transportation type (optional)<select value={transportTypeId ?? ""} onChange={(event) => setTransportTypeId(event.target.value ? Number(event.target.value) : null)} className="mt-1 h-10 w-full rounded-lg border border-gray-200 bg-white px-3"><option value="">Any / not specified</option>{transportTypes.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</select></label>
                {locationPicker("start", start, startSearch)}
                {locationPicker("destination", destination, destinationSearch)}
              </div>
              <div><p className="mb-2 text-sm font-medium text-gray-700">Choose {activeTarget === "destination" ? "destination" : "starting point"} by searching or clicking the map.</p><CommunityPostMap start={start} destination={destination} activeTarget={activeTarget} existingPoints={locations.filter((point) => transportTypeId === null || point.transportTypeId === null || point.transportTypeId === transportTypeId)} onMapPick={handleMapPick} onExistingPointPick={(point) => activeTarget && chooseLocation(activeTarget, point)} transportType={transportTypes.find((type) => type.id === transportTypeId)?.name ?? ""} routeColor={transportTypes.find((type) => type.id === transportTypeId)?.color ?? "#2563eb"} height="h-[300px]" /><p className="mt-2 text-xs text-gray-500">Select a start or destination above, then click any map location. The line only visualizes your selected points.</p></div>
            </div>
            <div className="mt-6 flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end"><button type="button" onClick={() => { setShowCreatePost(false); resetComposer(); }} className="rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-50">Cancel</button><button type="button" disabled={isSubmitting} onClick={() => void submitPost()} className="rounded-lg bg-[#12395A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1b4b6f] disabled:opacity-50">{isSubmitting ? "Publishing…" : "Publish post"}</button></div>
          </section>
        </div>
      )}

      {reportTarget && (
        <div className="fixed inset-0 z-[6500] flex items-center justify-center bg-black/50 p-4" onClick={closeReportDialog}>
          <section role="dialog" aria-modal="true" aria-labelledby="community-report-title" className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="community-report-title" className="text-lg font-bold text-[#12395A]">
                  {reportTarget.kind === "post"
                    ? "Report this post"
                    : reportTarget.kind === "comment"
                      ? "Report this comment"
                      : "Report this user"}
                </h2>
                <p className="mt-1 text-sm text-gray-500">Your report is sent to the QRoute admins for review.</p>
              </div>
              <button type="button" onClick={closeReportDialog} aria-label="Close report dialog" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100"><X size={20} /></button>
            </div>
            <form className="mt-5 space-y-4" onSubmit={(event) => { event.preventDefault(); void submitReport(); }}>
              <label className="block text-sm font-medium text-gray-700">
                Reason
                <select
                  autoFocus
                  required
                  value={reportReason}
                  onChange={(event) => {
                    setReportReason(event.target.value);
                    if (event.target.value !== "Other") setReportDetails("");
                  }}
                  disabled={reportSubmitting || Boolean(reportSuccess)}
                  className="mt-1 h-10 w-full rounded-lg border border-gray-200 bg-white px-3 outline-none focus:border-[#12395A] disabled:bg-gray-50"
                >
                  <option value="">Select a reason</option>
                  {COMMUNITY_REPORT_REASONS.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </label>
              {reportReason === "Other" && (
                <label className="block text-sm font-medium text-gray-700">
                  Explanation (required)
                  <textarea
                    required
                    maxLength={2000}
                    rows={5}
                    value={reportDetails}
                    onChange={(event) => setReportDetails(event.target.value)}
                    placeholder="Tell the admins why you are reporting this target."
                    disabled={reportSubmitting || Boolean(reportSuccess)}
                    className="mt-1 w-full resize-y rounded-lg border border-gray-200 px-3 py-2 outline-none focus:border-[#12395A] disabled:bg-gray-50"
                  />
                </label>
              )}
              {reportError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{reportError}</p>}
              {reportSuccess && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{reportSuccess}</p>}
              <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                <button type="button" onClick={closeReportDialog} disabled={reportSubmitting} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:opacity-50">{reportSuccess ? "Done" : "Cancel"}</button>
                <button type="submit" disabled={reportSubmitting || Boolean(reportSuccess)} className="rounded-lg bg-[#12395A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1b4b6f] disabled:opacity-50">{reportSubmitting ? "Submitting…" : reportSuccess ? "Submitted" : "Submit report"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      
      {showMutedActionPopup && (
        <div
          className="fixed inset-0 z-[7000] flex items-center justify-center bg-black/40 p-4"
          onClick={() => setShowMutedActionPopup(false)}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="community-muted-title"
            aria-describedby="community-muted-description"
            className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-50">
              <ShieldAlert size={28} className="text-red-600" />
            </div>

            <h2
              id="community-muted-title"
              className="mt-4 text-lg font-bold text-gray-900"
            >
              Your account is currently muted
            </h2>

            <p
              id="community-muted-description"
              className="mt-2 text-sm leading-relaxed text-gray-600"
            >
              Community participation is disabled while the mute is active.
            </p>

            <button
              type="button"
              onClick={() => setShowMutedActionPopup(false)}
              className="mt-5 w-full rounded-lg bg-[#12395A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1b4b6f]"
            >
              Understood
            </button>
          </section>
        </div>
      )}

      {loginPrompt && (
        <div
          className="fixed inset-0 z-[6000] flex items-center justify-center bg-black/30"
          onClick={() => setLoginPrompt("")}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-[320px] rounded-xl bg-white p-6 text-center shadow-[0_4px_20px_rgba(0,0,0,0.2)]"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 className="text-[18px] font-semibold text-gray-900">
              Sign in to access this
            </h2>

            <p className="mt-2 text-[12px] leading-relaxed text-gray-600">
              Please log in or sign in to your QRoute account to access this
              feature.
            </p>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setLoginPrompt("")}
                className="h-9 flex-1 rounded-[6px] border border-gray-300 bg-white text-[11px] font-medium text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => {
                  setLoginPrompt("");
                  navigate("/login");
                }}
                className="h-9 flex-1 rounded-[6px] bg-[#6355F5] text-[11px] font-medium text-white hover:bg-[#5547E8]"
              >
                Sign In
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}