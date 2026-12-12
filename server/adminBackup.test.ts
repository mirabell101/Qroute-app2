import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  computeBackupChecksum,
  createAdminBackup,
  listBackupHistory,
  restoreAdminBackup,
  validateBackupInput,
  type QRouteBackupEnvelope,
} from "./adminBackup.ts";

function createBackupMockClient(options?: {
  tableData?: Record<string, Record<string, unknown>[]>;
  authUserIds?: string[];
  identityAlwaysTables?: string[];
  auditLogs?: Record<string, unknown>[];
}) {
  const tableData = options?.tableData ?? {};
  const authUserIds = options?.authUserIds ?? [
    "11111111-1111-4111-8111-111111111111",
    "22222222-2222-4222-8222-222222222222",
  ];
  const identityAlwaysTables = new Set(
    options?.identityAlwaysTables ?? ["community_reports", "map_reports"],
  );
  const upsertedLog: Array<{ table: string; rows: unknown; opts?: unknown }> = [];
  const insertedLog: Array<{ table: string; rows: unknown }> = [];
  const updatedLog: Array<{ table: string; values: unknown; eqCol?: string; eqVal?: unknown }> = [];

  const from = vi.fn((table: string) => {
    const existingRows = tableData[table] ?? [];
    const chain: Record<string, unknown> = {};
    let mode: "select" | "upsert" | "insert" | "update" = "select";
    let pendingEqCol: string | undefined;
    let pendingEqVal: unknown;
    let pendingValues: unknown;

    const execute = async () => {
      if (table === "admin_audit_logs" && mode === "select") {
        return { data: options?.auditLogs ?? [], error: null };
      }
      if (table === "admin_action_categories" && mode === "select") {
        return { data: { id: "cat-1" }, error: null };
      }
      if (mode === "select") {
        return { data: existingRows, error: null };
      }
      if (mode === "upsert") {
        const rows = Array.isArray(pendingValues) ? pendingValues : [pendingValues];
        if (identityAlwaysTables.has(table) && rows.some((row) => isIdPresent(row))) {
          return {
            data: null,
            error: {
              code: "428C9",
              message: 'cannot insert a non-DEFAULT value into column "id"',
            },
          };
        }
        upsertedLog.push({ table, rows });
        return { data: rows, error: null };
      }
      if (mode === "insert") {
        const rows = Array.isArray(pendingValues) ? pendingValues : [pendingValues];
        insertedLog.push({ table, rows });
        return { data: rows, error: null };
      }
      if (mode === "update") {
        updatedLog.push({
          table,
          values: pendingValues,
          eqCol: pendingEqCol,
          eqVal: pendingEqVal,
        });
        return { data: [pendingValues], error: null };
      }
      return { data: [], error: null };
    };

    chain.select = vi.fn(() => chain);
    chain.order = vi.fn(() => chain);
    chain.range = vi.fn(() => chain);
    chain.in = vi.fn(() => chain);
    chain.limit = vi.fn(() => chain);
    chain.maybeSingle = vi.fn(async () => {
      if (table === "admin_action_categories") {
        return { data: { id: "cat-1" }, error: null };
      }
      if (table === "profiles") {
        return { data: { display_name: "Admin User", username: "admin" }, error: null };
      }
      return { data: existingRows[0] ?? null, error: null };
    });
    chain.eq = vi.fn((col: string, val: unknown) => {
      pendingEqCol = col;
      pendingEqVal = val;
      return chain;
    });
    chain.upsert = vi.fn((values: unknown) => {
      mode = "upsert";
      pendingValues = values;
      return chain;
    });
    chain.insert = vi.fn((values: unknown) => {
      mode = "insert";
      pendingValues = values;
      return chain;
    });
    chain.update = vi.fn((values: unknown) => {
      mode = "update";
      pendingValues = values;
      return chain;
    });
    chain.then = (
      resolve: (value: { data: unknown; error: unknown }) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => execute().then(resolve, reject);

    return chain;
  });

  const listUsers = vi.fn(async ({ page }: { page: number }) => {
    if (page > 1) {
      return { data: { users: [] }, error: null };
    }
    return {
      data: {
        users: authUserIds.map((id) => ({ id })),
      },
      error: null,
    };
  });

  return {
    client: {
      from,
      auth: { admin: { listUsers } },
    } as unknown as SupabaseClient,
    upsertedLog,
    insertedLog,
    updatedLog,
  };
}

function isIdPresent(row: unknown): boolean {
  return Boolean(row && typeof row === "object" && "id" in row && (row as { id: unknown }).id !== undefined);
}

describe("adminBackup", () => {
  it("creates a structured JSON backup with SHA-256 checksum and excludes sensitive credentials", async () => {
    const { client } = createBackupMockClient({
      tableData: {
        profiles: [
          { id: "11111111-1111-4111-8111-111111111111", display_name: "Admin User" },
        ],
        user_roles: [
          { user_id: "11111111-1111-4111-8111-111111111111", role: "admin" },
        ],
        transport_types: [{ id: 1, name: "Jeepney", color: "#2563EB" }],
        routes: [{ id: 10, name: "Route A", transport_type_id: 1 }],
        community_reports: [{ id: 5, reason: "Spam", status: "Pending" }],
      },
    });

    const result = await createAdminBackup(client, {
      id: "11111111-1111-4111-8111-111111111111",
      email: "admin@qroute.app",
      displayName: "Admin User",
    });

    expect(result.filename).toMatch(/^qroute-backup-.*\.json$/);
    expect(result.envelope.format).toBe("qroute-backup");
    expect(result.envelope.version).toBe(1);
    expect(result.envelope.checksumAlgorithm).toBe("sha256");
    expect(result.envelope.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(result.envelope.tables.routes).toHaveLength(1);
    expect(result.envelope.tables.community_reports).toHaveLength(1);
    expect(result.envelope.metadata.totalRecords).toBe(5);

    const serialized = JSON.stringify(result.envelope);
    expect(serialized).not.toContain("SUPABASE_SECRET_KEY");

    const validated = validateBackupInput(serialized);
    expect(validated.metadata.totalRecords).toBe(5);
  });

  it("rejects corrupted JSON, wrong format, and tampered checksums", () => {
    expect(() => validateBackupInput("{bad json")).toThrow(/valid JSON/i);
    expect(() =>
      validateBackupInput(JSON.stringify({ format: "other", version: 1 })),
    ).toThrow(/Unsupported backup format/i);

    const basePayload = {
      format: "qroute-backup" as const,
      version: 1 as const,
      createdAt: "2026-12-12T04:45:00.000Z",
      createdBy: {
        id: "11111111-1111-4111-8111-111111111111",
        email: "admin@qroute.app",
        displayName: "Admin",
      },
      tables: {
        transport_types: [{ id: 1, name: "Jeepney", color: "#102E4D" }],
      },
    };
    const checksum = computeBackupChecksum(basePayload);
    const tampered: QRouteBackupEnvelope = {
      ...basePayload,
      checksumAlgorithm: "sha256",
      checksum,
      tables: {
        transport_types: [{ id: 1, name: "Tampered", color: "#102E4D" }],
      },
      metadata: {
        tableCounts: { transport_types: 1 },
        totalRecords: 1,
        notes: "test",
      },
    };

    expect(() => validateBackupInput(tampered)).toThrow(/checksum/i);
  });

  it("restores tables in parent-to-child order, preserves Auth accounts, protects active admin role, and handles identity tables", async () => {
    const tablesPayload: Record<string, Record<string, unknown>[]> = {
      profiles: [
        { id: "11111111-1111-4111-8111-111111111111", display_name: "Admin User" },
        { id: "99999999-9999-4999-8999-999999999999", display_name: "Deleted Auth User" },
      ],
      user_roles: [
        { user_id: "11111111-1111-4111-8111-111111111111", role: "registered_user" },
        { user_id: "22222222-2222-4222-8222-222222222222", role: "registered_user" },
        { user_id: "99999999-9999-4999-8999-999999999999", role: "registered_user" },
      ],
      transport_types: [{ id: 1, name: "Jeepney", color: "#2563EB" }],
      routes: [{ id: 10, name: "Route 10", transport_type_id: 1, created_by: "99999999-9999-4999-8999-999999999999" }],
      route_stops: [{ id: 100, route_id: 10, stop_order: 1, stop_id: null, terminal_id: 5 }],
      community_reports: [
        {
          id: 1,
          reporter_id: "22222222-2222-4222-8222-222222222222",
          reported_user_id: "99999999-9999-4999-8999-999999999999",
          reported_user_name: "User",
          reported_content: "Existing report updated",
          reason: "Spam or misleading content",
          status: "Reviewed",
          target_type: "post",
        },
        {
          id: 2,
          reporter_id: "22222222-2222-4222-8222-222222222222",
          reported_user_id: null,
          reported_user_name: "User 2",
          reported_content: "New report inserted",
          reason: "Other",
          status: "Pending",
          target_type: "user",
        },
      ],
    };

    const envelopeBase = {
      format: "qroute-backup" as const,
      version: 1 as const,
      createdAt: "2026-12-12T04:45:00.000Z",
      createdBy: {
        id: "11111111-1111-4111-8111-111111111111",
        email: "admin@qroute.app",
        displayName: "Admin",
      },
      tables: tablesPayload,
    };

    const envelope: QRouteBackupEnvelope = {
      ...envelopeBase,
      checksumAlgorithm: "sha256",
      checksum: computeBackupChecksum(envelopeBase),
      metadata: {
        tableCounts: {
          profiles: 2,
          user_roles: 3,
          transport_types: 1,
          routes: 1,
          route_stops: 1,
          community_reports: 2,
        },
        totalRecords: 10,
        notes: "test",
      },
    };

    const { client, upsertedLog, insertedLog, updatedLog } = createBackupMockClient({
      authUserIds: [
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      ],
      tableData: {
        // Report #1 already exists in DB, #2 does not.
        community_reports: [{ id: 1 }],
      },
    });

    const summary = await restoreAdminBackup(
      client,
      "11111111-1111-4111-8111-111111111111",
      envelope,
    );

    expect(summary.skippedOrphanedRows).toBe(2); // 1 missing profile + 1 missing user_role
    expect(summary.restoredTables).toContain("routes");

    // Verify parent-to-child order: transport_types -> routes -> route_stops
    const upsertOrder = upsertedLog.map((entry) => entry.table);
    expect(upsertOrder.indexOf("transport_types")).toBeLessThan(upsertOrder.indexOf("routes"));
    expect(upsertOrder.indexOf("routes")).toBeLessThan(upsertOrder.indexOf("route_stops"));

    // Active admin role must never be downgraded even if the backup had registered_user.
    const roleEntry = upsertedLog.find((entry) => entry.table === "user_roles");
    const restoredRoles = roleEntry?.rows as Array<{ user_id: string; role: string }>;
    expect(restoredRoles.find((r) => r.user_id === "11111111-1111-4111-8111-111111111111")?.role).toBe("admin");

    // Nullable created_by referencing deleted Auth user should be nulled out cleanly.
    const routeEntry = upsertedLog.find((entry) => entry.table === "routes");
    const restoredRoutes = routeEntry?.rows as Array<{ created_by: string | null }>;
    expect(restoredRoutes[0].created_by).toBeNull();

    // GENERATED ALWAYS AS IDENTITY table updated existing ID 1 and inserted ID 2 without id column.
    expect(updatedLog.some((u) => u.table === "community_reports" && u.eqVal === 1)).toBe(true);
    const insertedReport = insertedLog.find((i) => i.table === "community_reports");
    expect(insertedReport).toBeDefined();
    expect((insertedReport!.rows as Array<Record<string, unknown>>)[0]).not.toHaveProperty("id");
  });

  it("lists real backup history from admin_audit_logs without mock data", async () => {
    const { client } = createBackupMockClient({
      auditLogs: [
        {
          id: "audit-1",
          action_key: "system_backup_created",
          action_title: "System backup created",
          description: "Created backup",
          admin_display_name: "Admin User",
          occurred_at: "2026-12-12T04:00:00.000Z",
          metadata: {
            backupId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            createdAt: "2026-12-12T04:00:00.000Z",
            sizeBytes: 4096,
            totalRecords: 42,
            checksum: "abc123",
          },
        },
      ],
    });

    const history = await listBackupHistory(client);
    expect(history).toHaveLength(1);
    expect(history[0].backupId).toBe("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    expect(history[0].totalRecords).toBe(42);
  });
});
