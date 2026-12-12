import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { SupabaseClient } from "@supabase/supabase-js";

import { getAdminMapReports } from "./admin/mapReports.ts";
import { getAdminUsersPage } from "./admin/users.ts";
import {
  getSingleRelatedRecord,
  isNullableDatabaseString,
  isNullableFiniteNumber,
  isPlainRecord,
} from "./admin/helpers.ts";
import type { AdminRouteRecord, AdminUserRecord } from "./admin/types.ts";

export type ExportFormat = "pdf" | "csv" | "xlsx";
export type ExportModule = "users" | "reports" | "routes";
export type ReportExportScope = "community" | "map";

export interface ExportColumnSpec {
  header: string;
  width?: number;
  pdfWidth?: number;
  align?: "left" | "center" | "right";
  isDate?: boolean;
}

export type ExportCellValue = string | number | boolean | Date | null | undefined;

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
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }) + " UTC";
}

function parseDateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function sanitizeFormulaPrefix(text: string): string {
  if (text.length === 0) return text;
  const first = text[0];
  if (first === "=" || first === "+" || first === "@" || first === "\t" || first === "\r") {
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
  // UTF-8 BOM ensures Microsoft Excel renders accented and non-ASCII characters cleanly.
  return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(csvBody, "utf8")]);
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

  // Summary worksheet with QRoute branding and export metadata
  const summarySheet = workbook.addWorksheet("Summary");
  summarySheet.columns = [
    { width: 24 },
    { width: 48 },
  ];

  const titleRow = summarySheet.addRow(["QRoute Administration System", moduleTitle]);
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
    ["Module", moduleTitle],
    ["Exported At (UTC)", exportedAt],
    ["Total Records", rows.length],
  ];

  for (const [label, value] of metaRows) {
    const row = summarySheet.addRow([label, value]);
    row.height = 22;
    const labelCell = row.getCell(1);
    const valCell = row.getCell(2);
    labelCell.font = { bold: true, color: { argb: `FF${QROUTE_NAVY_HEX}` }, size: 10 };
    labelCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF1F8" } };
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

  // Primary data worksheet: Row 1 is frozen and filterable for Excel usability.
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

  dataSheet.columns = columns.map((col, idx) => ({
    header: col.header,
    key: `col_${idx}`,
    width: computedWidths[idx],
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
    const normalizedValues = sourceRow.map((val, colIndex) => {
      const col = columns[colIndex];
      if (col?.isDate) {
        if (val instanceof Date && !Number.isNaN(val.getTime())) {
          return val;
        }
        return "—";
      }
      if (val === null || val === undefined || val === "") {
        return "—";
      }
      if (typeof val === "boolean") {
        return val ? "Yes" : "No";
      }
      return val;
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

  const columnStyles: Record<number, { halign?: "left" | "center" | "right"; cellWidth?: number | "auto" | "wrap" }> = {};
  columns.forEach((col, index) => {
    columnStyles[index] = {
      halign: col.align ?? "left",
    };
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
    alternateRowStyles: {
      fillColor: QROUTE_ALT_ROW_RGB,
    },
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
  const { moduleTitle, sheetName, filenamePrefix, format, columns, rows } = options;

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
  if (user.isBanned) labels.push(user.isPermanentBan ? "Permanently Banned" : "Banned");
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
    const mapReports = await getAdminMapReports(client);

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
      { header: "Created At", width: 22, pdfWidth: 80, align: "center", isDate: true },
    ];

    const rows = mapReports.map((report) => {
      const snapshotName =
        typeof report.targetSnapshot?.name === "string" && report.targetSnapshot.name.trim()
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

type ExportRouteRow = AdminRouteRecord & { created_at?: string | null };

function parseExportRouteRecord(raw: unknown): ExportRouteRow {
  if (!isPlainRecord(raw)) {
    throw new Error("Admin route query returned an invalid record.");
  }

  const id = Number(raw.id);
  const transportTypeId = Number(raw.transport_type_id);
  if (
    !Number.isSafeInteger(id) ||
    !Number.isSafeInteger(transportTypeId) ||
    typeof raw.name !== "string" ||
    typeof raw.is_active !== "boolean" ||
    typeof raw.is_approved !== "boolean" ||
    typeof raw.is_banned !== "boolean" ||
    typeof raw.is_deleted !== "boolean" ||
    (raw.moderation_status !== "pending" &&
      raw.moderation_status !== "approved" &&
      raw.moderation_status !== "rejected") ||
    !isNullableDatabaseString(raw.moderation_note) ||
    !Array.isArray(raw.route_stops)
  ) {
    throw new Error("Admin route query returned a malformed route record.");
  }

  const transportTypes = getSingleRelatedRecord(raw.transport_types, "Route transport_types");
  const transportVariants = getSingleRelatedRecord(raw.transport_variants, "Route transport_variants");

  const routeStops = raw.route_stops
    .map((stopRaw: unknown) => {
      if (!isPlainRecord(stopRaw)) {
        throw new Error("Route stop entry is invalid.");
      }
      const terminalRel = getSingleRelatedRecord(stopRaw.terminals, "Route stop terminal");
      const stopRel = getSingleRelatedRecord(stopRaw.stops, "Route stop point");
      return {
        id: Number(stopRaw.id),
        route_id: Number(stopRaw.route_id),
        stop_order: Number(stopRaw.stop_order),
        terminal_id: typeof stopRaw.terminal_id === "number" ? stopRaw.terminal_id : null,
        stop_id: typeof stopRaw.stop_id === "number" ? stopRaw.stop_id : null,
        terminals: terminalRel
          ? {
              id: Number(terminalRel.id),
              name: String(terminalRel.name ?? ""),
              latitude: isNullableFiniteNumber(terminalRel.latitude) ? Number(terminalRel.latitude) : 0,
              longitude: isNullableFiniteNumber(terminalRel.longitude) ? Number(terminalRel.longitude) : 0,
              is_approved: Boolean(terminalRel.is_approved),
              moderation_status:
                (terminalRel.moderation_status as "pending" | "approved" | "rejected") ?? "pending",
            }
          : null,
        stops: stopRel
          ? {
              id: Number(stopRel.id),
              name: String(stopRel.name ?? ""),
              description: isNullableDatabaseString(stopRel.description) ? stopRel.description : null,
              stop_type:
                stopRel.stop_type === "train_station" ? ("train_station" as const) : ("road_stop" as const),
              latitude: isNullableFiniteNumber(stopRel.latitude) ? Number(stopRel.latitude) : 0,
              longitude: isNullableFiniteNumber(stopRel.longitude) ? Number(stopRel.longitude) : 0,
              is_approved: Boolean(stopRel.is_approved),
              moderation_status:
                (stopRel.moderation_status as "pending" | "approved" | "rejected") ?? "pending",
            }
          : null,
      };
    })
    .sort((left, right) => left.stop_order - right.stop_order);

  return {
    id,
    name: raw.name,
    transport_type_id: transportTypeId,
    is_active: raw.is_active,
    is_approved: raw.is_approved,
    is_banned: raw.is_banned,
    is_deleted: raw.is_deleted,
    moderation_status: raw.moderation_status,
    moderation_note: raw.moderation_note,
    created_at: isNullableDatabaseString(raw.created_at) ? raw.created_at : null,
    transport_types: transportTypes
      ? {
          name: String(transportTypes.name ?? "Unavailable"),
          color: String(transportTypes.color ?? "#102E4D"),
        }
      : null,
    transport_variants: transportVariants
      ? {
          id: Number(transportVariants.id),
          code: String(transportVariants.code ?? ""),
          name: String(transportVariants.name ?? ""),
          fare_model: transportVariants.fare_model === "matrix" ? "matrix" : "distance",
        }
      : null,
    route_stops: routeStops,
  };
}

function getRouteOperationalStatus(route: ExportRouteRow): string {
  if (route.is_deleted) return "Archived";
  if (route.is_banned) return "Banned";
  if (route.moderation_status === "pending") return "Pending";
  if (route.moderation_status === "rejected") return "Rejected";
  if (!route.is_active) return "Inactive";
  return "Active";
}

function formatModerationStatus(status: ExportRouteRow["moderation_status"]): string {
  return status[0].toUpperCase() + status.slice(1);
}

export async function exportAdminRoutes(
  client: SupabaseClient,
  format: ExportFormat,
): Promise<ExportFileResult> {
  const allRoutes: ExportRouteRow[] = [];

  for (let offset = 0; ; offset += DB_PAGE_SIZE) {
    // Deliberately fetches ALL routes (approved, pending, rejected, active, inactive, banned, archived).
    const { data, error } = await client
      .from("routes")
      .select(
        `
        id,
        name,
        transport_type_id,
        is_active,
        is_approved,
        is_banned,
        is_deleted,
        moderation_status,
        moderation_note,
        created_at,
        transport_types ( name, color ),
        transport_variants ( id, code, name, fare_model ),
        route_stops (
          id,
          route_id,
          stop_order,
          terminal_id,
          stop_id,
          terminals ( id, name, latitude, longitude, is_approved, moderation_status ),
          stops ( id, name, description, stop_type, latitude, longitude, is_approved, moderation_status )
        )
      `,
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .order("stop_order", {
        ascending: true,
        referencedTable: "route_stops",
      })
      .range(offset, offset + DB_PAGE_SIZE - 1);

    if (error) throw error;
    const rawRows: unknown = data;
    if (!Array.isArray(rawRows)) {
      throw new Error("Admin route query returned incomplete database results.");
    }

    for (const rawRow of rawRows) {
      allRoutes.push(parseExportRouteRecord(rawRow));
    }

    if (rawRows.length < DB_PAGE_SIZE) break;
  }

  const columns: ExportColumnSpec[] = [
    { header: "Route ID", width: 12, pdfWidth: 42, align: "center" },
    { header: "Route Name", width: 32, pdfWidth: 120, align: "left" },
    { header: "Transport Type", width: 18, pdfWidth: 68, align: "center" },
    { header: "Variant", width: 22, pdfWidth: 74, align: "left" },
    { header: "Moderation", width: 14, pdfWidth: 58, align: "center" },
    { header: "Approved", width: 12, pdfWidth: 48, align: "center" },
    { header: "Status", width: 14, pdfWidth: 52, align: "center" },
    { header: "Active", width: 10, pdfWidth: 42, align: "center" },
    { header: "Stops", width: 10, pdfWidth: 38, align: "center" },
    { header: "Ordered Sequence", width: 46, pdfWidth: 158, align: "left" },
    { header: "Created At", width: 22, pdfWidth: 80, align: "center", isDate: true },
  ];

  const rows = allRoutes.map((route) => {
    const sequence = route.route_stops
      .map((stop) => stop.terminals?.name ?? stop.stops?.name ?? `Point #${stop.terminal_id ?? stop.stop_id ?? stop.id}`)
      .filter(Boolean)
      .join(" -> ");

    return [
      route.id,
      route.name,
      route.transport_types?.name ?? "Unavailable",
      route.transport_variants?.name ?? "—",
      formatModerationStatus(route.moderation_status),
      route.is_approved,
      getRouteOperationalStatus(route),
      route.is_active,
      route.route_stops.length,
      sequence || "No stops recorded",
      parseDateOrNull(route.created_at),
    ];
  });

  return buildFormattedExport({
    moduleTitle: "Route Management Export (All Routes)",
    sheetName: "Routes",
    filenamePrefix: "qroute-routes",
    format,
    columns,
    rows,
  });
}
