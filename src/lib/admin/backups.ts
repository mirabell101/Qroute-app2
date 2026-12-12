import { API_BASE_URL } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { AdminApiError } from "./errors";
import { triggerBlobDownload } from "./exports";
import { requestAdmin } from "./request";

export interface AdminBackupMetadata {
  id: string;
  createdAt: string;
  createdBy: string | null;
  filename: string;
  sizeBytes: number;
  checksum: string;
  totalRows: number;
  tables: Record<string, number>;
}

export interface AdminBackupRestoreSummary {
  restoredAt: string;
  backupCreatedAt: string;
  checksum: string;
  tablesRestored: Record<string, number>;
  totalRowsRestored: number;
  skippedAuthUsersCount: number;
}

export async function listAdminBackups(
  expectedUserId: string,
): Promise<AdminBackupMetadata[]> {
  const payload = await requestAdmin("/backups", expectedUserId);
  return Array.isArray(payload.backups)
    ? (payload.backups as AdminBackupMetadata[])
    : [];
}

export async function createAdminBackup(expectedUserId: string): Promise<{
  backup: AdminBackupMetadata;
  filename: string;
}> {
  const payload = await requestAdmin("/backups", expectedUserId, {
    method: "POST",
  });

  const backup = payload.backup as AdminBackupMetadata;
  const filename =
    typeof payload.filename === "string" ? payload.filename : backup.filename;
  const content = typeof payload.content === "string" ? payload.content : "";

  if (content) {
    const blob = new Blob([content], {
      type: "application/json; charset=utf-8",
    });
    triggerBlobDownload(blob, filename);
  }

  return { backup, filename };
}

export async function downloadAdminBackup(
  expectedUserId: string,
  backupId: string,
  fallbackFilename?: string,
): Promise<void> {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    throw new Error(error.message);
  }

  const session = data.session;
  if (!session?.access_token) {
    throw new Error("Please sign in to continue.");
  }

  if (session.user.id !== expectedUserId) {
    throw new Error("The active account changed. Please try again.");
  }

  const response = await fetch(
    `${API_BASE_URL}/api/admin/backups/${encodeURIComponent(backupId)}/download`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    },
  );

  if (!response.ok) {
    let message = `Unable to download backup (HTTP ${response.status}).`;
    try {
      const payload = (await response.json()) as { message?: unknown };
      if (typeof payload?.message === "string") {
        message = payload.message;
      }
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new AdminApiError(message, response.status);
  }

  const blob = await response.blob();
  const header = response.headers.get("Content-Disposition");
  const match = header ? /filename="?([^";]+)"?/i.exec(header) : null;
  const filename =
    match?.[1]?.trim() || fallbackFilename || `${backupId}.qroute-backup.json`;
  triggerBlobDownload(blob, filename);
}

export async function restoreAdminBackup(
  expectedUserId: string,
  input: { backupId?: string; backup?: unknown },
): Promise<AdminBackupRestoreSummary> {
  const payload = await requestAdmin("/backups/restore", expectedUserId, {
    method: "POST",
    body: input,
  });

  return payload.summary as AdminBackupRestoreSummary;
}
