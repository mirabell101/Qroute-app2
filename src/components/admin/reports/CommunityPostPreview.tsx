import { useEffect, useState } from "react";
import {
  ArrowRight,
  MessageSquare,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import AccountAvatar from "@/components/account/AccountAvatar";
import { AdminCommunityPhoto } from "@/components/admin/AdminCommunityPhoto";
import { CommunityPostMap } from "@/components/map/CommunityPostMap";
import {
  getCommunityPost,
  getCommunityProfilePhotoUrls,
  type CommunityAuthorPhotoUrls,
  type CommunityComment,
  type CommunityPost,
} from "@/lib/community";
import { getTransportOptions, type TransportTypeOption } from "@/lib/contributions";
import { formatCommunityPostDate } from "../../../pages/admin/reports/reportsModel";

interface CommunityPostPreviewProps {
  postId: string | null;
  expectedUserId: string | null;
  isHiddenOverride?: boolean;
  isDeleted?: boolean;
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

export default function CommunityPostPreview({
  postId,
  expectedUserId,
  isHiddenOverride,
  isDeleted = false,
}: CommunityPostPreviewProps) {
  const [post, setPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [authorPhotos, setAuthorPhotos] = useState<
    Record<string, CommunityAuthorPhotoUrls>
  >({});
  const [transportTypes, setTransportTypes] = useState<TransportTypeOption[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    if (!postId) {
      setPost(null);
      setComments([]);
      setAuthorPhotos({});
      setErrorMessage("This Post report does not contain a usable post ID.");
      setIsLoading(false);
      return () => {
        active = false;
      };
    }

    if (!expectedUserId) {
      setPost(null);
      setComments([]);
      setAuthorPhotos({});
      setErrorMessage("The active admin account could not be verified.");
      setIsLoading(false);
      return () => {
        active = false;
      };
    }

    setPost(null);
    setComments([]);
    setAuthorPhotos({});
    setErrorMessage(null);
    setIsLoading(true);

    const loadPreview = async () => {
      try {
        const detail = await getCommunityPost(postId, expectedUserId);
        if (!active) return;

        setPost(detail.post);
        setComments(detail.comments ?? []);

        const authorIds = [
          ...new Set(
            [detail.post.author_id, ...(detail.comments ?? []).map((comment) => comment.author_id)].filter(
              (authorId): authorId is string =>
                typeof authorId === "string" && authorId.trim().length > 0,
            ),
          ),
        ];

        if (authorIds.length > 0) {
          try {
            const photos = await getCommunityProfilePhotoUrls(
              expectedUserId,
              authorIds,
            );
            if (active) setAuthorPhotos(photos);
          } catch {
            // Keep the post visible when profile-photo resolution is unavailable.
            if (active) setAuthorPhotos({});
          }
        }
      } catch (error: unknown) {
        if (active) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unable to load the reported community post.",
          );
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void loadPreview();

    return () => {
      active = false;
    };
  }, [postId, expectedUserId, reloadCount]);

  useEffect(() => {
    let active = true;

    if (!expectedUserId) {
      setTransportTypes([]);
      return () => {
        active = false;
      };
    }

    void getTransportOptions(expectedUserId)
      .then((options) => {
        if (active) setTransportTypes(options.types);
      })
      .catch(() => {
        if (active) setTransportTypes([]);
      });

    return () => {
      active = false;
    };
  }, [expectedUserId]);

  if (isLoading) {
    return (
      <div
        role="status"
        className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-500"
      >
        Loading the community post preview...
      </div>
    );
  }

  if (errorMessage || !post) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-red-200 bg-red-50 px-4 py-3"
      >
        <p className="text-sm text-red-800">
          {errorMessage ?? "The reported post could not be loaded."}
        </p>
        <button
          type="button"
          onClick={() => setReloadCount((count) => count + 1)}
          className="mt-2 text-xs font-semibold text-red-800 underline underline-offset-2"
        >
          Retry loading post preview
        </button>
      </div>
    );
  }

  const authorPhoto = authorPhotos[post.author_id ?? ""];
  const isHidden = isHiddenOverride ?? post.is_hidden;

  return (
    <div className="space-y-3">
      {isDeleted && (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          This post has been permanently deleted. The preview below shows the
          content that was loaded before deletion.
        </p>
      )}

      <article className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
        {/* Community author header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <CommunityAuthorAvatar
              photoUrl={authorPhoto?.profilePhotoUrl}
              googlePhotoUrl={authorPhoto?.googleProfilePhotoUrl}
            />

            <div className="min-w-0">
              <p className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold">
                <span className="truncate">{post.author_display_name}</span>
                {post.author_is_admin && (
                  <span
                    aria-label="Admin"
                    className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#12395A]"
                  >
                    Admin
                  </span>
                )}
              </p>
              <p className="text-xs text-gray-500">
                {formatCommunityPostDate(post.created_at)}
              </p>
            </div>
          </div>

          {isHidden && (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
              Hidden
            </span>
          )}
        </div>

        {/* Post title and content */}
        <div className="mt-3">
          <h2 className="break-words text-base font-bold text-gray-900">
            {post.title}
          </h2>
          <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-gray-700">
            {post.content}
          </p>
        </div>

        {/* Route summary */}
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-[#f4f8fb] px-3 py-2 text-xs text-gray-700">
          <span className="font-semibold">{post.start_name}</span>
          <ArrowRight size={14} />
          <span className="font-semibold">{post.destination_name}</span>
          {post.transport_type && (
            <span className="ml-auto rounded-full bg-white px-2.5 py-1 text-[#12395A]">
              {post.transport_type}
            </span>
          )}
        </div>

        {/* Attached photos */}
        {post.photos?.length > 0 && (
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {post.photos.map((photo) => (
              <AdminCommunityPhoto
                key={photo.path}
                src={photo.url}
                alt={`Photo attached to ${post.title}`}
                className="h-32 w-full object-cover"
              />
            ))}
          </div>
        )}

        {/* Actual Community map */}
        <div className="mt-3">
          <CommunityPostMap
            start={{
              name: post.start_name,
              latitude: post.start_latitude,
              longitude: post.start_longitude,
            }}
            destination={{
              name: post.destination_name,
              latitude: post.destination_latitude,
              longitude: post.destination_longitude,
            }}
            transportType={post.transport_type ?? ""}
            routeColor={
              transportTypes.find((type) => type.id === post.transport_type_id)
                ?.color ?? "#2563eb"
            }
            height="h-[300px]"
          />

          <div className="mt-2 grid grid-cols-2 gap-2 text-xs text-gray-600">
            <p>
              <strong>Start</strong>
              <br />
              {post.start_name}
            </p>
            <p>
              <strong>Destination</strong>
              <br />
              {post.destination_name}
            </p>
          </div>

          <p className="mt-2 text-xs text-gray-500">
            The line visualizes submitted locations and does not necessarily
            show a transit route.
          </p>
        </div>

        {/* Read-only engagement totals */}
        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600">
            <ThumbsUp size={16} />
            {post.upvotes}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600">
            <ThumbsDown size={16} />
            {post.downvotes}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm text-gray-600">
            <MessageSquare size={16} />
            {post.comment_count} Comments
          </span>
        </div>

        {/* Read-only comments */}
        <div className="mt-2 space-y-2 border-t border-gray-100 pt-3">
          {comments.length > 0 ? (
            comments.map((comment) => {
              const commentPhoto = authorPhotos[comment.author_id ?? ""];
              return (
                <div key={comment.id} className="rounded-lg bg-gray-50 px-3 py-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <CommunityAuthorAvatar
                        photoUrl={commentPhoto?.profilePhotoUrl}
                        googlePhotoUrl={commentPhoto?.googleProfilePhotoUrl}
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
                      {formatCommunityPostDate(comment.created_at)}
                    </time>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700">
                    {comment.content}
                  </p>
                </div>
              );
            })
          ) : (
            <p className="text-sm text-gray-500">No comments yet.</p>
          )}
        </div>
      </article>
    </div>
  );
}
