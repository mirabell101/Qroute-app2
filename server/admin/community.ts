import type { SupabaseClient } from "@supabase/supabase-js";

import { AdminNotFoundError } from "./errors.ts";
import {
  getSingleRelatedRecord,
  isPlainRecord,
} from "./helpers.ts";
import type { AdminCommunityPostRecord } from "./types.ts";

const communityPhotoBucket = "community-post-photos";
const ADMIN_NOTE_MAX_LENGTH = 2000;

type AdminCommunityRpc = (
  this: SupabaseClient,
  functionName: string,
  args: Record<string, unknown>,
) => PromiseLike<{
  data: unknown;
  error: unknown;
}>;

function requireString(value: unknown, fieldLabel: string): string {
  if (typeof value !== "string") {
    throw new Error(`Admin community post ${fieldLabel} is invalid.`);
  }

  return value;
}

function requireFiniteNumber(
  value: unknown,
  fieldLabel: string,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Admin community post ${fieldLabel} is invalid.`);
  }

  return value;
}

function requireAdminNote(value: string): string {
  if (typeof value !== "string") {
    throw new Error("An administrator note is required.");
  }

  const normalizedNote = value.trim();

  if (normalizedNote.length === 0) {
    throw new Error("An administrator note is required.");
  }

  if (normalizedNote.length > ADMIN_NOTE_MAX_LENGTH) {
    throw new Error(
      `The administrator note must not exceed ${ADMIN_NOTE_MAX_LENGTH} characters.`,
    );
  }

  return normalizedNote;
}

function parsePhotoPaths(value: unknown): string[] {
  if (value === null || value === undefined) return [];

  if (
    !Array.isArray(value) ||
    !value.every((path) => typeof path === "string")
  ) {
    throw new Error("Admin community post returned invalid photo paths.");
  }

  return value;
}

function parseCommentCount(value: unknown): number {
  if (value === null || value === undefined) return 0;

  const countValue = Array.isArray(value)
    ? value.length === 0
      ? 0
      : value.length === 1 && isPlainRecord(value[0])
        ? value[0].count
        : null
    : isPlainRecord(value)
      ? value.count
      : null;

  if (
    typeof countValue !== "number" ||
    !Number.isSafeInteger(countValue) ||
    countValue < 0
  ) {
    throw new Error(
      "Admin community post returned an invalid comment count.",
    );
  }

  return countValue;
}

function parseAdminCommunityPost(
  value: unknown,
): AdminCommunityPostRecord {
  if (!isPlainRecord(value)) {
    throw new Error(
      "Admin community post query returned an invalid record.",
    );
  }

  const transportType = getSingleRelatedRecord(
    value.transport_types,
    "Community post transport type relation",
  );

  const transportTypeName = transportType
    ? requireString(transportType.name, "transport type")
    : null;

  const authorId = requireString(value.author_id, "author id");
  const authorDisplayName = requireString(
    value.author_display_name,
    "author display name",
  );
  const title = requireString(value.title, "title");
  const content = requireString(value.content, "content");
  const startName = requireString(value.start_name, "start name");
  const destinationName = requireString(
    value.destination_name,
    "destination name",
  );

  const transportTypeId = value.transport_type_id;
  const isHidden = value.is_hidden;
  const isDeleted = value.is_deleted;
  const createdAt = requireString(value.created_at, "created_at");

  if (
    transportTypeId !== null &&
    (typeof transportTypeId !== "number" ||
      !Number.isSafeInteger(transportTypeId))
  ) {
    throw new Error(
      "Admin community post returned an invalid transport type id.",
    );
  }

  if (typeof isHidden !== "boolean") {
    throw new Error(
      "Admin community post returned an invalid visibility state.",
    );
  }

  if (typeof isDeleted !== "boolean") {
    throw new Error(
      "Admin community post returned an invalid deletion state.",
    );
  }

  return {
    id: requireString(value.id, "id"),
    author_id: authorId,
    author_display_name: authorDisplayName,
    title,
    content,
    start_name: startName,
    start_latitude: requireFiniteNumber(
      value.start_latitude,
      "start latitude",
    ),
    start_longitude: requireFiniteNumber(
      value.start_longitude,
      "start longitude",
    ),
    destination_name: destinationName,
    destination_latitude: requireFiniteNumber(
      value.destination_latitude,
      "destination latitude",
    ),
    destination_longitude: requireFiniteNumber(
      value.destination_longitude,
      "destination longitude",
    ),
    transport_type_id: transportTypeId,
    transport_type: transportTypeName,
    photo_paths: parsePhotoPaths(value.photo_paths),
    is_hidden: isHidden,
    is_deleted: isDeleted,
    created_at: createdAt,
    comment_count: parseCommentCount(value.community_post_comments),
    upvotes: 0,
    downvotes: 0,
  };
}

/**
 * Calls a trusted Community moderation RPC.
 *
 * The explicit RPC function type keeps this compatible with generated
 * Supabase database types that might not yet include the new functions.
 */
async function callAdminCommunityRpc(
  client: SupabaseClient,
  functionName: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const rpc = client.rpc as unknown as AdminCommunityRpc;

  const { data, error } = await rpc.call(
    client,
    functionName,
    args,
  );

  if (error) {
    if (isPlainRecord(error) && error.code === "P0002") {
      throw new AdminNotFoundError("Community post not found.");
    }

    throw error;
  }

  return data;
}

function parseSuccessfulCommunityModerationRpc(
  value: unknown,
  operationLabel: string,
): Record<string, unknown> {
  if (!isPlainRecord(value) || value.success !== true) {
    throw new Error(
      `Community moderation ${operationLabel} returned an invalid result.`,
    );
  }

  return value;
}

function validatePostModerationResult(
  result: Record<string, unknown>,
  postId: string,
  operationLabel: string,
): void {
  if (result.post_id !== postId) {
    throw new Error(
      `Community moderation ${operationLabel} returned an inconsistent post ID.`,
    );
  }
}

function validateVisibilityResult(
  result: Record<string, unknown>,
  postId: string,
  isHidden: boolean,
  operationLabel: string,
): void {
  validatePostModerationResult(
    result,
    postId,
    operationLabel,
  );

  if (
    result.is_hidden !== isHidden ||
    typeof result.updated !== "boolean"
  ) {
    throw new Error(
      `${operationLabel} returned an inconsistent visibility result.`,
    );
  }
}

function validateSoftDeleteResult(
  result: Record<string, unknown>,
  postId: string,
  operationLabel: string,
): void {
  validatePostModerationResult(
    result,
    postId,
    operationLabel,
  );

  if (
    result.deleted !== true &&
    result.is_deleted !== true
  ) {
    throw new Error(
      `${operationLabel} returned an inconsistent deletion result.`,
    );
  }
}

function validateReinstatementResult(
  result: Record<string, unknown>,
  postId: string,
  operationLabel: string,
): void {
  validatePostModerationResult(
    result,
    postId,
    operationLabel,
  );

  if (
    result.restored !== true &&
    result.is_deleted !== false
  ) {
    throw new Error(
      `${operationLabel} returned an inconsistent reinstatement result.`,
    );
  }
}

/**
 * Removes community post photos from Storage.
 *
 * This helper is retained only for the legacy permanent-delete function
 * at the bottom of this module.
 *
 * Neither Post Management nor Reports Management soft deletion calls it.
 */
async function removeCommunityPostPhotos(
  client: SupabaseClient,
  photoPaths: string[],
): Promise<void> {
  const pathsToRemove = photoPaths.filter((path) => path.length > 0);

  if (pathsToRemove.length === 0) return;

  const { error: storageError } = await client.storage
    .from(communityPhotoBucket)
    .remove(pathsToRemove);

  if (storageError) {
    console.error(
      "[admin] Post photos could not be removed from storage:",
      storageError.message,
    );
  }
}

// -----------------------------------------------------------------------------
// Post Management moderation
// -----------------------------------------------------------------------------

/**
 * Changes post visibility through the Post Management RPC.
 *
 * The database RPC must update the post, insert its audit event, and create
 * the Post Management notification in the same transaction.
 */
export async function setPostManagementPostVisibility(
  client: SupabaseClient,
  postId: string,
  isHidden: boolean,
  adminUserId: string,
  adminNote: string,
): Promise<void> {
  const normalizedNote = requireAdminNote(adminNote);

  const result = await callAdminCommunityRpc(
    client,
    "admin_set_post_management_post_visibility",
    {
      p_post_id: postId,
      p_is_hidden: isHidden,
      p_admin_user_id: adminUserId,
      p_admin_note: normalizedNote,
    },
  );

  const parsedResult = parseSuccessfulCommunityModerationRpc(
    result,
    "Post Management visibility update",
  );

  validateVisibilityResult(
    parsedResult,
    postId,
    isHidden,
    "Post Management visibility update",
  );
}

/**
 * Soft-deletes a post through the Post Management RPC.
 *
 * The RPC must set is_deleted=true, preserve photo_paths and related records,
 * insert its audit entry, and trigger the Post Management notification.
 *
 * Storage photos must not be removed after this operation.
 */
export async function deleteAdminPostFromPostManagement(
  client: SupabaseClient,
  postId: string,
  adminUserId: string,
  adminNote: string,
): Promise<void> {
  const normalizedNote = requireAdminNote(adminNote);

  const result = await callAdminCommunityRpc(
    client,
    "admin_delete_post_from_post_management",
    {
      p_post_id: postId,
      p_admin_user_id: adminUserId,
      p_admin_note: normalizedNote,
    },
  );

  const parsedResult = parseSuccessfulCommunityModerationRpc(
    result,
    "Post Management soft deletion",
  );

  validateSoftDeleteResult(
    parsedResult,
    postId,
    "Post Management soft deletion",
  );
}

/**
 * Reinstates a soft-deleted post through the Post Management RPC.
 *
 * The RPC must set is_deleted=false and is_hidden=false, then write its
 * Post Management audit and notification records transactionally.
 */
export async function restoreAdminPostFromPostManagement(
  client: SupabaseClient,
  postId: string,
  adminUserId: string,
  adminNote: string,
): Promise<void> {
  const normalizedNote = requireAdminNote(adminNote);

  const result = await callAdminCommunityRpc(
    client,
    "admin_restore_post_from_post_management",
    {
      p_post_id: postId,
      p_admin_user_id: adminUserId,
      p_admin_note: normalizedNote,
    },
  );

  const parsedResult = parseSuccessfulCommunityModerationRpc(
    result,
    "Post Management reinstatement",
  );

  validateReinstatementResult(
    parsedResult,
    postId,
    "Post Management reinstatement",
  );
}

// -----------------------------------------------------------------------------
// Reports Management moderation
// -----------------------------------------------------------------------------

/**
 * Changes post visibility through the Reports Management RPC.
 *
 * This remains separate from the Post Management RPC and its
 * notification trigger.
 */
export async function setReportedPostVisibilityFromReportsManagement(
  client: SupabaseClient,
  postId: string,
  isHidden: boolean,
  adminUserId: string,
  adminNote: string,
): Promise<void> {
  const normalizedNote = requireAdminNote(adminNote);

  const result = await callAdminCommunityRpc(
    client,
    "admin_set_reported_post_visibility",
    {
      p_post_id: postId,
      p_is_hidden: isHidden,
      p_admin_user_id: adminUserId,
      p_admin_note: normalizedNote,
    },
  );

  const parsedResult = parseSuccessfulCommunityModerationRpc(
    result,
    "Reports Management visibility update",
  );

  validateVisibilityResult(
    parsedResult,
    postId,
    isHidden,
    "Reports Management visibility update",
  );
}

/**
 * Soft-deletes a reported post through a Reports Management-specific RPC.
 *
 * This RPC must not invoke the Post Management notification trigger.
 * It must preserve the post, its photos, and its related records.
 */
export async function softDeleteReportedPostFromReportsManagement(
  client: SupabaseClient,
  postId: string,
  adminUserId: string,
  adminNote: string,
): Promise<void> {
  const normalizedNote = requireAdminNote(adminNote);

  const result = await callAdminCommunityRpc(
    client,
    "admin_soft_delete_reported_post",
    {
      p_post_id: postId,
      p_admin_user_id: adminUserId,
      p_admin_note: normalizedNote,
    },
  );

  const parsedResult = parseSuccessfulCommunityModerationRpc(
    result,
    "Reports Management soft deletion",
  );

  validateSoftDeleteResult(
    parsedResult,
    postId,
    "Reports Management soft deletion",
  );
}

/**
 * Reinstates a reported post through a Reports Management-specific RPC.
 *
 * This RPC must set is_deleted=false and is_hidden=false, but must not
 * invoke the Post Management notification trigger.
 */
export async function restoreReportedPostFromReportsManagement(
  client: SupabaseClient,
  postId: string,
  adminUserId: string,
  adminNote: string,
): Promise<void> {
  const normalizedNote = requireAdminNote(adminNote);

  const result = await callAdminCommunityRpc(
    client,
    "admin_restore_reported_post",
    {
      p_post_id: postId,
      p_admin_user_id: adminUserId,
      p_admin_note: normalizedNote,
    },
  );

  const parsedResult = parseSuccessfulCommunityModerationRpc(
    result,
    "Reports Management reinstatement",
  );

  validateReinstatementResult(
    parsedResult,
    postId,
    "Reports Management reinstatement",
  );
}

// -----------------------------------------------------------------------------
// Community post retrieval
// -----------------------------------------------------------------------------

/**
 * Loads Community posts for the administrator interface.
 *
 * Includes visible, hidden, and soft-deleted posts.
 * The service-role client is supplied by the protected admin route.
 */
export async function getAdminCommunityPosts(
  client: SupabaseClient,
): Promise<AdminCommunityPostRecord[]> {
  const { data: posts, error: postsError } = await client
    .from("community_posts")
    .select(
      "id, author_id, author_display_name, title, content, start_name, start_latitude, start_longitude, destination_name, destination_latitude, destination_longitude, transport_type_id, photo_paths, is_hidden, is_deleted, created_at, transport_types(name), community_post_comments(count)",
    )
    .order("created_at", { ascending: false })
    .limit(500);

  if (postsError) throw postsError;

  const rawPosts: unknown = posts ?? [];

  if (!Array.isArray(rawPosts)) {
    throw new Error(
      "Admin community post query returned incomplete results.",
    );
  }

  const basePosts = rawPosts.map((post: unknown) =>
    parseAdminCommunityPost(post),
  );

  if (basePosts.length === 0) return [];

  const postIds = basePosts.map((post) => post.id);

  const { data: votes, error: votesError } = await client
    .from("community_post_votes")
    .select("post_id, vote_type")
    .in("post_id", postIds);

  if (votesError) throw votesError;

  const totals = new Map<
    string,
    { upvotes: number; downvotes: number }
  >();

  for (const postId of postIds) {
    totals.set(postId, {
      upvotes: 0,
      downvotes: 0,
    });
  }

  const rawVotes: unknown = votes ?? [];

  if (!Array.isArray(rawVotes)) {
    throw new Error(
      "Admin community vote query returned incomplete results.",
    );
  }

  for (const rawVote of rawVotes) {
    if (!isPlainRecord(rawVote)) {
      throw new Error(
        "Admin community vote query returned an invalid record.",
      );
    }

    const postId = rawVote.post_id;
    const voteType = rawVote.vote_type;

    if (
      typeof postId !== "string" ||
      (voteType !== "upvote" && voteType !== "downvote")
    ) {
      throw new Error(
        "Admin community vote query returned an invalid record.",
      );
    }

    const total = totals.get(postId);
    if (!total) continue;

    if (voteType === "upvote") {
      total.upvotes += 1;
    }

    if (voteType === "downvote") {
      total.downvotes += 1;
    }
  }

  return basePosts.map((post) => ({
    ...post,
    upvotes: totals.get(post.id)?.upvotes ?? 0,
    downvotes: totals.get(post.id)?.downvotes ?? 0,
  }));
}

// -----------------------------------------------------------------------------
// Legacy direct helpers
// -----------------------------------------------------------------------------

/**
 * Legacy direct visibility operation.
 *
 * Retained for compatibility with any remaining legacy callers.
 * Do not use this for the new Post Management or Reports Management
 * moderation routes. Those routes must use their note-required RPCs.
 */
export async function setCommunityPostVisibility(
  client: SupabaseClient,
  postId: string,
  isHidden: boolean,
): Promise<void> {
  const { data: post, error } = await client
    .from("community_posts")
    .update({ is_hidden: isHidden })
    .eq("id", postId)
    .select("id")
    .maybeSingle();

  if (error) throw error;

  if (!post) {
    throw new AdminNotFoundError("Community post not found.");
  }
}

/**
 * Legacy permanent-delete helper.
 *
 * Retained for compatibility with any remaining non-moderation callers.
 * Do not call this from Reports Management or Post Management.
 */
export async function deleteAdminPost(
  client: SupabaseClient,
  postId: string,
): Promise<void> {
  const { data: post, error: fetchError } = await client
    .from("community_posts")
    .select("photo_paths")
    .eq("id", postId)
    .maybeSingle();

  if (fetchError) throw fetchError;

  if (!post) {
    throw new AdminNotFoundError("Community post not found.");
  }

  const { error: deleteError } = await client
    .from("community_posts")
    .delete()
    .eq("id", postId);

  if (deleteError) throw deleteError;

  const rawPhotoPaths: unknown = post.photo_paths;

  const photoPaths = Array.isArray(rawPhotoPaths)
    ? rawPhotoPaths.filter(
        (path: unknown): path is string =>
          typeof path === "string" && path.length > 0,
      )
    : [];

  await removeCommunityPostPhotos(client, photoPaths);
}