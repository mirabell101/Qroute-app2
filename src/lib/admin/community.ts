import { requestAdmin } from "./request";
import type { CommunityPost } from "@/lib/community";

export interface AdminCommunityPostModerationState {
  id: string;
  isHidden: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export async function getAdminCommunityPosts(
  expectedUserId: string,
): Promise<CommunityPost[]> {
  const payload = await requestAdmin("/posts", expectedUserId);

  if (!Array.isArray(payload.posts)) {
    throw new Error("Admin service returned invalid community post data.");
  }

  return payload.posts as CommunityPost[];
}

/** Fetches visibility for one exact reported post, regardless of feed/list limits. */
export async function getAdminCommunityPostModerationState(
  expectedUserId: string,
  id: string,
): Promise<AdminCommunityPostModerationState> {
  const payload = await requestAdmin(
    `/posts/${encodeURIComponent(id)}/moderation-state`,
    expectedUserId,
  );

  if (
    !isRecord(payload.post) ||
    payload.post.id !== id ||
    typeof payload.post.isHidden !== "boolean"
  ) {
    throw new Error("Admin service returned invalid community post moderation data.");
  }

  return {
    id,
    isHidden: payload.post.isHidden,
  };
}

export async function deleteAdminCommunityPost(
  expectedUserId: string,
  id: string,
): Promise<void> {
  await requestAdmin(`/posts/${encodeURIComponent(id)}`, expectedUserId, {
    method: "DELETE",
  });
}

export async function setAdminPostVisibility(
  expectedUserId: string,
  postId: string,
  isHidden: boolean,
  source?: "reports_management",
): Promise<void> {
  await requestAdmin(`/posts/${encodeURIComponent(postId)}/visibility`, expectedUserId, {
    method: "PATCH",
    body: {
      isHidden,
      ...(source ? { source } : {}),
    },
  });
}
