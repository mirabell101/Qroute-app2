import { describe, expect, it, vi } from "vitest";

import { getAdminAuditLogsPage } from "./adminAudit.ts";

describe("getAdminAuditLogsPage", () => {
  it("returns paginated audit logs and categories", async () => {
    const categoryOrder = vi.fn().mockResolvedValue({
      data: [
        {
          id: "cat-1",
          category_key: "moderation",
          category_name: "Moderation",
        },
      ],
      error: null,
    });

    const range = vi.fn().mockResolvedValue({
      data: [
        {
          id: "log-1",
          admin_user_id: "admin-1",
          admin_display_name: "Admin One",
          admin_username: "admin1",
          category_id: "cat-1",
          action_key: "user_muted",
          action_title: "User muted",
          description: "Muted user for 1 hour.",
          target_type: "user",
          target_id: "user-2",
          target_label: "Rider Two",
          metadata: { reason: "Spam" },
          occurred_at: "2026-12-05T00:00:00.000Z",
          admin_action_categories: {
            category_key: "moderation",
            category_name: "Moderation",
          },
        },
      ],
      error: null,
      count: 30,
    });

    const auditQuery = {
      order: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      or: vi.fn().mockReturnThis(),
      range,
    };

    const from = vi.fn((table: string) => {
      if (table === "admin_action_categories") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({ order: categoryOrder })),
          })),
        };
      }

      if (table === "admin_audit_logs") {
        return {
          select: vi.fn(() => auditQuery),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await getAdminAuditLogsPage(
      { from } as never,
      {
        page: 2,
        pageSize: 10,
        category: "moderation",
        search: "muted, (spam)",
      },
    );

    expect(result.totalCount).toBe(30);
    expect(result.totalPages).toBe(3);
    expect(result.page).toBe(2);
    expect(result.pageSize).toBe(10);
    expect(result.categories).toEqual([
      { key: "moderation", name: "Moderation" },
    ]);
    expect(result.logs).toHaveLength(1);
    expect(result.logs[0]).toMatchObject({
      id: "log-1",
      actionKey: "user_muted",
      category: "Moderation",
      categoryKey: "moderation",
      adminDisplayName: "Admin One",
      targetLabel: "Rider Two",
    });
    expect(range).toHaveBeenCalledWith(10, 19);
    expect(auditQuery.eq).toHaveBeenCalledWith("category_id", "cat-1");
    expect(auditQuery.or).toHaveBeenCalledTimes(1);
  });
});
