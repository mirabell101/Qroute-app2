import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  exportAdminReports,
  exportAdminRoutes,
  exportAdminUsers,
  generateCsvBuffer,
  generatePdfBuffer,
  generateXlsxBuffer,
} from "./adminExports.ts";

function createQueryChain(result: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  chain.select = vi.fn(self);
  chain.order = vi.fn(self);
  chain.range = vi.fn(self);
  chain.in = vi.fn(self);
  chain.eq = vi.fn(self);
  chain.then = (
    resolve: (value: { data: unknown; error: unknown }) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject);
  return chain;
}

function createMockUsersSupabaseClient() {
  const page1Users = Array.from({ length: 100 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    displayName: `User ${index + 1}`,
    email: `user${index + 1}@example.com`,
    searchUsername: `secret_username_${index + 1}`,
    createdAt: "2026-10-01T08:30:00.000Z",
    role: index === 0 ? "admin" : "registered_user",
    isDeleted: index === 99,
    isBanned: index === 1,
    isMuted: index === 2,
    isPermanentBan: index === 1,
    banExpiresAt: null,
    muteExpiresAt: index === 2 ? "2026-12-20T00:00:00.000Z" : null,
    banReason: index === 1 ? "Repeated spam" : null,
    muteReason: index === 2 ? "Off-topic" : null,
    authBanSynced: true,
    profilePhotoPath: null,
    userMetadata: {},
  }));

  const page2Users = [
    {
      id: "00000000-0000-4000-8000-000000000101",
      displayName: "Page Two User, Jr.",
      email: "pagetwo@example.com",
      searchUsername: "secret_username_101",
      createdAt: "2026-11-15T12:00:00.000Z",
      role: "registered_user",
      isDeleted: false,
      isBanned: false,
      isMuted: false,
      isPermanentBan: false,
      banExpiresAt: null,
      muteExpiresAt: null,
      banReason: null,
      muteReason: null,
      authBanSynced: true,
      profilePhotoPath: null,
      userMetadata: {},
    },
  ];

  const rpc = vi.fn(
    async (_fn: string, params: { p_page: number; p_status: string }) => {
      expect(params.p_status).toBe("all");
      if (params.p_page === 1) {
        return {
          data: {
            totalCount: 101,
            page: 1,
            pageSize: 100,
            totalPages: 2,
            users: page1Users,
          },
          error: null,
        };
      }
      return {
        data: {
          totalCount: 101,
          page: 2,
          pageSize: 100,
          totalPages: 2,
          users: page2Users,
        },
        error: null,
      };
    },
  );

  return { rpc } as unknown as SupabaseClient;
}

function createMockReportsSupabaseClient() {
  const communityReports = [
    {
      id: 1,
      target_type: "post",
      post_id: "11111111-1111-4111-8111-111111111111",
      comment_id: null,
      reported_user_id: "22222222-2222-4222-8222-222222222222",
      reported_user_name: "Juan Dela Cruz",
      reported_content: "Incorrect terminal location, \"please fix\"",
      reporter_id: "33333333-3333-4333-8333-333333333333",
      reason: "False or misleading information",
      status: "Pending",
      description: "Listed wrong avenue",
      created_at: "2026-12-01T09:15:00.000Z",
      updated_at: "2026-12-01T09:15:00.000Z",
    },
    {
      id: 2,
      target_type: "comment",
      post_id: "11111111-1111-4111-8111-111111111111",
      comment_id: "44444444-4444-4444-8444-444444444444",
      reported_user_id: "55555555-5555-4555-8555-555555555555",
      reported_user_name: "Maria Santos",
      reported_content: "Spam link",
      reporter_id: "66666666-6666-4666-8666-666666666666",
      reason: "Spam or misleading content",
      status: "Reviewed",
      description: null,
      created_at: "2026-12-02T14:20:00.000Z",
      updated_at: "2026-12-03T10:00:00.000Z",
    },
    {
      id: 3,
      target_type: "user",
      post_id: null,
      comment_id: null,
      reported_user_id: "77777777-7777-4777-8777-777777777777",
      reported_user_name: "Pedro Reyes",
      reported_content: "Harassment",
      reporter_id: "88888888-8888-4888-8888-888888888888",
      reason: "Harassment or bullying",
      status: "Dismissed",
      description: "Resolved",
      created_at: "2026-12-03T16:45:00.000Z",
      updated_at: "2026-12-04T08:00:00.000Z",
    },
  ];

  const mapReports = [
    {
      id: 10,
      reporter_id: "33333333-3333-4333-8333-333333333333",
      terminal_id: null,
      stop_id: null,
      route_id: 5,
      context_route_id: null,
      reason: "wrong_stop_order",
      description: "Stop order reversed",
      target_snapshot: { name: "SM North - Quiapo" },
      status: "Pending",
      reviewed_by: null,
      reviewed_at: null,
      admin_note: null,
      created_at: "2026-12-05T11:00:00.000Z",
      updated_at: "2026-12-05T11:00:00.000Z",
    },
  ];

  const from = vi.fn((table: string) => {
    if (table === "community_reports") {
      return createQueryChain({ data: communityReports, error: null });
    }
    if (table === "map_reports") {
      return createQueryChain({ data: mapReports, error: null });
    }
    if (table === "profiles") {
      return createQueryChain({
        data: [{ id: "33333333-3333-4333-8333-333333333333", display_name: "Reporter One" }],
        error: null,
      });
    }
    return createQueryChain({ data: [], error: null });
  });

  return { from } as unknown as SupabaseClient;
}

function createMockRoutesSupabaseClient() {
  const routes = [
    {
      id: 1,
      name: "Cubao - Divisoria (Approved)",
      transport_type_id: 1,
      is_active: true,
      is_approved: true,
      is_banned: false,
      is_deleted: false,
      moderation_status: "approved",
      moderation_note: null,
      created_at: "2026-10-10T07:00:00.000Z",
      transport_types: { name: "Jeepney", color: "#2563EB" },
      transport_variants: { id: 1, code: "traditional_jeepney", name: "Traditional Jeepney", fare_model: "distance" },
      route_stops: [
        { id: 101, route_id: 1, stop_order: 2, terminal_id: null, stop_id: 20, terminals: null, stops: { id: 20, name: "Stop Magsaysay", description: null, stop_type: "road_stop", latitude: 14.6, longitude: 121.0, is_approved: true, moderation_status: "approved" } },
        { id: 100, route_id: 1, stop_order: 1, terminal_id: 10, stop_id: null, terminals: { id: 10, name: "Cubao Terminal", latitude: 14.62, longitude: 121.05, is_approved: true, moderation_status: "approved" }, stops: null },
      ],
    },
    {
      id: 2,
      name: "Fairview - Quiapo (Pending Unapproved)",
      transport_type_id: 2,
      is_active: true,
      is_approved: false,
      is_banned: false,
      is_deleted: false,
      moderation_status: "pending",
      moderation_note: "Needs stop verification",
      created_at: "2026-11-20T09:30:00.000Z",
      transport_types: { name: "Bus", color: "#059669" },
      transport_variants: { id: 2, code: "city_bus", name: "City Bus", fare_model: "distance" },
      route_stops: [
        { id: 102, route_id: 2, stop_order: 1, terminal_id: 11, stop_id: null, terminals: { id: 11, name: "Fairview Terminal", latitude: 14.7, longitude: 121.06, is_approved: false, moderation_status: "pending" }, stops: null },
      ],
    },
    {
      id: 3,
      name: "Archived Legacy Route",
      transport_type_id: 1,
      is_active: false,
      is_approved: false,
      is_banned: false,
      is_deleted: true,
      moderation_status: "rejected",
      moderation_note: "Duplicate submission",
      created_at: "2026-09-01T05:00:00.000Z",
      transport_types: { name: "Jeepney", color: "#2563EB" },
      transport_variants: null,
      route_stops: [],
    },
  ];

  const from = vi.fn((table: string) => {
    if (table === "routes") {
      return createQueryChain({ data: routes, error: null });
    }
    return createQueryChain({ data: [], error: null });
  });

  return { from } as unknown as SupabaseClient;
}

describe("adminExports", () => {
  it("generates Excel-compatible UTF-8 BOM CSV and neutralizes formula injection", () => {
    const buffer = generateCsvBuffer(
      ["Name", "Note", "Offset"],
      [["Alice, Bob", "=SUM(A1:A2)", -14.5]],
    );
    expect(buffer.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    const text = buffer.subarray(3).toString("utf8");
    expect(text).toContain('"Alice, Bob"');
    expect(text).toContain("'=SUM(A1:A2)");
    expect(text).toContain("-14.5");
    expect(text.endsWith("\r\n")).toBe(true);
  });

  it("generates styled XLSX with frozen header row, autoFilter, borders, widths, and date format", async () => {
    const exportedAt = new Date("2026-12-12T04:45:00.000Z");
    const buffer = await generateXlsxBuffer({
      moduleTitle: "Test Module Export",
      sheetName: "Records",
      exportedAt,
      columns: [
        { header: "ID", width: 10, align: "center" },
        { header: "Name", align: "left" },
        { header: "Created At", align: "center", isDate: true },
      ],
      rows: [[1, "Quezon Ave", new Date("2026-12-01T10:00:00.000Z")]],
    });

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const dataSheet = workbook.getWorksheet("Records");
    const summarySheet = workbook.getWorksheet("Summary");

    expect(dataSheet).toBeDefined();
    expect(summarySheet).toBeDefined();
    expect(dataSheet!.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(dataSheet!.autoFilter).toBeTruthy();

    const headerCell = dataSheet!.getRow(1).getCell(1);
    expect(headerCell.font?.bold).toBe(true);
    expect(headerCell.border?.top?.style).toBe("thin");
    const dateCell = dataSheet!.getRow(2).getCell(3);
    expect(dateCell.value).toBeInstanceOf(Date);
    expect(dateCell.numFmt).toBe("yyyy-mm-dd hh:mm:ss");
  });

  it("generates multi-page branded PDF with headers, footers, timestamp, and page numbers", () => {
    const rows = Array.from({ length: 65 }, (_, index) => [
      index + 1,
      `Route Entry ${index + 1}`,
      "Approved",
    ]);
    const buffer = generatePdfBuffer({
      moduleTitle: "Route Management Export",
      exportedAt: new Date("2026-12-12T04:45:00.000Z"),
      columns: [
        { header: "ID", align: "center" },
        { header: "Name", align: "left" },
        { header: "Status", align: "center" },
      ],
      rows,
    });

    const pdfText = buffer.toString("latin1");
    expect(pdfText.startsWith("%PDF-")).toBe(true);
    expect(pdfText).toContain("QRoute");
    expect(pdfText).toContain("Route Management Export");
    expect(pdfText).toContain("Page 1 of");
    expect(pdfText).toContain("Page 2 of");
  });

  it.each(["csv", "xlsx", "pdf"] as const)(
    "exports ALL User Management pages in %s format without exposing searchUsername",
    async (format) => {
      const client = createMockUsersSupabaseClient();
      const result = await exportAdminUsers(client, "admin-1", format);

      expect(result.recordCount).toBe(101);
      expect(result.filename).toMatch(new RegExp(`^qroute-users-.*\\.${format}$`));

      if (format === "csv") {
        const csvText = result.buffer.subarray(3).toString("utf8");
        expect(csvText).toContain("User 1");
        expect(csvText).toContain("Page Two User, Jr.");
        expect(csvText).not.toContain("secret_username_1");
      } else if (format === "xlsx") {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(result.buffer as unknown as ArrayBuffer);
        const ws = wb.getWorksheet("Users");
        expect(ws!.rowCount).toBe(102);
      } else {
        expect(result.buffer.toString("latin1").startsWith("%PDF-")).toBe(true);
      }
    },
  );

  it.each(["csv", "xlsx", "pdf"] as const)(
    "exports ALL Reports records (community & map) in %s format",
    async (format) => {
      const client = createMockReportsSupabaseClient();
      const community = await exportAdminReports(client, format, "community");
      expect(community.recordCount).toBe(3);
      expect(community.filename).toMatch(new RegExp(`^qroute-community-reports-.*\\.${format}$`));

      const map = await exportAdminReports(client, format, "map");
      expect(map.recordCount).toBe(1);
      expect(map.filename).toMatch(new RegExp(`^qroute-map-reports-.*\\.${format}$`));

      if (format === "csv") {
        const csvText = community.buffer.subarray(3).toString("utf8");
        expect(csvText).toContain("Pending");
        expect(csvText).toContain("Reviewed");
        expect(csvText).toContain("Dismissed");
      } else if (format === "xlsx") {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(community.buffer as unknown as ArrayBuffer);
        expect(wb.getWorksheet("Community Reports")!.rowCount).toBe(4);
      } else {
        expect(community.buffer.toString("latin1").startsWith("%PDF-")).toBe(true);
      }
    },
  );

  it.each(["csv", "xlsx", "pdf"] as const)(
    "exports ALL Route Management records (approved and unapproved) in %s format",
    async (format) => {
      const client = createMockRoutesSupabaseClient();
      const result = await exportAdminRoutes(client, format);

      expect(result.recordCount).toBe(3);
      expect(result.filename).toMatch(new RegExp(`^qroute-routes-.*\\.${format}$`));

      if (format === "csv") {
        const csvText = result.buffer.subarray(3).toString("utf8");
        expect(csvText).toContain("Cubao - Divisoria (Approved)");
        expect(csvText).toContain("Fairview - Quiapo (Pending Unapproved)");
        expect(csvText).toContain("Archived Legacy Route");
        expect(csvText).toContain("Cubao Terminal -> Stop Magsaysay");
      } else if (format === "xlsx") {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(result.buffer as unknown as ArrayBuffer);
        expect(wb.getWorksheet("Routes")!.rowCount).toBe(4);
      } else {
        expect(result.buffer.toString("latin1").startsWith("%PDF-")).toBe(true);
      }
    },
  );
});
