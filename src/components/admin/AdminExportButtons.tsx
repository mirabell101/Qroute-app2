
import { useState } from "react";
import {
  Download,
  X,
  ChevronDown,
} from "lucide-react";

import {
  downloadAdminExport,
  type AdminExportFormat,
  type AdminExportModule,
  type AdminReportExportScope,
  type AdminTransitExportScope,
} from "@/lib/adminApi";

interface AdminExportButtonsProps {
  adminUserId?: string;
  module: AdminExportModule;
  reportScope?: AdminReportExportScope;
  onError?: (message: string) => void;
  onSuccess?: (message: string) => void;
}

const FORMATS: {
  format: AdminExportFormat;
  label: string;
}[] = [
  { format: "pdf", label: "PDF" },
  { format: "csv", label: "CSV" },
  { format: "xlsx", label: "XLSX" },
];

const TRANSIT_SCOPES: {
  scope: AdminTransitExportScope;
  label: string;
  description: string;
}[] = [
  {
    scope: "all_transit",
    label: "All Transit Data",
    description: "Complete export of all supported transit datasets.",
  },
  {
    scope: "routes",
    label: "Routes",
    description: "Routes, ordered route locations and their dependencies.",
  },
  {
    scope: "stops",
    label: "Stops",
    description: "All road stops and train stations.",
  },
  {
    scope: "terminals",
    label: "Terminals",
    description: "All standalone terminal records.",
  },
  {
    scope: "transport_types",
    label: "Transport Types",
    description: "Transport types and their variants.",
  },
  {
    scope: "map_images",
    label: "Map Images",
    description: "Image metadata and associated transit references.",
  },
  {
    scope: "route_change_history",
    label: "Route Change History",
    description:
      "Route proposals, submitted points, grouping and conversion history.",
  },
];

function getReportScopeLabel(
  scope: AdminReportExportScope,
): string {
  return scope === "map"
    ? "Map Reports"
    : "Community Reports";
}

export default function AdminExportButtons({
  adminUserId,
  module,
  reportScope,
  onError,
  onSuccess,
}: AdminExportButtonsProps) {
  const [exportingFormat, setExportingFormat] =
    useState<AdminExportFormat | null>(null);

  const [showTransitPopup, setShowTransitPopup] =
    useState(false);

  const [selectedTransitScopes, setSelectedTransitScopes] =
    useState<AdminTransitExportScope[]>(["all_transit"]);

  const [selectedTransitFormat, setSelectedTransitFormat] =
    useState<AdminExportFormat>("xlsx");

  // Reports default to Community Reports when no scope is supplied.
  // The Reports page supplies the active tab explicitly.
  const effectiveReportScope: AdminReportExportScope =
    reportScope ?? "community";

  const reportScopeLabel = getReportScopeLabel(
    effectiveReportScope,
  );

  const exportTargetLabel =
    module === "reports"
      ? reportScopeLabel
      : module === "users"
        ? "User Management"
        : "Transit Data";

  async function handleExport(
    format: AdminExportFormat,
    scopes?: AdminTransitExportScope[],
  ) {
    if (!adminUserId || exportingFormat !== null) {
      return;
    }

    setExportingFormat(format);

    try {
      const filename = await downloadAdminExport(
        adminUserId,
        module,
        format,
        {
          // Always pass the exact selected Reports tab.
          // This avoids accidentally falling back to Community
          // Reports when Map Reports is active.
          scope:
            module === "reports"
              ? effectiveReportScope
              : reportScope,

          // Transit scopes are only meaningful for Route Management.
          scopes:
            module === "routes"
              ? scopes
              : undefined,
        },
      );

      onSuccess?.(`Exported ${filename}`);

      if (module === "routes") {
        setShowTransitPopup(false);
      }
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to export data.";

      onError?.(message);
    } finally {
      setExportingFormat(null);
    }
  }

  function toggleTransitScope(
    scope: AdminTransitExportScope,
    checked: boolean,
  ) {
    setSelectedTransitScopes((current) => {
      if (scope === "all_transit") {
        return checked ? ["all_transit"] : [];
      }

      if (checked) {
        return [
          ...current.filter(
            (item) => item !== "all_transit",
          ),
          scope,
        ];
      }

      return current.filter(
        (item) => item !== scope,
      );
    });
  }

  // ---------------------------------------------------------------------------
  // Route Management: scope-based transit export popup
  // ---------------------------------------------------------------------------

  if (module === "routes") {
    const isExporting = exportingFormat !== null;

    return (
      <div className="relative">
        <button
          type="button"
          disabled={!adminUserId || isExporting}
          onClick={() =>
            setShowTransitPopup((current) => !current)
          }
          aria-expanded={showTransitPopup}
          aria-haspopup="dialog"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Download size={14} />

          Export Transit Data

          <ChevronDown
            size={14}
            className={`transition-transform ${
              showTransitPopup ? "rotate-180" : ""
            }`}
          />
        </button>

        {showTransitPopup && (
          <div
            role="dialog"
            aria-label="Export transit data"
            className="absolute right-0 top-full z-50 mt-2 w-[min(92vw,30rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-xl sm:p-5"
          >
            {/* Popup header */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Export Transit Data
                </h3>

                <p className="mt-1 text-xs text-slate-500">
                  Choose the datasets to include in your export.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowTransitPopup(false)}
                disabled={isExporting}
                aria-label="Close export popup"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X size={17} />
              </button>
            </div>

            {/* Scope selection */}
            <div className="mt-5">
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Export scope
                </h4>

                <span className="text-[11px] text-slate-400">
                  {selectedTransitScopes.includes("all_transit")
                    ? "Complete export"
                    : `${selectedTransitScopes.length} selected`}
                </span>
              </div>

              <div className="space-y-1">
                {TRANSIT_SCOPES.map((item) => {
                  const checked =
                    selectedTransitScopes.includes(item.scope);

                  return (
                    <label
                      key={item.scope}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${
                        checked
                          ? "border-[#9AB8D5] bg-[#F1F6FB]"
                          : "border-transparent hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isExporting}
                        onChange={(event) =>
                          toggleTransitScope(
                            item.scope,
                            event.currentTarget.checked,
                          )
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#102E4D]"
                      />

                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-slate-800">
                          {item.label}
                        </span>

                        <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">
                          {item.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Format selection */}
            <div className="mt-5 border-t border-slate-100 pt-4">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                File format
              </h4>

              <div className="grid grid-cols-3 gap-2">
                {FORMATS.map(({ format, label }) => {
                  const selected =
                    selectedTransitFormat === format;

                  const transitLabel =
                    format === "csv"
                      ? "CSV / ZIP"
                      : label;

                  return (
                    <button
                      key={format}
                      type="button"
                      disabled={isExporting}
                      aria-pressed={selected}
                      onClick={() =>
                        setSelectedTransitFormat(format)
                      }
                      className={`rounded-lg border px-2 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${
                        selected
                          ? "border-[#102E4D] bg-[#102E4D] text-white"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {transitLabel}
                    </button>
                  );
                })}
              </div>

              <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
                CSV exports containing multiple datasets are
                packaged into a ZIP archive. A single-dataset
                export is downloaded as a CSV file.
              </p>
            </div>

            {/* Actions */}
            <div className="mt-5 flex items-center justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setShowTransitPopup(false)}
                className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="button"
                disabled={
                  !adminUserId ||
                  isExporting ||
                  selectedTransitScopes.length === 0
                }
                onClick={() =>
                  void handleExport(
                    selectedTransitFormat,
                    selectedTransitScopes,
                  )
                }
                className="inline-flex items-center gap-2 rounded-lg bg-[#102E4D] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#19476D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download size={13} />

                {isExporting
                  ? `Exporting ${selectedTransitFormat.toUpperCase()}...`
                  : "Generate Export"}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Users and Reports: PDF, CSV and XLSX buttons
  // ---------------------------------------------------------------------------

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label={`Export ${exportTargetLabel} data`}
    >
      {FORMATS.map(({ format, label }) => {
        const isExporting = exportingFormat === format;

        const buttonLabel =
          format === "csv"
            ? "CSV"
            : label;

        return (
          <button
            key={format}
            type="button"
            disabled={!adminUserId || exportingFormat !== null}
            onClick={() => void handleExport(format)}
            title={`Export ${exportTargetLabel} as ${buttonLabel}`}
            aria-label={`Export ${exportTargetLabel} as ${buttonLabel}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download
              size={14}
              className="text-slate-500"
            />

            <span>
              {isExporting
                ? `Exporting ${buttonLabel}...`
                : buttonLabel}
            </span>
          </button>
        );
      })}
    </div>
  );
}
