import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

import { AdminInputError, AdminNotFoundError } from "./admin/errors.ts";
import { isPlainRecord, isValidDateString } from "./admin/helpers.ts";

export const BACKUP_FORMAT = "qroute-backup" as const;
export const BACKUP_VERSION = 1 as const;
const BACKUP_PAGE_SIZE = 1000;
const RESTORE_BATCH_SIZE = 200;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/i;

export type BackupRow = Record<string, unknown>;

interface AuthUserColumnRule {
  column: string;
  required: boolean;
}

interface BackupTableSpec {
  name: string;
  onConflict: string;
  orderBy: string;
  identityAlways?: boolean;
  authUserColumns?: readonly AuthUserColumnRule[];
}

/**
 * Tables are ordered strictly from parent to child so foreign-key
 * constraints are satisfied throughout restoration.
 */
export const BACKUP_TABLE_SPECS: readonly BackupTableSpec[] = [
  {
    name: "profiles",
    onConflict: "id",
    orderBy: "id",
    authUserColumns: [{ column: "id", required: true }],
  },
  {
    name: "user_roles",
    onConflict: "user_id",
    orderBy: "user_id",
    authUserColumns: [{ column: "user_id", required: true }],
  },
  {
    name: "user_moderation",
    onConflict: "user_id",
    orderBy: "user_id",
  },
  {
    name: "transport_types",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "transport_variants",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "fare_areas",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "stops",
    onConflict: "id",
    orderBy: "id",
    authUserColumns: [
      { column: "created_by", required: false },
      { column: "deleted_by", required: false },
    ],
  },
  {
    name: "terminals",
    onConflict: "id",
    orderBy: "id",
    authUserColumns: [
      { column: "created_by", required: false },
      { column: "deleted_by", required: false },
    ],
  },
  {
    name: "routes",
    onConflict: "id",
    orderBy: "id",
    authUserColumns: [
      { column: "created_by", required: false },
      { column: "deleted_by", required: false },
    ],
  },
  {
    name: "route_stops",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "fare_rules",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "fare_rule_distance_bands",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "fare_discount_rules",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "rail_fares",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "route_change_proposals",
    onConflict: "id",
    orderBy: "id",
    authUserColumns: [
      { column: "contributor_id", required: false },
      { column: "moderated_by", required: false },
    ],
  },
  {
    name: "route_change_proposal_points",
    onConflict: "id",
    orderBy: "proposal_id",
  },
  {
    name: "community_posts",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "community_post_comments",
    onConflict: "id",
    orderBy: "id",
  },
  {
    name: "community_post_votes",
    onConflict: "post_id,user_id",
    orderBy: "post_id",
    authUserColumns: [{ column: "user_id", required: true }],
  },
  {
    name: "community_reports",
    onConflict: "id",
    orderBy: "id",
    identityAlways: true,
    authUserColumns: [
      { column: "reporter_id", required: true },
      { column: "reported_user_id", required: false },
    ],
  },
  {
    name: "map_reports",
    onConflict: "id",
    orderBy: "id",
    identityAlways: true,
    authUserColumns: [
      { column: "reporter_id", required: false },
      { column: "reviewed_by", required: false },
    ],
  },
  {
    name: "saved_routes",
    onConflict: "user_id,route_id",
    orderBy: "user_id",
    authUserColumns: [{ column: "user_id", required: true }],
  },
  {
    name: "saved_stops",
    onConflict: "user_id,stop_id",
    orderBy: "user_id",
    authUserColumns: [{ column: "user_id", required: true }],
  },
  {
    name: "saved_terminals",
    onConflict: "user_id,terminal_id",
    orderBy: "user_id",
    authUserColumns: [{ column: "user_id", required: true }],
  },
  {
    name: "recent_searches",
    onConflict: "id",
    orderBy: "id",
    authUserColumns: [{ column: "user_id", required: true }],
  },
];

const ALLOWED_BACKUP_TABLES = new Set(BACKUP_TABLE_SPECS.map((spec) => spec.name));

export interface BackupCreatorInfo {
  id: string;
  email: string | null;
  displayName: string | null;
}

export interface QRouteBackupPayloadCore {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  createdBy: BackupCreatorInfo;
  tables: Record<string, BackupRow[]>;
}

export interface QRouteBackupEnvelope extends QRouteBackupPayloadCore {
  checksumAlgorithm: "sha256";
  checksum: string;
  metadata: {
    tableCounts: Record<string, number>;
    totalRecords: number;
    notes: string;
  };
}

export interface CreatedBackupResult {
  backupId: string;
  filename: string;
  sizeBytes: number;
  envelope: QRouteBackupEnvelope;
}

export interface BackupHistoryItem {
  backupId: string;
  createdAt: string;
  sizeBytes: number;
  totalRecords: number;
  checksum: string;
  createdBy: string;
  canDownload: boolean;
}

export interface RestoreBackupSummary {
  restoredAt: string;
  backupCreatedAt: string;
  restoredTables: string[];
  restoredRowCounts: Record<string, number>;
  totalRestoredRows: number;
  skippedOrphanedRows: number;
  warnings: string[];
}

function getBackupCacheDirectory(): string {
  return path.join(os.tmpdir(), "qroute-backups");
}

function getCachedBackupFilePath(backupId: string): string {
  if (!UUID_PATTERN.test(backupId)) {
    throw new AdminInputError("Invalid backup identifier.");
  }
  return path.join(getBackupCacheDirectory(), `${backupId}.json`);
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = canonicalizeValue(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

export function computeBackupChecksum(core: QRouteBackupPayloadCore): string {
  const canonicalJson = JSON.stringify(canonicalizeValue(core));
  return crypto.createHash("sha256").update(canonicalJson, "utf8").digest("hex");
}

function isMissingTableError(error: { code?: unknown; message?: unknown } | null): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205";
}

function isIdentityAlwaysError(error: { code?: unknown; message?: unknown } | null): boolean {
  if (!error) return false;
  if (error.code === "428C9") return true;
  return (
    typeof error.message === "string" &&
    error.message.toLowerCase().includes("cannot insert a non-default value into column")
  );
}

async function fetchAllRowsForTable(
  client: SupabaseClient,
  spec: BackupTableSpec,
): Promise<BackupRow[]> {
  const rows: BackupRow[] = [];

  for (let offset = 0; ; offset += BACKUP_PAGE_SIZE) {
    const { data, error } = await client
      .from(spec.name)
      .select("*")
      .order(spec.orderBy, { ascending: true })
      .range(offset, offset + BACKUP_PAGE_SIZE - 1);

    if (error) {
      if (isMissingTableError(error)) {
        return [];
      }
      throw error;
    }

    if (!Array.isArray(data)) {
      throw new Error(`Backup query for table "${spec.name}" returned invalid rows.`);
    }

    for (const item of data) {
      if (!isPlainRecord(item)) {
        throw new Error(`Backup query for table "${spec.name}" returned a non-object row.`);
      }
      rows.push(item);
    }

    if (data.length < BACKUP_PAGE_SIZE) {
      break;
    }
  }

  return rows;
}

async function recordBackupAuditEvent(
  adminClient: SupabaseClient,
  input: {
    adminUserId: string;
    actionKey: "system_backup_created" | "system_backup_restored";
    actionTitle: string;
    description: string;
    targetId: string;
    targetLabel: string;
    metadata: Record<string, unknown>;
  },
): Promise<void> {
  try {
    const { data: profile } = await adminClient
      .from("profiles")
      .select("display_name, username")
      .eq("id", input.adminUserId)
      .maybeSingle();

    let categoryId: string | null = null;
    for (const candidateKey of [
      "administrative",
      "system_settings",
      "user_management",
      "route_management",
    ]) {
      const { data: category } = await adminClient
        .from("admin_action_categories")
        .select("id")
        .eq("category_key", candidateKey)
        .eq("is_active", true)
        .maybeSingle();

      if (category && typeof (category as { id?: unknown }).id === "string") {
        categoryId = (category as { id: string }).id;
        break;
      }
    }

    if (!categoryId) {
      const { data: fallbackCategory } = await adminClient
        .from("admin_action_categories")
        .select("id")
        .eq("is_active", true)
        .limit(1)
        .maybeSingle();

      if (fallbackCategory && typeof (fallbackCategory as { id?: unknown }).id === "string") {
        categoryId = (fallbackCategory as { id: string }).id;
      }
    }

    if (!categoryId) return;

    const displayName =
      typeof (profile as { display_name?: unknown } | null)?.display_name === "string" &&
      (profile as { display_name: string }).display_name.trim()
        ? (profile as { display_name: string }).display_name.trim()
        : "Administrator";

    const username =
      typeof (profile as { username?: unknown } | null)?.username === "string"
        ? (profile as { username: string }).username
        : null;

    await adminClient.from("admin_audit_logs").insert({
      admin_user_id: input.adminUserId,
      admin_display_name: displayName,
      admin_username: username,
      category_id: categoryId,
      action_key: input.actionKey,
      action_title: input.actionTitle,
      description: input.description,
      target_type: "system_backup",
      target_id: input.targetId,
      target_label: input.targetLabel,
      metadata: input.metadata,
    });
  } catch (error) {
    console.warn(
      "[adminBackup] Audit logging skipped:",
      error instanceof Error ? error.message : error,
    );
  }
}

export async function createAdminBackup(
  adminClient: SupabaseClient,
  creator: BackupCreatorInfo,
): Promise<CreatedBackupResult> {
  const backupId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const tables: Record<string, BackupRow[]> = {};
  const tableCounts: Record<string, number> = {};
  let totalRecords = 0;

  for (const spec of BACKUP_TABLE_SPECS) {
    const rows = await fetchAllRowsForTable(adminClient, spec);
    tables[spec.name] = rows;
    tableCounts[spec.name] = rows.length;
    totalRecords += rows.length;
  }

  const corePayload: QRouteBackupPayloadCore = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt,
    createdBy: {
      id: creator.id,
      email: creator.email ?? null,
      displayName: creator.displayName ?? null,
    },
    tables,
  };

  const checksum = computeBackupChecksum(corePayload);
  const envelope: QRouteBackupEnvelope = {
    ...corePayload,
    checksumAlgorithm: "sha256",
    checksum,
    metadata: {
      tableCounts,
      totalRecords,
      notes:
        "QRoute structured database backup. Auth credentials and service keys are excluded by design.",
    },
  };

  const jsonContent = JSON.stringify(envelope, null, 2);
  const sizeBytes = Buffer.byteLength(jsonContent, "utf8");
  const safeTimestamp = createdAt.replace(/[:.]/g, "-");
  const filename = `qroute-backup-${safeTimestamp}.json`;

  try {
    await fs.mkdir(getBackupCacheDirectory(), { recursive: true });
    await fs.writeFile(getCachedBackupFilePath(backupId), jsonContent, "utf8");
  } catch (error) {
    console.warn(
      "[adminBackup] Unable to cache backup file locally:",
      error instanceof Error ? error.message : error,
    );
  }

  await recordBackupAuditEvent(adminClient, {
    adminUserId: creator.id,
    actionKey: "system_backup_created",
    actionTitle: "System backup created",
    description: `Created system backup (${totalRecords.toLocaleString()} records).`,
    targetId: backupId,
    targetLabel: filename,
    metadata: {
      backupId,
      filename,
      createdAt,
      sizeBytes,
      totalRecords,
      checksum,
      tableCounts,
    },
  });

  return {
    backupId,
    filename,
    sizeBytes,
    envelope,
  };
}

export async function readCachedBackupFile(backupId: string): Promise<{
  filename: string;
  envelope: QRouteBackupEnvelope;
  buffer: Buffer;
}> {
  const filePath = getCachedBackupFilePath(backupId);
  let raw: string;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch {
    throw new AdminNotFoundError(
      "This backup file is no longer cached on the server. Upload the downloaded .json backup file to restore it.",
    );
  }

  const envelope = validateBackupInput(raw);
  const safeTimestamp = envelope.createdAt.replace(/[:.]/g, "-");
  return {
    filename: `qroute-backup-${safeTimestamp}.json`,
    envelope,
    buffer: Buffer.from(raw, "utf8"),
  };
}

export function validateBackupInput(input: unknown): QRouteBackupEnvelope {
  let parsed: unknown = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input) as unknown;
    } catch {
      throw new AdminInputError(
        "The uploaded backup file is not valid JSON or is corrupted.",
      );
    }
  }

  if (!isPlainRecord(parsed)) {
    throw new AdminInputError("Backup payload must be a JSON object.");
  }

  if (parsed.format !== BACKUP_FORMAT || parsed.version !== BACKUP_VERSION) {
    throw new AdminInputError(
      "Unsupported backup format or version. Please upload a valid QRoute JSON backup (.json).",
    );
  }

  if (typeof parsed.createdAt !== "string" || !isValidDateString(parsed.createdAt)) {
    throw new AdminInputError("Backup file is missing a valid creation timestamp.");
  }

  if (!isPlainRecord(parsed.createdBy) || typeof parsed.createdBy.id !== "string") {
    throw new AdminInputError("Backup file is missing valid creator metadata.");
  }

  if (
    parsed.checksumAlgorithm !== "sha256" ||
    typeof parsed.checksum !== "string" ||
    !SHA256_HEX_PATTERN.test(parsed.checksum)
  ) {
    throw new AdminInputError("Backup file is missing a valid SHA-256 integrity checksum.");
  }

  if (!isPlainRecord(parsed.tables)) {
    throw new AdminInputError("Backup file is missing table records.");
  }

  const normalizedTables: Record<string, BackupRow[]> = {};
  const tableCounts: Record<string, number> = {};
  let totalRecords = 0;

  for (const [tableName, rowsValue] of Object.entries(parsed.tables)) {
    if (!ALLOWED_BACKUP_TABLES.has(tableName)) {
      throw new AdminInputError(
        `Backup file contains an unsupported or unexpected table: "${tableName}".`,
      );
    }

    if (!Array.isArray(rowsValue)) {
      throw new AdminInputError(
        `Backup table "${tableName}" must contain an array of records.`,
      );
    }

    const validatedRows: BackupRow[] = [];
    for (const row of rowsValue) {
      if (!isPlainRecord(row)) {
        throw new AdminInputError(
          `Backup table "${tableName}" contains a malformed record.`,
        );
      }
      validatedRows.push(row);
    }

    normalizedTables[tableName] = validatedRows;
    tableCounts[tableName] = validatedRows.length;
    totalRecords += validatedRows.length;
  }

  const corePayload: QRouteBackupPayloadCore = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: parsed.createdAt,
    createdBy: {
      id: parsed.createdBy.id,
      email:
        typeof parsed.createdBy.email === "string" || parsed.createdBy.email === null
          ? parsed.createdBy.email
          : null,
      displayName:
        typeof parsed.createdBy.displayName === "string" ||
        parsed.createdBy.displayName === null
          ? parsed.createdBy.displayName
          : null,
    },
    tables: normalizedTables,
  };

  const expectedChecksum = computeBackupChecksum(corePayload);
  const actualBuf = Buffer.from(parsed.checksum.toLowerCase(), "hex");
  const expectedBuf = Buffer.from(expectedChecksum.toLowerCase(), "hex");

  if (
    actualBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(actualBuf, expectedBuf)
  ) {
    throw new AdminInputError(
      "Backup integrity check failed: the SHA-256 checksum does not match the file contents.",
    );
  }

  return {
    ...corePayload,
    checksumAlgorithm: "sha256",
    checksum: parsed.checksum.toLowerCase(),
    metadata: {
      tableCounts,
      totalRecords,
      notes:
        isPlainRecord(parsed.metadata) && typeof parsed.metadata.notes === "string"
          ? parsed.metadata.notes
          : "QRoute structured database backup.",
    },
  };
}

async function listExistingAuthUserIds(adminClient: SupabaseClient): Promise<Set<string>> {
  const existingUserIds = new Set<string>();

  for (let page = 1; ; page += 1) {
    const { data, error } = await adminClient.auth.admin.listUsers({
      page,
      perPage: 1000,
    });

    if (error) {
      throw new Error(`Unable to verify existing Auth accounts: ${error.message}`);
    }

    const users = data?.users ?? [];
    for (const user of users) {
      if (typeof user?.id === "string" && user.id) {
        existingUserIds.add(user.id);
      }
    }

    if (users.length < 1000) {
      break;
    }
  }

  return existingUserIds;
}

function sanitizeRowsForAuthAccounts(
  rows: BackupRow[],
  spec: BackupTableSpec,
  existingAuthUserIds: Set<string>,
): { sanitized: BackupRow[]; skippedCount: number } {
  if (!spec.authUserColumns || spec.authUserColumns.length === 0) {
    return { sanitized: rows.map((row) => ({ ...row })), skippedCount: 0 };
  }

  const sanitized: BackupRow[] = [];
  let skippedCount = 0;

  for (const row of rows) {
    const copy: BackupRow = { ...row };
    let skipRow = false;

    for (const rule of spec.authUserColumns) {
      const value = copy[rule.column];
      if (typeof value === "string" && value.length > 0) {
        if (!existingAuthUserIds.has(value)) {
          if (rule.required) {
            skipRow = true;
            break;
          }
          copy[rule.column] = null;
        }
      } else if (rule.required) {
        skipRow = true;
        break;
      }
    }

    if (skipRow) {
      skippedCount += 1;
    } else {
      sanitized.push(copy);
    }
  }

  return { sanitized, skippedCount };
}

async function restoreIdentityAlwaysTable(
  adminClient: SupabaseClient,
  tableName: string,
  rows: BackupRow[],
): Promise<number> {
  const { data: existingRows, error: lookupError } = await adminClient
    .from(tableName)
    .select("id");

  if (lookupError) throw lookupError;

  const existingIds = new Set<unknown>(
    Array.isArray(existingRows)
      ? existingRows.map((row) => (row as { id?: unknown }).id)
      : [],
  );

  let restored = 0;
  for (const row of rows) {
    const rowId = row.id;
    const withoutId: BackupRow = { ...row };
    delete withoutId.id;

    if (rowId !== undefined && rowId !== null && existingIds.has(rowId)) {
      const { error: updateError } = await adminClient
        .from(tableName)
        .update(withoutId)
        .eq("id", rowId);
      if (updateError) throw updateError;
      restored += 1;
    } else {
      const { error: insertError } = await adminClient
        .from(tableName)
        .insert(withoutId);
      if (insertError) throw insertError;
      restored += 1;
    }
  }

  return restored;
}

async function upsertTableBatch(
  adminClient: SupabaseClient,
  spec: BackupTableSpec,
  rows: BackupRow[],
): Promise<number> {
  if (rows.length === 0) return 0;

  let restored = 0;
  for (let index = 0; index < rows.length; index += RESTORE_BATCH_SIZE) {
    const batch = rows.slice(index, index + RESTORE_BATCH_SIZE);
    const { error } = await adminClient
      .from(spec.name)
      .upsert(batch, { onConflict: spec.onConflict });

    if (error) {
      if (spec.identityAlways && isIdentityAlwaysError(error)) {
        return restoreIdentityAlwaysTable(adminClient, spec.name, rows);
      }
      throw error;
    }

    restored += batch.length;
  }

  return restored;
}

export async function restoreAdminBackup(
  adminClient: SupabaseClient,
  actorAdminId: string,
  input: unknown,
): Promise<RestoreBackupSummary> {
  const envelope = validateBackupInput(input);
  const existingAuthUserIds = await listExistingAuthUserIds(adminClient);

  const restoredTables: string[] = [];
  const restoredRowCounts: Record<string, number> = {};
  const warnings: string[] = [];
  let totalRestoredRows = 0;
  let skippedOrphanedRows = 0;

  for (const spec of BACKUP_TABLE_SPECS) {
    const rawRows = envelope.tables[spec.name];
    if (!rawRows || rawRows.length === 0) {
      continue;
    }

    const { sanitized, skippedCount } = sanitizeRowsForAuthAccounts(
      rawRows,
      spec,
      existingAuthUserIds,
    );

    if (skippedCount > 0) {
      skippedOrphanedRows += skippedCount;
      warnings.push(
        `Skipped ${skippedCount} ${spec.name} ${skippedCount === 1 ? "record" : "records"} referencing Auth accounts that no longer exist.`,
      );
    }

    if (spec.name === "user_roles") {
      // Never downgrade or lock out the executing administrator during restore.
      let foundActor = false;
      for (const row of sanitized) {
        if (row.user_id === actorAdminId) {
          row.role = "admin";
          foundActor = true;
        }
      }
      if (!foundActor && existingAuthUserIds.has(actorAdminId)) {
        sanitized.push({
          user_id: actorAdminId,
          role: "admin",
          assigned_at: new Date().toISOString(),
        });
      }
    }

    if (sanitized.length === 0) {
      continue;
    }

    try {
      const count = await upsertTableBatch(adminClient, spec, sanitized);
      restoredTables.push(spec.name);
      restoredRowCounts[spec.name] = count;
      totalRestoredRows += count;
    } catch (error: unknown) {
      const errObj = isPlainRecord(error) ? error : null;
      if (errObj && isMissingTableError(errObj)) {
        warnings.push(`Skipped unavailable table "${spec.name}".`);
        continue;
      }
      const message =
        error instanceof Error
          ? error.message
          : errObj && typeof errObj.message === "string"
            ? errObj.message
            : "Unknown database error";
      throw new Error(`Failed restoring table "${spec.name}": ${message}`);
    }
  }

  const restoredAt = new Date().toISOString();

  await recordBackupAuditEvent(adminClient, {
    adminUserId: actorAdminId,
    actionKey: "system_backup_restored",
    actionTitle: "System backup restored",
    description: `Restored ${totalRestoredRows.toLocaleString()} records across ${restoredTables.length} tables from backup created ${envelope.createdAt}.`,
    targetId: envelope.checksum,
    targetLabel: `Backup (${envelope.createdAt})`,
    metadata: {
      backupCreatedAt: envelope.createdAt,
      checksum: envelope.checksum,
      restoredAt,
      totalRestoredRows,
      skippedOrphanedRows,
      restoredRowCounts,
    },
  });

  return {
    restoredAt,
    backupCreatedAt: envelope.createdAt,
    restoredTables,
    restoredRowCounts,
    totalRestoredRows,
    skippedOrphanedRows,
    warnings,
  };
}

export async function listBackupHistory(
  adminClient: SupabaseClient,
): Promise<BackupHistoryItem[]> {
  const { data, error } = await adminClient
    .from("admin_audit_logs")
    .select("id, action_key, admin_display_name, occurred_at, metadata")
    .eq("action_key", "system_backup_created")
    .order("occurred_at", { ascending: false })
    .limit(15);

  if (error) {
    if (isMissingTableError(error)) {
      return [];
    }
    throw error;
  }

  if (!Array.isArray(data)) {
    return [];
  }

  const items: BackupHistoryItem[] = [];
  for (const row of data) {
    if (!isPlainRecord(row)) continue;
    const meta = isPlainRecord(row.metadata) ? row.metadata : {};
    const backupId = typeof meta.backupId === "string" ? meta.backupId : String(row.id ?? "");
    const createdAt =
      typeof meta.createdAt === "string"
        ? meta.createdAt
        : typeof row.occurred_at === "string"
          ? row.occurred_at
          : "";
    if (!backupId || !createdAt) continue;

    let canDownload = false;
    if (UUID_PATTERN.test(backupId)) {
      try {
        await fs.access(getCachedBackupFilePath(backupId));
        canDownload = true;
      } catch {
        canDownload = false;
      }
    }

    items.push({
      backupId,
      createdAt,
      sizeBytes: typeof meta.sizeBytes === "number" ? meta.sizeBytes : 0,
      totalRecords: typeof meta.totalRecords === "number" ? meta.totalRecords : 0,
      checksum: typeof meta.checksum === "string" ? meta.checksum : "",
      createdBy:
        typeof row.admin_display_name === "string" && row.admin_display_name.trim()
          ? row.admin_display_name.trim()
          : "Administrator",
      canDownload,
    });
  }

  return items;
}
