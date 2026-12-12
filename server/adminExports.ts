import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getAdminMapReportActionHistoryForExport,
  getAdminMapReportsForExport,
  type AdminMapReportExportActionHistoryRecord,
} from "./admin/mapReportsExport.ts";
import { getAdminUsersPage } from "./admin/users.ts";
import {
  isNullableDatabaseString,
  isPlainRecord,
} from "./admin/helpers.ts";
import type { AdminUserRecord } from "./admin/types.ts";

export type ExportFormat = "pdf" | "csv" | "xlsx";
export type ExportModule = "users" | "reports" | "routes";
export type ReportExportScope = "community" | "map";

export type TransitExportScope =
  | "all_transit"
  | "routes"
  | "stops"
  | "terminals"
  | "transport_types"
  | "map_images"
  | "route_change_history";

export interface ExportColumnSpec {
  header: string;
  width?: number;
  pdfWidth?: number;
  align?: "left" | "center" | "right";
  isDate?: boolean;
}

export type ExportCellValue =
  | string
  | number
  | boolean
  | Date
  | null
  | undefined;

export interface ExportFileResult {
  buffer: Buffer;
  contentType: string;
  filename: string;
  recordCount: number;
  exportedAt: string;
}

interface CommunityReportExportRow {
  id: number;
  type: string;
  reason: string;
  reportedUser: string;
  reportedContent: string;
  description: string;
  status: string;
  reporterId: string;
  reportedUserId: string | null;
  postId: string | null;
  commentId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

const DB_PAGE_SIZE = 1000;
const QROUTE_NAVY_HEX = "102E4D";
const QROUTE_NAVY_RGB: [number, number, number] = [16, 46, 77];
const QROUTE_ALT_ROW_RGB: [number, number, number] = [244, 248, 252];
const QROUTE_BORDER_HEX = "CBD5E1";

const CONTENT_TYPES: Record<ExportFormat, string> = {
  pdf: "application/pdf",
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function formatFileTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}_${pad(date.getUTCHours())}-${pad(date.getUTCMinutes())}-${pad(date.getUTCSeconds())}Z`;
}

function formatReadableTimestamp(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) {
    return "—";
  }

  return (
    date.toLocaleString("en-US", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }) + " UTC"
  );
}

function parseDateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null;

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatMapReportActionHistory(
  actions: AdminMapReportExportActionHistoryRecord[],
): string {
  if (actions.length === 0) {
    return "No Archive/Re-instate actions recorded";
  }

  // Present the history chronologically, even though the database RPC
  // returns the newest action first within each report.
  const orderedActions = [...actions].sort((left, right) => {
    const timeDifference =
      Date.parse(left.performedAt) - Date.parse(right.performedAt);

    return timeDifference !== 0
      ? timeDifference
      : left.actionId.localeCompare(right.actionId);
  });

  return orderedActions
    .map((action, index) => {
      const actionLabel =
        action.action === "archive" ? "ARCHIVE" : "RE-INSTATE";

      return [
        `${index + 1}. ${actionLabel}`,
        `Administrator: ${action.adminDisplayName} (${action.adminUserId})`,
        `Action ID: ${action.actionId}`,
        `Performed At: ${formatReadableTimestamp(parseDateOrNull(action.performedAt))}`,
        `Administrator Note: ${action.adminNote}`,
        `Notification Recipients: ${action.notificationRecipientCount}`,
      ].join("\n");
    })
    .join("\n\n");
}

function sanitizeFormulaPrefix(text: string): string {
  if (text.length === 0) return text;

  const first = text[0];

  if (
    first === "=" ||
    first === "+" ||
    first === "@" ||
    first === "\t" ||
    first === "\r"
  ) {
    return `'${text}`;
  }

  if (first === "-" && !/^-?\d+(\.\d+)?$/.test(text.trim())) {
    return `'${text}`;
  }

  return text;
}

function formatCellText(value: ExportCellValue): string {
  if (value === null || value === undefined) return "—";
  if (value instanceof Date) return formatReadableTimestamp(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

function formatCsvCell(value: ExportCellValue): string {
  if (value === null || value === undefined) return "";

  let raw: string;

  if (value instanceof Date) {
    raw = Number.isNaN(value.getTime()) ? "" : value.toISOString();
  } else if (typeof value === "boolean") {
    raw = value ? "Yes" : "No";
  } else {
    raw = String(value);
  }

  const safe = sanitizeFormulaPrefix(raw);

  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }

  return safe;
}

export function generateCsvBuffer(
  headers: string[],
  rows: Array<Array<ExportCellValue>>,
): Buffer {
  const lines: string[] = [];

  lines.push(headers.map((header) => formatCsvCell(header)).join(","));

  for (const row of rows) {
    lines.push(row.map((cell) => formatCsvCell(cell)).join(","));
  }

  const csvBody = `${lines.join("\r\n")}\r\n`;

  // UTF-8 BOM ensures Microsoft Excel renders accented and non-ASCII text cleanly.
  return Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf]),
    Buffer.from(csvBody, "utf8"),
  ]);
}

export async function generateXlsxBuffer(options: {
  moduleTitle: string;
  sheetName: string;
  exportedAt: Date;
  columns: ExportColumnSpec[];
  rows: Array<Array<ExportCellValue>>;
}): Promise<Buffer> {
  const { moduleTitle, sheetName, exportedAt, columns, rows } = options;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "QRoute Admin";
  workbook.created = exportedAt;
  workbook.modified = exportedAt;

  // Summary worksheet with QRoute branding and export metadata.
  const summarySheet = workbook.addWorksheet("Summary");
  summarySheet.columns = [{ width: 24 }, { width: 48 }];

  const titleRow = summarySheet.addRow([
    "QRoute Administration System",
    moduleTitle,
  ]);

  titleRow.height = 28;
  titleRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${QROUTE_NAVY_HEX}` },
    };
    cell.font = {
      bold: true,
      color: { argb: "FFFFFFFF" },
      size: 12,
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });

  const metaRows: Array<[string, string | number | Date]> = [
    ["System", "QRoute"],
    ["Module", moduleTitle],
    ["Exported At (UTC)", exportedAt],
    ["Total Records", rows.length],
  ];

  for (const [label, value] of metaRows) {
    const row = summarySheet.addRow([label, value]);
    row.height = 22;

    const labelCell = row.getCell(1);
    const valCell = row.getCell(2);

    labelCell.font = {
      bold: true,
      color: { argb: `FF${QROUTE_NAVY_HEX}` },
      size: 10,
    };
    labelCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEAF1F8" },
    };
    valCell.font = { size: 10, color: { argb: "FF1E293B" } };

    if (value instanceof Date) {
      valCell.numFmt = "yyyy-mm-dd hh:mm:ss";
    }

    row.eachCell((cell) => {
      cell.alignment = { vertical: "middle", horizontal: "left" };
      cell.border = {
        top: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
        bottom: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
        left: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
        right: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
      };
    });
  }

  // Primary data worksheet: Row 1 is frozen and filterable.
  const dataSheet = workbook.addWorksheet(sheetName, {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  const computedWidths = columns.map((col, colIndex) => {
    if (typeof col.width === "number" && col.width > 0) {
      return col.width;
    }

    let maxLen = col.header.length;

    for (const row of rows) {
      const text = formatCellText(row[colIndex]);
      if (text.length > maxLen) {
        maxLen = text.length;
      }
    }

    return Math.min(Math.max(maxLen + 4, 14), 46);
  });

  dataSheet.columns = columns.map((col, index) => ({
    header: col.header,
    key: `col_${index}`,
    width: computedWidths[index],
  }));

  const headerRow = dataSheet.getRow(1);
  headerRow.height = 26;

  headerRow.eachCell((cell, colNumber) => {
    const colSpec = columns[colNumber - 1];

    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${QROUTE_NAVY_HEX}` },
    };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.alignment = {
      vertical: "middle",
      horizontal: colSpec?.align ?? "left",
      wrapText: true,
    };
    cell.border = {
      top: { style: "thin", color: { argb: `FF${QROUTE_NAVY_HEX}` } },
      bottom: { style: "thin", color: { argb: `FF${QROUTE_NAVY_HEX}` } },
      left: { style: "thin", color: { argb: "FF33577D" } },
      right: { style: "thin", color: { argb: "FF33577D" } },
    };
  });

  dataSheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columns.length },
  };

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const sourceRow = rows[rowIndex];

    const normalizedValues = sourceRow.map((value, colIndex) => {
      const col = columns[colIndex];

      if (col?.isDate) {
        if (value instanceof Date && !Number.isNaN(value.getTime())) {
          return value;
        }
        return "—";
      }

      if (value === null || value === undefined || value === "") {
        return "—";
      }

      if (typeof value === "boolean") {
        return value ? "Yes" : "No";
      }

      return value;
    });

    const excelRow = dataSheet.addRow(normalizedValues);
    excelRow.height = 22;

    const isAlternate = rowIndex % 2 === 1;

    excelRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const colSpec = columns[colNumber - 1];

      if (colSpec?.isDate && cell.value instanceof Date) {
        cell.numFmt = "yyyy-mm-dd hh:mm:ss";
      }

      if (isAlternate) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFF4F8FC" },
        };
      }

      cell.font = { size: 10, color: { argb: "FF1E293B" } };
      cell.alignment = {
        vertical: "middle",
        horizontal: colSpec?.align ?? "left",
        wrapText: true,
      };
      cell.border = {
        top: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
        bottom: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
        left: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
        right: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
      };
    });
  }

  const output = await workbook.xlsx.writeBuffer();
  return Buffer.from(output);
}

export function generatePdfBuffer(options: {
  moduleTitle: string;
  exportedAt: Date;
  columns: ExportColumnSpec[];
  rows: Array<Array<ExportCellValue>>;
}): Buffer {
  const { moduleTitle, exportedAt, columns, rows } = options;

  const doc = new jsPDF({
    orientation: "landscape",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 28;
  const exportedLabel = `Exported: ${formatReadableTimestamp(exportedAt)}`;
  const countLabel = `Total Records: ${rows.length.toLocaleString()}`;

  const drawHeader = () => {
    doc.setFillColor(...QROUTE_NAVY_RGB);
    doc.rect(0, 0, pageWidth, 56, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("QRoute", marginX, 26);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(191, 219, 254);
    doc.text("ADMINISTRATION", marginX, 41);

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(moduleTitle, marginX + 108, 26);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(226, 232, 240);
    doc.text(exportedLabel, pageWidth - marginX, 25, { align: "right" });
    doc.text(countLabel, pageWidth - marginX, 40, { align: "right" });
  };

  const bodyRows =
    rows.length > 0
      ? rows.map((row) => row.map((cell) => formatCellText(cell)))
      : [[
          "No records found in the database.",
          ...Array(Math.max(columns.length - 1, 0)).fill(""),
        ]];

  const columnStyles: Record<
    number,
    { halign?: "left" | "center" | "right"; cellWidth?: number | "auto" | "wrap" }
  > = {};

  columns.forEach((col, index) => {
    columnStyles[index] = { halign: col.align ?? "left" };
  });

  autoTable(doc, {
    head: [columns.map((col) => col.header)],
    body: bodyRows,
    startY: 72,
    margin: { top: 72, right: marginX, bottom: 42, left: marginX },
    tableWidth: pageWidth - marginX * 2,
    showHead: "everyPage",
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 7.5,
      cellPadding: { top: 4, right: 4, bottom: 4, left: 4 },
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.5,
      overflow: "linebreak",
      valign: "middle",
    },
    headStyles: {
      fillColor: QROUTE_NAVY_RGB,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8,
      halign: "left",
    },
    alternateRowStyles: { fillColor: QROUTE_ALT_ROW_RGB },
    columnStyles,
    didDrawPage: () => {
      drawHeader();
    },
  });

  const totalPages = doc.getNumberOfPages();

  for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
    doc.setPage(pageNumber);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.5);
    doc.line(marginX, pageHeight - 30, pageWidth - marginX, pageHeight - 30);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      "QRoute Administration System · Generated Database Export",
      marginX,
      pageHeight - 16,
    );
    doc.text(
      `Page ${pageNumber} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 16,
      { align: "right" },
    );
  }

  return Buffer.from(doc.output("arraybuffer"));
}

async function buildFormattedExport(options: {
  moduleTitle: string;
  sheetName: string;
  filenamePrefix: string;
  format: ExportFormat;
  columns: ExportColumnSpec[];
  rows: Array<Array<ExportCellValue>>;
}): Promise<ExportFileResult> {
  const exportedAt = new Date();
  const {
    moduleTitle,
    sheetName,
    filenamePrefix,
    format,
    columns,
    rows,
  } = options;

  let buffer: Buffer;

  if (format === "csv") {
    buffer = generateCsvBuffer(
      columns.map((col) => col.header),
      rows,
    );
  } else if (format === "xlsx") {
    buffer = await generateXlsxBuffer({
      moduleTitle,
      sheetName,
      exportedAt,
      columns,
      rows,
    });
  } else {
    buffer = generatePdfBuffer({
      moduleTitle,
      exportedAt,
      columns,
      rows,
    });
  }

  return {
    buffer,
    contentType: CONTENT_TYPES[format],
    filename: `${filenamePrefix}-${formatFileTimestamp(exportedAt)}.${format}`,
    recordCount: rows.length,
    exportedAt: exportedAt.toISOString(),
  };
}

function getUserStatusLabel(user: AdminUserRecord): string {
  const labels: string[] = [];

  if (user.isDeleted) labels.push("Deleted");
  if (user.isBanned) {
    labels.push(user.isPermanentBan ? "Permanently Banned" : "Banned");
  }
  if (user.isMuted) labels.push("Muted");

  return labels.length > 0 ? labels.join(", ") : "Active";
}

export async function exportAdminUsers(
  client: SupabaseClient,
  adminUserId: string,
  format: ExportFormat,
): Promise<ExportFileResult> {
  const firstPage = await getAdminUsersPage(client, adminUserId, {
    page: 1,
    pageSize: 100,
    search: "",
    status: "all",
  });

  const allUsers: AdminUserRecord[] = [...firstPage.users];

  for (let page = 2; page <= firstPage.totalPages; page += 1) {
    const nextPage = await getAdminUsersPage(client, adminUserId, {
      page,
      pageSize: 100,
      search: "",
      status: "all",
    });

    allUsers.push(...nextPage.users);
  }

  const columns: ExportColumnSpec[] = [
    { header: "User ID", width: 38, pdfWidth: 115, align: "left" },
    { header: "Display Name", width: 24, pdfWidth: 90, align: "left" },
    { header: "Email", width: 30, pdfWidth: 115, align: "left" },
    { header: "Role", width: 18, pdfWidth: 70, align: "center" },
    { header: "Status", width: 22, pdfWidth: 80, align: "center" },
    { header: "Joined At", width: 22, pdfWidth: 85, align: "center", isDate: true },
    { header: "Ban Expires", width: 22, pdfWidth: 75, align: "center" },
    { header: "Ban Reason", width: 28, pdfWidth: 78, align: "left" },
    { header: "Mute Reason", width: 28, pdfWidth: 72, align: "left" },
  ];

  const rows = allUsers.map((user) => [
    user.id,
    user.displayName,
    user.email ?? "Email unavailable",
    user.role === "admin" ? "Administrator" : "Registered user",
    getUserStatusLabel(user),
    parseDateOrNull(user.createdAt),
    user.isBanned
      ? user.isPermanentBan
        ? "Permanent"
        : formatReadableTimestamp(parseDateOrNull(user.banExpiresAt))
      : "—",
    user.banReason ?? "—",
    user.muteReason ?? "—",
  ]);

  return buildFormattedExport({
    moduleTitle: "User Management Export",
    sheetName: "Users",
    filenamePrefix: "qroute-users",
    format,
    columns,
    rows,
  });
}

async function fetchAllCommunityReportRows(
  client: SupabaseClient,
): Promise<CommunityReportExportRow[]> {
  const results: CommunityReportExportRow[] = [];

  for (let offset = 0; ; offset += DB_PAGE_SIZE) {
    const { data, error } = await client
      .from("community_reports")
      .select(
        "id, target_type, post_id, comment_id, reported_user_id, reported_user_name, reported_content, reporter_id, reason, status, description, created_at, updated_at",
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + DB_PAGE_SIZE - 1);

    if (error) throw error;

    const rawRows: unknown = data;

    if (!Array.isArray(rawRows)) {
      throw new Error("Admin reports query returned an invalid result.");
    }

    for (const rawRow of rawRows) {
      if (!isPlainRecord(rawRow)) {
        throw new Error("Admin reports query returned an invalid record.");
      }

      const id = Number(rawRow.id);
      const targetType =
        rawRow.target_type === "post"
          ? "Post"
          : rawRow.target_type === "comment"
            ? "Comment"
            : rawRow.target_type === "user"
              ? "User"
              : null;

      if (
        !Number.isSafeInteger(id) ||
        id < 1 ||
        !targetType ||
        typeof rawRow.reported_user_name !== "string" ||
        typeof rawRow.reported_content !== "string" ||
        typeof rawRow.reason !== "string" ||
        typeof rawRow.status !== "string" ||
        typeof rawRow.reporter_id !== "string" ||
        !isNullableDatabaseString(rawRow.description) ||
        !isNullableDatabaseString(rawRow.post_id) ||
        !isNullableDatabaseString(rawRow.comment_id) ||
        !isNullableDatabaseString(rawRow.reported_user_id) ||
        typeof rawRow.created_at !== "string" ||
        !isNullableDatabaseString(rawRow.updated_at)
      ) {
        throw new Error("Admin reports query returned a malformed report record.");
      }

      results.push({
        id,
        type: targetType,
        reason: rawRow.reason,
        reportedUser: rawRow.reported_user_name,
        reportedContent: rawRow.reported_content,
        description: rawRow.description?.trim() || "—",
        status: rawRow.status,
        reporterId: rawRow.reporter_id,
        reportedUserId: rawRow.reported_user_id,
        postId: rawRow.post_id,
        commentId: rawRow.comment_id,
        createdAt: parseDateOrNull(rawRow.created_at),
        updatedAt: parseDateOrNull(rawRow.updated_at),
      });
    }

    if (rawRows.length < DB_PAGE_SIZE) break;
  }

  return results;
}

export async function exportAdminReports(
  client: SupabaseClient,
  format: ExportFormat,
  scope: ReportExportScope = "community",
): Promise<ExportFileResult> {
  if (scope === "map") {
    // Both RPCs require the verified administrator's access-token client.
    // The first RPC pages Map Reports; the second reads the private action
    // ledger through its narrowly scoped, administrator-validated RPC.
    const [mapReports, actionHistory] = await Promise.all([
      getAdminMapReportsForExport(client),
      getAdminMapReportActionHistoryForExport(client),
    ]);

    const reportIds = new Set(mapReports.map((report) => report.id));
    const actionHistoryByReportId = new Map<
      number,
      AdminMapReportExportActionHistoryRecord[]
    >();

    for (const action of actionHistory) {
      if (!reportIds.has(action.mapReportId)) {
        throw new Error(
          `Map report action ${action.actionId} references report #${action.mapReportId}, which was not included in the export result. Please retry the export.`,
        );
      }

      const existing = actionHistoryByReportId.get(action.mapReportId) ?? [];
      existing.push(action);
      actionHistoryByReportId.set(action.mapReportId, existing);
    }

    const columns: ExportColumnSpec[] = [
      { header: "Report ID", width: 12, pdfWidth: 45, align: "center" },
      { header: "Target Type", width: 14, pdfWidth: 55, align: "center" },
      { header: "Target ID", width: 12, pdfWidth: 45, align: "center" },
      { header: "Target Name", width: 26, pdfWidth: 110, align: "left" },
      { header: "Reason", width: 24, pdfWidth: 95, align: "left" },
      { header: "Description", width: 32, pdfWidth: 125, align: "left" },
      { header: "Reporter", width: 24, pdfWidth: 85, align: "left" },
      { header: "Status", width: 14, pdfWidth: 60, align: "center" },
      { header: "Admin Note", width: 26, pdfWidth: 80, align: "left" },
      { header: "Action History", width: 58, pdfWidth: 180, align: "left" },
      { header: "Created At", width: 22, pdfWidth: 80, align: "center", isDate: true },
    ];

    const rows = mapReports.map((report) => {
      const snapshotName =
        typeof report.targetSnapshot?.name === "string" &&
        report.targetSnapshot.name.trim()
          ? report.targetSnapshot.name.trim()
          : `${report.targetType} #${report.targetId}`;

      return [
        report.id,
        report.targetType[0].toUpperCase() + report.targetType.slice(1),
        report.targetId,
        snapshotName,
        report.reason,
        report.description?.trim() || "—",
        report.reporterDisplayName || report.reporterId || "Unavailable",
        report.status,
        report.adminNote?.trim() || "—",
        formatMapReportActionHistory(
          actionHistoryByReportId.get(report.id) ?? [],
        ),
        parseDateOrNull(report.createdAt),
      ];
    });

    return buildFormattedExport({
      moduleTitle: "Map Reports Export",
      sheetName: "Map Reports",
      filenamePrefix: "qroute-map-reports",
      format,
      columns,
      rows,
    });
  }

  const reports = await fetchAllCommunityReportRows(client);

  const columns: ExportColumnSpec[] = [
    { header: "Report ID", width: 12, pdfWidth: 45, align: "center" },
    { header: "Type", width: 12, pdfWidth: 48, align: "center" },
    { header: "Status", width: 14, pdfWidth: 55, align: "center" },
    { header: "Reason", width: 26, pdfWidth: 100, align: "left" },
    { header: "Reported User", width: 22, pdfWidth: 85, align: "left" },
    { header: "Reported Content", width: 38, pdfWidth: 160, align: "left" },
    { header: "Details", width: 28, pdfWidth: 110, align: "left" },
    { header: "Reporter ID", width: 36, pdfWidth: 92, align: "left" },
    { header: "Created At", width: 22, pdfWidth: 85, align: "center", isDate: true },
  ];

  const rows = reports.map((report) => [
    report.id,
    report.type,
    report.status,
    report.reason,
    report.reportedUser,
    report.reportedContent,
    report.description,
    report.reporterId,
    report.createdAt,
  ]);

  return buildFormattedExport({
    moduleTitle: "Community Reports Export",
    sheetName: "Community Reports",
    filenamePrefix: "qroute-community-reports",
    format,
    columns,
    rows,
  });
}

// -----------------------------------------------------------------------------
// Transit Data Export
// -----------------------------------------------------------------------------

const TRANSIT_EXPORT_SCOPES = [
  "all_transit",
  "routes",
  "stops",
  "terminals",
  "transport_types",
  "map_images",
  "route_change_history",
] as const satisfies readonly TransitExportScope[];

const TRANSIT_EXPORT_TABLES = [
  "transport_types",
  "transport_variants",
  "routes",
  "stops",
  "terminals",
  "route_stops",
  "route_change_proposals",
  "route_change_proposal_points",
  "route_change_proposal_groups",
  "route_change_proposal_group_members",
  "route_change_proposal_group_points",
  "route_conversion_pairs",
  "map_images",
] as const;

type TransitExportTable = (typeof TRANSIT_EXPORT_TABLES)[number];
type TransitExportRow = Record<string, unknown>;

interface TransitExportPayload {
  schema_version: 2;
  exported_at: string;
  requested_scopes: TransitExportScope[];
  included_tables: TransitExportTable[];
  record_counts: Record<string, number>;
  tables: Partial<Record<TransitExportTable, TransitExportRow[]>>;
}

interface TransitTableGrid {
  headers: string[];
  rows: Array<Array<ExportCellValue>>;
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

const TRANSIT_TABLE_LABELS: Record<TransitExportTable, string> = {
  transport_types: "Transport Types",
  transport_variants: "Transport Variants",
  routes: "Routes",
  stops: "Stops",
  terminals: "Terminals",
  route_stops: "Route Stops",
  route_change_proposals: "Route Proposals",
  route_change_proposal_points: "Proposal Points",
  route_change_proposal_groups: "Proposal Groups",
  route_change_proposal_group_members: "Proposal Members",
  route_change_proposal_group_points: "Proposal Group Points",
  route_conversion_pairs: "Conversion Pairs",
  map_images: "Map Images",
};

const TRANSIT_EXPORT_CONTENT_TYPES: Record<
  Exclude<ExportFormat, "csv">,
  string
> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function isTransitExportScope(value: unknown): value is TransitExportScope {
  return (
    typeof value === "string" &&
    (TRANSIT_EXPORT_SCOPES as readonly string[]).includes(value)
  );
}

function isTransitExportTable(value: unknown): value is TransitExportTable {
  return (
    typeof value === "string" &&
    (TRANSIT_EXPORT_TABLES as readonly string[]).includes(value)
  );
}

/**
 * Validates the RPC response before any file generator consumes it.
 * The RPC schema version is deliberately checked so a database response
 * from an incompatible migration cannot silently produce a misleading file.
 */
function parseTransitExportPayload(raw: unknown): TransitExportPayload {
  if (!isPlainRecord(raw)) {
    throw new Error("Transit export returned an invalid result.");
  }

  if (
    raw.schema_version !== 2 ||
    typeof raw.exported_at !== "string" ||
    Number.isNaN(Date.parse(raw.exported_at)) ||
    !Array.isArray(raw.requested_scopes) ||
    !Array.isArray(raw.included_tables) ||
    !isPlainRecord(raw.record_counts) ||
    !isPlainRecord(raw.tables)
  ) {
    throw new Error("Transit export returned an incomplete or unsupported result.");
  }

  const requestedScopes: TransitExportScope[] = [];

  for (const scope of raw.requested_scopes) {
    if (!isTransitExportScope(scope)) {
      throw new Error("Transit export returned an unknown scope.");
    }
    requestedScopes.push(scope);
  }

  if (
    requestedScopes.length === 0 ||
    new Set(requestedScopes).size !== requestedScopes.length ||
    (requestedScopes.includes("all_transit") && requestedScopes.length !== 1)
  ) {
    throw new Error("Transit export returned invalid scope metadata.");
  }

  const includedTables: TransitExportTable[] = [];
  const tables: Partial<Record<TransitExportTable, TransitExportRow[]>> = {};
  const recordCounts: Record<string, number> = {};
  const seenTables = new Set<string>();

  for (const tableValue of raw.included_tables) {
    if (!isTransitExportTable(tableValue) || seenTables.has(tableValue)) {
      throw new Error("Transit export returned an invalid or duplicate table name.");
    }

    seenTables.add(tableValue);

    const rawRows = raw.tables[tableValue];
    const rawCount = raw.record_counts[tableValue];

    if (!Array.isArray(rawRows)) {
      throw new Error(`Transit export is missing the ${tableValue} dataset.`);
    }

    const rows: TransitExportRow[] = [];

    for (const rawRow of rawRows) {
      if (!isPlainRecord(rawRow)) {
        throw new Error(`Transit export contains an invalid ${tableValue} record.`);
      }
      rows.push(rawRow);
    }

    if (
      typeof rawCount !== "number" ||
      !Number.isSafeInteger(rawCount) ||
      rawCount < 0 ||
      rawCount !== rows.length
    ) {
      throw new Error(`Transit export record count mismatch for ${tableValue}.`);
    }

    includedTables.push(tableValue);
    tables[tableValue] = rows;
    recordCounts[tableValue] = rawCount;
  }

  if (includedTables.length === 0) {
    throw new Error("Transit export did not include any datasets.");
  }

  // Validate the dependency-aware table contract returned by RPC v2.
  // A scope that loses one of its required parent/child datasets must fail
  // rather than create an export that looks complete but cannot be restored.
  const requiredTablesByScope: Record<TransitExportScope, readonly TransitExportTable[]> = {
    all_transit: TRANSIT_EXPORT_TABLES,
    routes: [
      "transport_types",
      "transport_variants",
      "routes",
      "stops",
      "terminals",
      "route_stops",
    ],
    stops: ["transport_types", "stops"],
    terminals: ["transport_types", "terminals"],
    transport_types: ["transport_types", "transport_variants"],
    map_images: [
      "transport_types",
      "transport_variants",
      "routes",
      "stops",
      "terminals",
      "route_stops",
      "route_change_proposals",
      "map_images",
    ],
    route_change_history: TRANSIT_EXPORT_TABLES,
  };

  const includedSet = new Set(includedTables);
  const requiredTableSet = new Set<TransitExportTable>();

  for (const scope of requestedScopes) {
    for (const table of requiredTablesByScope[scope]) {
      requiredTableSet.add(table);
    }
  }

  const missingRequiredTables = [...requiredTableSet].filter(
    (table) => !includedSet.has(table),
  );

  if (missingRequiredTables.length > 0) {
    throw new Error(
      `Transit export is missing required dependent datasets: ${missingRequiredTables.join(", ")}.`,
    );
  }

  return {
    schema_version: 2,
    exported_at: raw.exported_at,
    requested_scopes: requestedScopes,
    included_tables: includedTables,
    record_counts: recordCounts,
    tables,
  };
}

function getTransitRecordCount(payload: TransitExportPayload): number {
  return payload.included_tables.reduce(
    (total, table) => total + (payload.record_counts[table] ?? 0),
    0,
  );
}

/**
 * Converts JSONB-compatible values into export-safe cells.
 * Nested JSON values are serialized as JSON text so snapshots and other
 * structured fields remain inspectable in CSV, XLSX and PDF exports.
 */
function toTransitExportCell(value: unknown): ExportCellValue {
  if (value === null || value === undefined) return "—";

  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }

  const serialized = JSON.stringify(value);
  return serialized ?? "—";
}

/**
 * JSONB does not guarantee object-key order. Sort keys for stable columns.
 * Empty datasets still get a valid worksheet/CSV header without inventing a row.
 */
function getTransitTableGrid(rows: TransitExportRow[]): TransitTableGrid {
  if (rows.length === 0) {
    return {
      headers: ["No records"],
      rows: [],
    };
  }

  const keys = [
    ...new Set(rows.flatMap((row) => Object.keys(row))),
  ].sort((left, right) => {
    if (left < right) return -1;
    if (left > right) return 1;
    return 0;
  });

  if (keys.length === 0) {
    throw new Error("A transit export dataset has no record fields.");
  }

  return {
    headers: keys,
    rows: rows.map((row) => keys.map((key) => toTransitExportCell(row[key]))),
  };
}

// -----------------------------------------------------------------------------
// ZIP generation without an additional npm dependency
// -----------------------------------------------------------------------------

function calculateCrc32(data: Buffer): number {
  let crc = 0xffffffff;

  for (const byte of data) {
    crc ^= byte;

    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) !== 0 ? 0xedb88320 : 0);
    }
  }

  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Builds a ZIP32 archive using the Store method (no compression).
 * This avoids adding a ZIP dependency. ZIP64 is intentionally not supported;
 * oversized archives fail explicitly rather than producing a corrupt file.
 */
function createZipBuffer(entries: ZipEntry[], timestamp: Date): Buffer {
  const ZIP32_MAX = 0xffffffff;
  const MAX_ENTRIES = 0xffff;

  if (entries.length === 0 || entries.length > MAX_ENTRIES) {
    throw new Error("The CSV ZIP archive has an invalid number of files.");
  }

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];

  const dosYear = Math.min(2107, Math.max(1980, timestamp.getUTCFullYear()));
  const dosTime =
    (timestamp.getUTCHours() << 11) |
    (timestamp.getUTCMinutes() << 5) |
    Math.floor(timestamp.getUTCSeconds() / 2);
  const dosDate =
    ((dosYear - 1980) << 9) |
    ((timestamp.getUTCMonth() + 1) << 5) |
    timestamp.getUTCDate();

  let localOffset = 0;
  let centralSize = 0;
  let totalSize = 0;

  const seenNames = new Set<string>();

  for (const entry of entries) {
    if (
      !entry.name ||
      entry.name.startsWith("/") ||
      entry.name.includes("..") ||
      seenNames.has(entry.name)
    ) {
      throw new Error("The CSV ZIP archive contains an invalid or duplicate filename.");
    }

    seenNames.add(entry.name);

    const filename = Buffer.from(entry.name, "utf8");

    if (filename.length > 0xffff || entry.data.length > ZIP32_MAX) {
      throw new Error("The CSV ZIP archive exceeds the supported ZIP32 file limits.");
    }

    const checksum = calculateCrc32(entry.data);
    const fileSize = entry.data.length;

    const localHeader = Buffer.alloc(30 + filename.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag.
    localHeader.writeUInt16LE(0, 8); // Store: no compression.
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(fileSize, 18);
    localHeader.writeUInt32LE(fileSize, 22);
    localHeader.writeUInt16LE(filename.length, 26);
    localHeader.writeUInt16LE(0, 28);
    filename.copy(localHeader, 30);

    localParts.push(localHeader, entry.data);

    const centralHeader = Buffer.alloc(46 + filename.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(fileSize, 20);
    centralHeader.writeUInt32LE(fileSize, 24);
    centralHeader.writeUInt16LE(filename.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);
    filename.copy(centralHeader, 46);

    centralParts.push(centralHeader);

    centralSize += centralHeader.length;
    localOffset += localHeader.length + fileSize;
    totalSize += localHeader.length + fileSize + centralHeader.length;

    if (localOffset > ZIP32_MAX || centralSize > ZIP32_MAX || totalSize + 22 > ZIP32_MAX) {
      throw new Error(
        "The CSV ZIP archive is too large for the built-in ZIP32 exporter.",
      );
    }
  }

  const centralOffset = localOffset;
  const endRecord = Buffer.alloc(22);

  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(centralOffset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, endRecord]);
}

// -----------------------------------------------------------------------------
// Transit XLSX: Summary + one worksheet per included database table
// -----------------------------------------------------------------------------

export async function generateTransitXlsxBuffer(options: {
  payload: TransitExportPayload;
  exportedAt: Date;
}): Promise<Buffer> {
  const { payload, exportedAt } = options;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "QRoute Admin";
  workbook.created = exportedAt;
  workbook.modified = exportedAt;

  const summary = workbook.addWorksheet("Summary");
  summary.columns = [{ width: 30 }, { width: 52 }];

  const titleRow = summary.addRow([
    "QRoute Administration System",
    "Transit Data Export",
  ]);

  titleRow.height = 28;
  titleRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${QROUTE_NAVY_HEX}` },
    };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 12 };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });

  const metaRows: Array<[string, string | number | Date]> = [
    ["System", "QRoute"],
    ["Module", "Transit Data Export"],
    ["Schema Version", payload.schema_version],
    ["Requested Scopes", payload.requested_scopes.join(", ")],
    ["Exported At (UTC)", exportedAt],
    ["Total Records Across Datasets", getTransitRecordCount(payload)],
  ];

  for (const [label, value] of metaRows) {
    const row = summary.addRow([label, value]);
    row.height = 22;

    const labelCell = row.getCell(1);
    const valueCell = row.getCell(2);

    labelCell.font = {
      bold: true,
      color: { argb: `FF${QROUTE_NAVY_HEX}` },
      size: 10,
    };
    labelCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEAF1F8" },
    };
    valueCell.font = { size: 10, color: { argb: "FF1E293B" } };

    if (value instanceof Date) {
      valueCell.numFmt = "yyyy-mm-dd hh:mm:ss";
    }
  }

  summary.addRow([]);
  const countsHeader = summary.addRow(["Included Dataset", "Record Count"]);
  countsHeader.height = 24;
  countsHeader.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: `FF${QROUTE_NAVY_HEX}` },
    };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  });

  for (const table of payload.included_tables) {
    summary.addRow([
      TRANSIT_TABLE_LABELS[table],
      payload.record_counts[table] ?? 0,
    ]);
  }

  for (const table of payload.included_tables) {
    const records = payload.tables[table] ?? [];
    const grid = getTransitTableGrid(records);
    const sheetName = TRANSIT_TABLE_LABELS[table].slice(0, 31);

    const sheet = workbook.addWorksheet(sheetName, {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    const computedWidths = grid.headers.map((header) => {
      if (records.length === 0) return 28;

      let maxLength = header.length;

      for (const record of records) {
        const cellText = formatCellText(toTransitExportCell(record[header]));
        maxLength = Math.max(maxLength, cellText.length);
      }

      return Math.min(Math.max(maxLength + 3, 14), 46);
    });

    sheet.columns = grid.headers.map((header, index) => ({
      header,
      key: `column_${index}`,
      width: computedWidths[index],
    }));

    const headerRow = sheet.getRow(1);
    headerRow.height = 28;
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: `FF${QROUTE_NAVY_HEX}` },
      };
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      cell.alignment = {
        vertical: "middle",
        horizontal: "left",
        wrapText: true,
      };
      cell.border = {
        bottom: { style: "thin", color: { argb: "FF33577D" } },
      };
    });

    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: grid.headers.length },
    };

    for (let rowIndex = 0; rowIndex < grid.rows.length; rowIndex += 1) {
      const row = sheet.addRow(grid.rows[rowIndex]);
      row.height = 23;

      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.font = { size: 10, color: { argb: "FF1E293B" } };
        cell.alignment = {
          vertical: "middle",
          horizontal: "left",
          wrapText: true,
        };

        if (rowIndex % 2 === 1) {
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF4F8FC" },
          };
        }

        cell.border = {
          bottom: { style: "thin", color: { argb: `FF${QROUTE_BORDER_HEX}` } },
        };
      });
    }
  }

  const output = await workbook.xlsx.writeBuffer();
  return Buffer.from(output);
}

// -----------------------------------------------------------------------------
// Transit PDF: separate titled section for every included database table
// -----------------------------------------------------------------------------

export function generateTransitPdfBuffer(options: {
  payload: TransitExportPayload;
  exportedAt: Date;
}): Buffer {
  const { payload, exportedAt } = options;

  const doc = new jsPDF({
    orientation: "landscape",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 28;
  const tableWidth = pageWidth - marginX * 2;
  const exportedLabel = `Exported: ${formatReadableTimestamp(exportedAt)}`;
  const countLabel = `Records across datasets: ${getTransitRecordCount(payload).toLocaleString()}`;

  const drawHeader = () => {
    doc.setFillColor(...QROUTE_NAVY_RGB);
    doc.rect(0, 0, pageWidth, 56, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("QRoute", marginX, 26);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(191, 219, 254);
    doc.text("TRANSIT DATA EXPORT", marginX, 41);

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.text(exportedLabel, pageWidth - marginX, 25, { align: "right" });
    doc.text(countLabel, pageWidth - marginX, 40, { align: "right" });
  };

  let cursorY = 76;

  for (const table of payload.included_tables) {
    const records = payload.tables[table] ?? [];
    const grid = getTransitTableGrid(records);
    const headerFontSize = 7.2;
    const bodyFontSize = 6.2;

    // Measure every heading before assigning widths. This gives each column
    // enough room for its complete database field name on one line.
    doc.setFont("helvetica", "bold");
    doc.setFontSize(headerFontSize);

    const headerWidths = grid.headers.map((header) =>
      Math.max(32, Math.ceil(doc.getTextWidth(header) + 14)),
    );

    // Partition very wide datasets into readable horizontal sections instead
    // of shrinking all columns until the header text wraps character by
    // character. The primary-key id is kept at the left edge of every
    // section when the table contains one, so rows can be matched across pages.
    const idColumnIndex = grid.headers.indexOf("id");
    const remainingColumns = grid.headers
      .map((_header, index) => index)
      .filter((index) => index !== idColumnIndex);
    const columnGroups: number[][] = [];

    while (remainingColumns.length > 0 || columnGroups.length === 0) {
      // Keep the primary key at the left edge of every horizontal section.
      // That makes records easy to match when a table spans several pages.
      const group: number[] = idColumnIndex >= 0 ? [idColumnIndex] : [];
      let groupWidth = idColumnIndex >= 0 ? headerWidths[idColumnIndex] : 0;

      while (remainingColumns.length > 0) {
        const nextColumnIndex = remainingColumns[0];
        const nextWidth = headerWidths[nextColumnIndex];

        if (
          group.length > 0 &&
          groupWidth + nextWidth > tableWidth
        ) {
          break;
        }

        group.push(nextColumnIndex);
        groupWidth += nextWidth;
        remainingColumns.shift();
      }

      // A single field should always fit, but keep a guard here so malformed
      // header data cannot cause an infinite grouping loop.
      if (group.length === 0) {
        const nextColumnIndex = remainingColumns.shift();
        if (nextColumnIndex === undefined) break;
        group.push(nextColumnIndex);
      }

      columnGroups.push(group);

      // A table containing only its primary-key column is already complete.
      if (remainingColumns.length === 0) break;
    }

    for (let groupIndex = 0; groupIndex < columnGroups.length; groupIndex += 1) {
      const columnIndices = columnGroups[groupIndex];
      const isContinuation = groupIndex > 0;

      // Each horizontal section starts on a clean page. Its rows continue
      // vertically as needed, with the column headers repeated on every page.
      if (isContinuation) {
        doc.addPage();
        cursorY = 76;
      } else if (cursorY > pageHeight - 125) {
        doc.addPage();
        cursorY = 76;
      }

      const groupHeaders = columnIndices.map((index) => grid.headers[index]);
      const groupWidths = columnIndices.map((index) => headerWidths[index]);
      const groupTableWidth = groupWidths.reduce((total, width) => total + width, 0);

      const bodyRows =
        grid.rows.length > 0
          ? grid.rows.map((row) =>
              columnIndices.map((index) => formatCellText(row[index])),
            )
          : [["No records found in this dataset."]];

      const columnStyles: Record<
        number,
        { halign: "left"; cellWidth: number }
      > = {};

      groupWidths.forEach((width, index) => {
        columnStyles[index] = {
          halign: "left",
          cellWidth: width,
        };
      });

      const continuationLabel =
        columnGroups.length > 1
          ? ` · Column section ${groupIndex + 1} of ${columnGroups.length}`
          : "";

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.setTextColor(...QROUTE_NAVY_RGB);
      doc.text(
        `${TRANSIT_TABLE_LABELS[table]} (${records.length.toLocaleString()})${continuationLabel}`,
        marginX,
        cursorY,
      );

      cursorY += 10;

      autoTable(doc, {
        head: [groupHeaders],
        body: bodyRows,
        startY: cursorY,
        margin: {
          top: 72,
          right: marginX,
          bottom: 42,
          left: marginX,
        },
        tableWidth: groupTableWidth,
        showHead: "everyPage",
        theme: "grid",
        styles: {
          font: "helvetica",
          fontSize: bodyFontSize,
          cellPadding: 3,
          textColor: [30, 41, 59],
          lineColor: [203, 213, 225],
          lineWidth: 0.4,
          overflow: "linebreak",
          valign: "middle",
        },
        headStyles: {
          fillColor: QROUTE_NAVY_RGB,
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: headerFontSize,
          cellPadding: 3,
          overflow: "visible",
          halign: "left",
        },
        alternateRowStyles: { fillColor: QROUTE_ALT_ROW_RGB },
        columnStyles,
        didDrawPage: () => {
          drawHeader();
        },
      });

      const finalY = (
        doc as jsPDF & { lastAutoTable?: { finalY: number } }
      ).lastAutoTable?.finalY;

      cursorY = (typeof finalY === "number" ? finalY : cursorY + 30) + 24;
    }
  }

  const totalPages = doc.getNumberOfPages();

  for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
    doc.setPage(pageNumber);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.5);
    doc.line(marginX, pageHeight - 30, pageWidth - marginX, pageHeight - 30);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      "QRoute Administration System · Generated Transit Export",
      marginX,
      pageHeight - 16,
    );
    doc.text(
      `Page ${pageNumber} of ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 16,
      { align: "right" },
    );
  }

  return Buffer.from(doc.output("arraybuffer"));
}

// -----------------------------------------------------------------------------
// Transit export RPC and format selection
// -----------------------------------------------------------------------------

function normalizeTransitScopes(
  scopes: TransitExportScope[],
): TransitExportScope[] {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    throw new Error("At least one transit export scope is required.");
  }

  if (!scopes.every(isTransitExportScope)) {
    throw new Error("One or more transit export scopes are invalid.");
  }

  const normalizedScopes = [...new Set(scopes)];

  if (
    normalizedScopes.includes("all_transit") &&
    normalizedScopes.length !== 1
  ) {
    throw new Error("All Transit Data cannot be combined with individual scopes.");
  }

  return normalizedScopes;
}

/**
 * Calls the service-role-only database RPC.
 *
 * The structural cast keeps this module compatible with projects whose
 * generated Supabase Database type has not yet been regenerated to include
 * admin_export_transit_data(text[]). Runtime behavior still uses the normal
 * Supabase client's rpc method and validates its untrusted response below.
 * The caller must pass the server-side service-role client.
 */
async function fetchTransitExportPayload(
  client: SupabaseClient,
  scopes: TransitExportScope[],
): Promise<TransitExportPayload> {
  const rpcClient = client as unknown as {
    rpc: (
      functionName: string,
      args: { p_scopes: TransitExportScope[] },
    ) => Promise<{
      data: unknown;
      error: unknown | null;
    }>;
  };

  const { data, error } = await rpcClient.rpc(
    "admin_export_transit_data",
    { p_scopes: scopes },
  );

  if (error) {
    throw error;
  }

  return parseTransitExportPayload(data);
}

function buildTransitCsvZip(
  payload: TransitExportPayload,
  exportedAt: Date,
): Buffer {
  const entries: ZipEntry[] = payload.included_tables.map((table) => {
    const records = payload.tables[table] ?? [];
    const grid = getTransitTableGrid(records);

    return {
      name: `${table}.csv`,
      data: generateCsvBuffer(grid.headers, grid.rows),
    };
  });

  const manifest = {
    system: "QRoute",
    module: "Transit Data Export",
    schemaVersion: payload.schema_version,
    exportedAt: payload.exported_at,
    requestedScopes: payload.requested_scopes,
    includedTables: payload.included_tables,
    recordCounts: payload.record_counts,
    totalRecordsAcrossDatasets: getTransitRecordCount(payload),
    notes: [
      "Each CSV file represents one database table.",
      "Nested JSON and JSONB values are serialized as JSON text.",
      "Original primary-key values and foreign-key values are preserved.",
      "This archive contains database metadata, not Supabase Storage binary files or auth.users accounts.",
    ],
  };

  entries.push({
    name: "manifest.json",
    data: Buffer.from(JSON.stringify(manifest, null, 2), "utf8"),
  });

  return createZipBuffer(entries, exportedAt);
}

/**
 * Exports transit datasets through public.admin_export_transit_data.
 *
 * The database RPC determines the dependency-aware table set. This function
 * does not apply UI pagination or status filters and does not query the
 * transit tables directly, so the RPC remains the single source of truth.
 */
export async function exportAdminRoutes(
  client: SupabaseClient,
  format: ExportFormat,
  scopes: TransitExportScope[] = ["all_transit"],
): Promise<ExportFileResult> {
  const normalizedScopes = normalizeTransitScopes(scopes);
  const payload = await fetchTransitExportPayload(client, normalizedScopes);

  // Confirm the database returned the same scopes that were requested.
  const requestedSet = new Set(normalizedScopes);
  const returnedSet = new Set(payload.requested_scopes);

  if (
    requestedSet.size !== returnedSet.size ||
    [...requestedSet].some((scope) => !returnedSet.has(scope))
  ) {
    throw new Error("Transit export scope metadata does not match the request.");
  }

  const exportedAt = new Date(payload.exported_at);
  const recordCount = getTransitRecordCount(payload);
  const scopeSlug =
    payload.requested_scopes.length === 1
      ? payload.requested_scopes[0]
      : "selected";

  const filenamePrefix = `qroute-transit-${scopeSlug}`;
  const timestamp = formatFileTimestamp(exportedAt);

  let buffer: Buffer;
  let contentType: string;
  let extension: string;

  if (format === "xlsx") {
    buffer = await generateTransitXlsxBuffer({ payload, exportedAt });
    contentType = TRANSIT_EXPORT_CONTENT_TYPES.xlsx;
    extension = "xlsx";
  } else if (format === "pdf") {
    buffer = generateTransitPdfBuffer({ payload, exportedAt });
    contentType = TRANSIT_EXPORT_CONTENT_TYPES.pdf;
    extension = "pdf";
  } else if (format === "csv") {
    if (payload.included_tables.length === 1) {
      const table = payload.included_tables[0];
      const records = payload.tables[table] ?? [];
      const grid = getTransitTableGrid(records);

      buffer = generateCsvBuffer(grid.headers, grid.rows);
      contentType = CONTENT_TYPES.csv;
      extension = "csv";
    } else {
      buffer = buildTransitCsvZip(payload, exportedAt);
      contentType = "application/zip";
      extension = "zip";
    }
  } else {
    // Runtime guard in case an untyped caller bypasses ExportFormat.
    throw new Error("Unsupported transit export format.");
  }

  return {
    buffer,
    contentType,
    filename: `${filenamePrefix}-${timestamp}.${extension}`,
    recordCount,
    exportedAt: payload.exported_at,
  };
}
