import { requestAdmin } from "./request";
import type { CommunityPost } from "@/lib/community";

export interface AdminCommunityPostModerationState {
  id: string;
  isHidden: boolean;
  isDeleted: boolean;
}

export interface AdminCommunityCommentModerationState {
  id: string;
  postId: string;
  authorId: string;
  isDeleted: boolean;
}

export interface AdminCommunityCommentDeletionResult {
  changed: boolean;
  commentId: string;
  postId: string;
  isDeleted: true;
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
 * The admin endpoint returns both isHidden and isDeleted.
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
 * Fetches the moderation state for one exact reported Community comment.
 *
 * Deleted comments remain available through this administrator-only
 * endpoint so Reports Management can inspect their existing state.
 */
export async function getAdminCommunityCommentModerationState(
  expectedUserId: string,
  id: string,
): Promise<AdminCommunityCommentModerationState> {
  const payload = await requestAdmin(
    `/comments/${encodeURIComponent(id)}/moderation-state`,
    expectedUserId,
  );

  if (
    !isRecord(payload.comment) ||
    payload.comment.id !== id ||
    typeof payload.comment.postId !== "string" ||
    typeof payload.comment.authorId !== "string" ||
    typeof payload.comment.isDeleted !== "boolean"
  ) {
    throw new Error(
      "Admin service returned invalid community comment moderation data.",
    );
  }

  return {
    id,
    postId: payload.comment.postId,
    authorId: payload.comment.authorId,
    isDeleted: payload.comment.isDeleted,
  };
}

/**
 * Soft-deletes a reported Community comment through Reports Management.
 *
 * This operation is separate from post deletion. It cannot hide,
 * restore, or physically delete a comment.
 *
 * The database RPC records the administrator note and audit event
 * transactionally with the soft deletion.
 */
export async function softDeleteAdminReportedCommunityComment(
  expectedUserId: string,
  id: string,
  adminNote: string,
): Promise<AdminCommunityCommentDeletionResult> {
  const normalizedNote = normalizeAdminNote(adminNote);

  const payload = await requestAdmin(
    `/comments/${encodeURIComponent(id)}`,
    expectedUserId,
    {
      method: "DELETE",
      body: {
        adminNote: normalizedNote,
      },
    },
  );

  if (
    payload.success !== true ||
    typeof payload.changed !== "boolean" ||
    !isRecord(payload.comment) ||
    payload.comment.id !== id ||
    typeof payload.comment.postId !== "string" ||
    payload.comment.isDeleted !== true
  ) {
    throw new Error(
      "Admin service returned an invalid community comment deletion result.",
    );
  }

  return {
    changed: payload.changed,
    commentId: id,
    postId: payload.comment.postId,
    isDeleted: true,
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

export async function restoreReportedPostFromReportsManagement(
  expectedUserId: string,
  postId: string,
  adminNote: string,
): Promise<void> {
  const normalizedNote = adminNote.trim();
  if (!normalizedNote) {
    throw new Error("An administrator note is required to reinstate the reported post.");
  }
  if (normalizedNote.length > 2000) {
    throw new Error("The administrator note cannot exceed 2000 characters.");
  }

  await requestAdmin(`/posts/${encodeURIComponent(postId)}/reinstate`, expectedUserId, {
    method: "POST",
    body: {
      source: "reports_management",
      adminNote: normalizedNote,
    },
  });
}