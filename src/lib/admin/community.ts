import { requestAdmin } from "./request";
import type { CommunityPost } from "@/lib/community";

export interface AdminCommunityPostModerationState {
  id: string;
  isHidden: boolean;
  isDeleted: boolean;
}

export type AdminCommunityPostModerationSource =
  | "reports_management"
  | "post_management";

export type AdminCommunityPostVisibilitySource =
  AdminCommunityPostModerationSource;

export type AdminCommunityPostDeletionSource =
  AdminCommunityPostModerationSource;

const ADMIN_NOTE_MAX_LENGTH = 2000;

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function normalizeAdminNote(note: string): string {
  const normalizedNote = note.trim();

  if (!normalizedNote) {
    throw new Error(
      "An administrator note is required for this moderation action.",
    );
  }

  if (normalizedNote.length > ADMIN_NOTE_MAX_LENGTH) {
    throw new Error(
      `The administrator note must not exceed ${ADMIN_NOTE_MAX_LENGTH} characters.`,
    );
  }

  return normalizedNote;
}

export async function getAdminCommunityPosts(
  expectedUserId: string,
): Promise<CommunityPost[]> {
  const payload = await requestAdmin("/posts", expectedUserId);

  if (!Array.isArray(payload.posts)) {
    throw new Error(
      "Admin service returned invalid community post data.",
    );
  }

  return payload.posts as CommunityPost[];
}

/**
 * Fetches the moderation state for one exact post, regardless of
 * Community feed or admin-list limits.
 *
 * The admin endpoint must return both isHidden and isDeleted.
 */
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
    typeof payload.post.isHidden !== "boolean" ||
    typeof payload.post.isDeleted !== "boolean"
  ) {
    throw new Error(
      "Admin service returned invalid community post moderation data.",
    );
  }

  return {
    id,
    isHidden: payload.post.isHidden,
    isDeleted: payload.post.isDeleted,
  };
}

/**
 * Soft-deletes a Community post through the explicitly selected
 * moderation source.
 *
 * The server must preserve the post and its related data. It must not
 * physically delete the post or its photos.
 */
export async function deleteAdminCommunityPost(
  expectedUserId: string,
  id: string,
  source: AdminCommunityPostDeletionSource,
  adminNote: string,
): Promise<void> {
  const normalizedNote = normalizeAdminNote(adminNote);

  await requestAdmin(
    `/posts/${encodeURIComponent(id)}`,
    expectedUserId,
    {
      method: "DELETE",
      body: {
        source,
        adminNote: normalizedNote,
      },
    },
  );
}

/**
 * Updates post visibility through the explicitly selected moderation
 * source and records the administrator's explanation.
 */
export async function setAdminPostVisibility(
  expectedUserId: string,
  postId: string,
  isHidden: boolean,
  source: AdminCommunityPostVisibilitySource,
  adminNote: string,
): Promise<void> {
  const normalizedNote = normalizeAdminNote(adminNote);

  await requestAdmin(
    `/posts/${encodeURIComponent(postId)}/visibility`,
    expectedUserId,
    {
      method: "PATCH",
      body: {
        isHidden,
        source,
        adminNote: normalizedNote,
      },
    },
  );
}

/**
 * Reinstates a soft-deleted Community post through the explicitly
 * selected moderation source.
 *
 * The server must set is_deleted=false and is_hidden=false, while
 * retaining the post's original ID and related records.
 */
export async function restoreAdminCommunityPost(
  expectedUserId: string,
  postId: string,
  source: AdminCommunityPostModerationSource,
  adminNote: string,
): Promise<void> {
  const normalizedNote = normalizeAdminNote(adminNote);

  await requestAdmin(
    `/posts/${encodeURIComponent(postId)}/reinstate`,
    expectedUserId,
    {
      method: "POST",
      body: {
        source,
        adminNote: normalizedNote,
      },
    },
  );
}