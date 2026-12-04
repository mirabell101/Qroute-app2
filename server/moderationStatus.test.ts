import { describe, expect, it, vi } from "vitest";

import {
  formatBanMessage,
  formatMuteMessage,
  getEffectiveUserModerationStatus,
} from "./moderationStatus.ts";

function createModerationClient(row: Record<string, unknown> | null) {
  const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));

  return { from } as never;
}

describe("getEffectiveUserModerationStatus", () => {
  it("treats missing moderation rows as unrestricted", async () => {
    const status = await getEffectiveUserModerationStatus(
      createModerationClient(null),
      "user-1",
    );

    expect(status.isBanned).toBe(false);
    expect(status.isMuted).toBe(false);
    expect(status.isPermanentBan).toBe(false);
  });

  it("treats active temporary bans and mutes as restricted", async () => {
    const now = Date.parse("2026-12-05T00:00:00.000Z");
    const status = await getEffectiveUserModerationStatus(
      createModerationClient({
        is_banned: true,
        is_permanent_ban: false,
        ban_expires_at: "2026-12-06T00:00:00.000Z",
        ban_reason: "Spamming routes",
        is_muted: true,
        mute_expires_at: "2026-12-05T06:00:00.000Z",
        mute_reason: "Off-topic comments",
      }),
      "user-1",
      now,
    );

    expect(status.isBanned).toBe(true);
    expect(status.isPermanentBan).toBe(false);
    expect(status.isMuted).toBe(true);
    expect(formatBanMessage(status)).toContain("Spamming routes");
    expect(formatMuteMessage(status)).toContain("Off-topic comments");
  });

  it("automatically treats expired temporary bans and mutes as inactive", async () => {
    const now = Date.parse("2026-12-07T00:00:00.000Z");
    const status = await getEffectiveUserModerationStatus(
      createModerationClient({
        is_banned: true,
        is_permanent_ban: false,
        ban_expires_at: "2026-12-06T00:00:00.000Z",
        ban_reason: "Expired ban",
        is_muted: true,
        mute_expires_at: "2026-12-06T12:00:00.000Z",
        mute_reason: "Expired mute",
      }),
      "user-1",
      now,
    );

    expect(status.isBanned).toBe(false);
    expect(status.isMuted).toBe(false);
    expect(status.banReason).toBeNull();
    expect(status.muteReason).toBeNull();
  });

  it("keeps permanent bans active regardless of expiration timestamp", async () => {
    const now = Date.parse("2030-01-01T00:00:00.000Z");
    const status = await getEffectiveUserModerationStatus(
      createModerationClient({
        is_banned: true,
        is_permanent_ban: true,
        ban_expires_at: null,
        ban_reason: "Severe abuse",
        is_muted: false,
        mute_expires_at: null,
        mute_reason: null,
      }),
      "user-1",
      now,
    );

    expect(status.isBanned).toBe(true);
    expect(status.isPermanentBan).toBe(true);
    expect(formatBanMessage(status)).toContain("permanently banned");
    expect(formatBanMessage(status)).toContain("Severe abuse");
  });
});
