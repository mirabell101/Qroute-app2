import type { SupabaseClient } from "@supabase/supabase-js";

import { AdminNotFoundError } from "./errors.ts";
import {
  getSingleRelatedRecord,
  isPlainRecord,
} from "./helpers.ts";
import type { AdminCommunityPostRecord } from "./types.ts";

const communityPhotoBucket = "community-post-photos";

function requireString(value: unknown, fieldLabel: string): string {
  if (typeof value !== "string") {
    throw new Error(`Admin community post ${fieldLabel} is invalid.`);
  }

  return value;
}

function requireFiniteNumber(value: unknown, fieldLabel: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Admin community post ${fieldLabel} is invalid.`);
  }

  return value;
}

function parsePhotoPaths(value: unknown): string[] {
  if (value === null || value === undefined) return [];

  if (!Array.isArray(value) || !value.every((path) => typeof path === "string")) {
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
    throw new Error("Admin community post returned an invalid comment count.");
  }

  return countValue;
}

function parseAdminCommunityPost(value: unknown): AdminCommunityPostRecord {
  if (!isPlainRecord(value)) {
    throw new Error("Admin community post query returned an invalid record.");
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
  const createdAt = requireString(value.created_at, "created_at");

  if (
    transportTypeId !== null &&
    (typeof transportTypeId !== "number" || !Number.isSafeInteger(transportTypeId))
  ) {
    throw new Error("Admin community post returned an invalid transport type id.");
  }

  if (typeof isHidden !== "boolean") {
    throw new Error("Admin community post returned an invalid visibility state.");
  }

  return {
    id: requireString(value.id, "id"),
    author_id: authorId,
    author_display_name: authorDisplayName,
    title,
    content,
    start_name: startName,
    start_latitude: requireFiniteNumber(value.start_latitude, "start latitude"),
    start_longitude: requireFiniteNumber(value.start_longitude, "start longitude"),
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
    created_at: createdAt,
    comment_count: parseCommentCount(value.community_post_comments),
    upvotes: 0,
    downvotes: 0,
  };
}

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

export async function getAdminCommunityPosts(
  client: SupabaseClient,
): Promise<AdminCommunityPostRecord[]> {
  const { data: posts, error: postsError } = await client
    .from("community_posts")
    .select(
      "id, author_id, author_display_name, title, content, start_name, start_latitude, start_longitude, destination_name, destination_latitude, destination_longitude, transport_type_id, photo_paths, is_hidden, created_at, transport_types(name), community_post_comments(count)",
    )
    .order("created_at", { ascending: false })
    .limit(500);

  if (postsError) throw postsError;

  const rawPosts: unknown = posts ?? [];

  if (!Array.isArray(rawPosts)) {
    throw new Error("Admin community post query returned incomplete results.");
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

  const totals = new Map<string, { upvotes: number; downvotes: number }>();

  for (const postId of postIds) {
    totals.set(postId, { upvotes: 0, downvotes: 0 });
  }

  const rawVotes: unknown = votes ?? [];

  if (!Array.isArray(rawVotes)) {
    throw new Error("Admin community vote query returned incomplete results.");
  }

  for (const rawVote of rawVotes) {
    if (!isPlainRecord(rawVote)) {
      throw new Error("Admin community vote query returned an invalid record.");
    }

    const postId = rawVote.post_id;
    const voteType = rawVote.vote_type;

    if (
      typeof postId !== "string" ||
      (voteType !== "upvote" && voteType !== "downvote")
    ) {
      throw new Error("Admin community vote query returned an invalid record.");
    }

    const total = totals.get(postId);
    if (!total) continue;

    if (voteType === "upvote") total.upvotes += 1;
    if (voteType === "downvote") total.downvotes += 1;
  }

  return basePosts.map((post) => ({
    ...post,
    upvotes: totals.get(post.id)?.upvotes ?? 0,
    downvotes: totals.get(post.id)?.downvotes ?? 0,
  }));
}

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

  if (photoPaths.length === 0) return;

  const { error: storageError } = await client.storage
    .from(communityPhotoBucket)
    .remove(photoPaths);

  if (storageError) {
    console.error(
      "[admin] Post photos could not be removed from storage:",
      storageError.message,
    );
  }
}
