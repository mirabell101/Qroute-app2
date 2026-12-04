import { requestAdmin } from "./request";
import { isAdminUserPageSize } from "./validation";
import type {
  AdminAuditCategoryOption,
  AdminAuditLogDetailRecord,
  AdminAuditLogsPage,
  AdminAuditLogsPageRequest,
  AdminAuditPageSize,
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseAuditCategoryOption(value: unknown): AdminAuditCategoryOption {
  if (
    !isRecord(value) ||
    typeof value.key !== "string" ||
    typeof value.name !== "string"
  ) {
    throw new Error("Audit log categories returned invalid data.");
  }

  return {
    key: value.key,
    name: value.name,
  };
}

function parseAuditLogDetail(value: unknown): AdminAuditLogDetailRecord {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.actionKey !== "string" ||
    typeof value.category !== "string" ||
    typeof value.categoryKey !== "string" ||
    typeof value.title !== "string" ||
    typeof value.detail !== "string" ||
    typeof value.adminUserId !== "string" ||
    typeof value.adminDisplayName !== "string" ||
    typeof value.occurredAt !== "string"
  ) {
    throw new Error("Audit log query returned an invalid record.");
  }

  return {
    id: value.id,
    actionKey: value.actionKey,
    category: value.category,
    categoryKey: value.categoryKey,
    title: value.title,
    detail: value.detail,
    adminUserId: value.adminUserId,
    adminDisplayName: value.adminDisplayName,
    adminUsername: typeof value.adminUsername === "string" ? value.adminUsername : null,
    targetType: typeof value.targetType === "string" ? value.targetType : null,
    targetId: typeof value.targetId === "string" ? value.targetId : null,
    targetLabel: typeof value.targetLabel === "string" ? value.targetLabel : null,
    metadata: isRecord(value.metadata) ? value.metadata : {},
    occurredAt: value.occurredAt,
  };
}

export async function getAdminAuditLogsPage(
  expectedUserId: string,
  options: AdminAuditLogsPageRequest = {},
): Promise<AdminAuditLogsPage> {
  const page = options.page ?? 1;
  const pageSize: AdminAuditPageSize = options.pageSize ?? 25;
  const search = options.search?.trim() ?? "";
  const category = options.category?.trim() || "all";

  if (!Number.isSafeInteger(page) || page < 1) {
    throw new Error("Page must be a positive integer.");
  }
  if (!isAdminUserPageSize(pageSize)) {
    throw new Error("Page size must be 10, 25, 50, or 100.");
  }
  if (search.length > 100) {
    throw new Error("Search text cannot exceed 100 characters.");
  }

  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    search,
    category,
  });

  const payload = await requestAdmin(`/audit-logs?${query.toString()}`, expectedUserId);

  if (
    typeof payload.totalCount !== "number" ||
    typeof payload.page !== "number" ||
    typeof payload.pageSize !== "number" ||
    typeof payload.totalPages !== "number" ||
    !Array.isArray(payload.logs) ||
    !Array.isArray(payload.categories)
  ) {
    throw new Error("Audit log response returned incomplete data.");
  }

  return {
    logs: payload.logs.map(parseAuditLogDetail),
    totalCount: payload.totalCount,
    page: payload.page,
    pageSize: payload.pageSize as AdminAuditPageSize,
    totalPages: payload.totalPages,
    categories: payload.categories.map(parseAuditCategoryOption),
  };
}
