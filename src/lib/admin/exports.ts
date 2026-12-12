
import { API_BASE_URL } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { AdminApiError } from "./errors";

export type AdminExportFormat = "pdf" | "csv" | "xlsx";

export type AdminExportModule = "users" | "reports" | "routes";

export type AdminReportExportScope = "community" | "map";

export type AdminTransitExportScope =
  | "all_transit"
  | "routes"
  | "stops"
  | "terminals"
  | "transport_types"
  | "map_images"
  | "route_change_history";

function extractFilename(
  header: string | null,
  fallback: string,
): string {
  if (!header) return fallback;

  const match = /filename="?([^";]+)"?/i.exec(header);

  return match?.[1]?.trim() || fallback;
}

export function triggerBlobDownload(
  blob: Blob,
  filename: string,
): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = filename;

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadAdminExport(
  expectedUserId: string,
  module: AdminExportModule,
  format: AdminExportFormat,
  options?: {
    scope?: AdminReportExportScope;
    scopes?: AdminTransitExportScope[];
  },
): Promise<string> {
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

  const params = new URLSearchParams({ format });

  if (module === "reports" && options?.scope) {
    params.set("scope", options.scope);
  }

  if (module === "routes") {
    const scopes =
      options?.scopes && options.scopes.length > 0
        ? [...new Set(options.scopes)]
        : ["all_transit"];

    if (
      scopes.includes("all_transit") &&
      scopes.length > 1
    ) {
      throw new Error(
        "All Transit Data cannot be combined with individual scopes.",
      );
    }

    // Repeated query parameters support multiple selected scopes:
    // ?format=xlsx&scope=routes&scope=stops
    for (const scope of scopes) {
      params.append("scope", scope);
    }
  }

  const response = await fetch(
    `${API_BASE_URL}/api/admin/exports/${module}?${params.toString()}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
      cache: "no-store",
    },
  );

  if (!response.ok) {
    let message = `Export failed (HTTP ${response.status}).`;

    try {
      const payload = (await response.json()) as {
        message?: unknown;
      };

      if (typeof payload?.message === "string") {
        message = payload.message;
      }
    } catch {
      // Ignore non-JSON error bodies.
    }

    throw new AdminApiError(message, response.status);
  }

  const blob = await response.blob();

  const fallbackName = `qroute-${module}.${format}`;

  const filename = extractFilename(
    response.headers.get("Content-Disposition"),
    fallbackName,
  );

  triggerBlobDownload(blob, filename);

  return filename;
}
