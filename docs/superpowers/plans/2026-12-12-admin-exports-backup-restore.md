# Admin Exports and Backup/Restore Implementation Plan

> **For agentic workers:** Implementing inline per `executing-plans` with TDD (`test-driven-development`) and `verification-before-completion`.

**Goal:** Add real database-backed PDF, CSV, and XLSX exports for User Management, Reports, and Route Management, plus checksum-verified JSON Backup and Restore in Admin Settings.

**Architecture:**
- Backend export engine (`server/adminExports.ts`) and Express router (`server/routes/adminExportRoutes.ts`) mounted under `/api/admin/exports` (protected by `requireAuth` + `requireAdmin`), generating RFC-4180 UTF-8 BOM CSV, styled ExcelJS XLSX (frozen header row, AutoFilter, column widths, borders, alignment, date formatting), and multi-page branded jsPDF-AutoTable PDF (QRoute header, export timestamp, footer, page numbers).
- Backend backup/restore engine (`server/adminBackup.ts`) and Express router (`server/routes/adminBackupRoutes.ts`) mounted at `/api/admin/backup` (with 25 MB JSON body parser scoped only to backup routes, protected by `requireAuth` + `requireAdmin`), producing canonical SHA-256 checksummed JSON snapshots of all core `public` tables, validating uploaded backups via timing-safe checksum comparison, and restoring in strict parent-to-child FK order while preserving existing `auth.users` accounts and protecting the active admin's role.
- Frontend API adapters (`src/lib/admin/exports.ts`, `src/lib/admin/backup.ts`) and reusable `AdminExportControls` component integrated into `user-management.tsx`, `reports.tsx`, and `route-management.tsx`, plus real Backup & Restore integration in `settings.tsx` without altering existing layouts, navigation, or unrelated modules.

**Tech Stack:** TypeScript, Express 5, Supabase JS (`@supabase/supabase-js`), `exceljs`, `jspdf`, `jspdf-autotable`, React 19, Vitest.

---

### Task 1: Backend Export Generators & Data Fetchers (`server/adminExports.ts`)
- Create `server/adminExports.ts` with:
  - `generateCsvBuffer(headers, rows)`: UTF-8 BOM, CRLF, RFC-4180 quoting, formula-injection neutralization for non-numeric leading `= + - @ \t \r`.
  - `generateXlsxBuffer({ moduleTitle, sheetName, exportedAt, columns, rows })`: `exceljs` workbook with styled `#102E4D` header row, white bold font, frozen row 1 (`ySplit: 1`), `autoFilter`, auto-computed column widths, borders, alignment, Excel date `numFmt` on `Date` cells, plus a `Summary` metadata sheet with QRoute branding and timestamp.
  - `generatePdfBuffer({ moduleTitle, exportedAt, columns, rows })`: `jspdf` + `jspdf-autotable` (A4 landscape), QRoute branded header banner, export date/time, total count, repeating table headers, alternating row shading, multi-page pagination, and `Page X of Y` footer on every page.
  - Database fetchers using `getAdminUsersPage` (paginating all pages with `status: "all"`), `community_reports` / `map_reports` (all statuses), and `routes` (all records including approved, pending, rejected, active, inactive, banned, archived).
- Test in `server/adminExports.test.ts` (all 9 combinations: 3 modules x 3 formats, verifying empty sets, multi-page PDF, valid XLSX parsed back via ExcelJS, CSV BOM/escaping, and inclusion of both approved and unapproved routes).

### Task 2: Backend Backup & Restore Engine (`server/adminBackup.ts`)
- Create `server/adminBackup.ts` with:
  - Canonical JSON SHA-256 checksum computation and `timingSafeEqual` verification.
  - `createAdminBackup(adminClient, actor)`: paginates all core `public` tables in dependency order, builds `QRouteBackupEnvelope` (`format: "qroute-backup"`, `version: 1`, `createdAt`, `createdBy`, `checksumAlgorithm: "sha256"`, `checksum`, `tables`, `metadata`), caches recent file safely in `os.tmpdir()/qroute-backups` for same-instance download/restore, and logs metadata via `writeAdminAuditLog`.
  - `validateBackupPayload(rawTextOrObject)`: rejects invalid JSON, wrong format/version, missing/unknown tables, invalid row types, or tampered checksums.
  - `restoreAdminBackup(adminClient, actorAdminId, payload)`: verifies integrity, loads existing `auth.users` IDs via `auth.admin.listUsers`, filters/nulls orphaned user references to preserve Auth accounts and FK integrity, protects `actorAdminId`'s `admin` role, restores tables in topological parent-to-child order (handling `GENERATED ALWAYS AS IDENTITY` tables safely), and logs audit event.
  - `listBackupHistory(adminClient)`: reads real backup/restore entries from `admin_audit_logs` (no dummy entries).
- Test in `server/adminBackup.test.ts` (checksum validation, tamper rejection, malformed file rejection, Auth-account preservation, admin self-role protection, FK parent-before-child restore order, identity-table handling).

### Task 3: Express Routes & Authorization (`server/routes/adminExportRoutes.ts`, `server/routes/adminBackupRoutes.ts`)
- Create `server/routes/adminExportRoutes.ts` (`GET /:module` for `users`, `reports`, `routes`, validating `format=pdf|csv|xlsx` and optional `scope=community|map` for reports, setting `Content-Type`, `Content-Disposition`, and `Cache-Control: no-store`).
- Create `server/routes/adminBackupRoutes.ts` (`GET /history`, `POST /`, `GET /:backupId/download`, `POST /validate`, `POST /restore`), guarded by `requireAuth` + `requireAdmin`, using scoped `express.json({ limit: "25mb" })` for validate/restore and sanitizing errors so no secrets leak.
- Mount in `server/index.ts` (`/api/admin/backup` before global 1MB `express.json`, and `/api/admin/exports` with `adminExportRoutes`).
- Test in `server/routes/adminExportBackupRoutes.test.ts` (401/403 RBAC checks, 400 validation checks, all 9 export endpoints, backup create/download/validate/restore endpoints).

### Task 4: Frontend API Clients & Export Controls (`src/lib/admin/exports.ts`, `src/lib/admin/backup.ts`, `src/components/admin/AdminExportControls.tsx`)
- Create `src/lib/admin/exports.ts`: authenticated blob download helper (`downloadAdminExport(expectedUserId, module, format, options)`), parsing `Content-Disposition` filename and triggering browser download cleanly.
- Create `src/lib/admin/backup.ts`: typed client functions for `getBackupHistory`, `createSystemBackup`, `downloadCachedBackup`, `validateSystemBackup`, `restoreSystemBackup`.
- Create `src/components/admin/AdminExportControls.tsx`: clean, QRoute-styled (`#102E4D` / `#EAF1F8`) `Export PDF`, `Export CSV`, `Export XLSX` button group with loading spinner and inline error notice.
- Unit test `src/lib/admin/exports.test.ts` and `src/lib/admin/backup.test.ts`.

### Task 5: Integrate into Admin Pages (`user-management.tsx`, `reports.tsx`, `route-management.tsx`, `settings.tsx`)
- Add `AdminExportControls` to:
  - `src/pages/admin/user-management/user-management.tsx` (in the `User Accounts` table header)
  - `src/pages/admin/reports/reports.tsx` (in the top summary bar, exporting `community` or `map` scope based on active tab)
  - `src/pages/admin/route-management/route-management.tsx` (in the `All Records` header for `isAdmin`)
- Update `src/pages/admin/settings/settings.tsx`:
  - Replace hardcoded `initialBackups` and `"September 16, 2026"` with real `getBackupHistory` state.
  - Wire `Back up now` to `createSystemBackup` (auto-downloading the `.json` file and updating timestamp + history).
  - Update upload picker to `.json` (`Verified JSON backup files (.json)`), validate via `validateSystemBackup`, show backup summary + overwrite warning in confirmation modal, and execute `restoreSystemBackup` on confirmation.

### Task 6: Verification
- Run all new and existing Vitest suites (noting any pre-existing unrelated failures/conflicts separately).
- Run `tsc --noEmit` on our new/modified server and client modules and inspect full `git diff`.
