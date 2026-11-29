import type { Response } from "express";

import {
  AdminAuthSyncError,
  AdminForbiddenError,
  AdminInputError,
  AdminNotFoundError,
} from "../admin.ts";

import { writeAdminAuditLog } from "../adminAudit.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface VerifiedAdminContext {
  accessToken: string;
  adminUserId: string;
}

export function getRequestBody(
  value: unknown,
): Record<string, unknown> | null {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return null;
  }

  return value as Record<string, unknown>;
}

/**
 * Express route parameters can be typed as string | string[] depending
 * on the router's parameter configuration. These endpoints expect one
 * path segment, so reject arrays instead of guessing which value to use.
 */
export function getSingleRouteParam(value: unknown): string | null {
  return typeof value === "string" && value.length > 0
    ? value
    : null;
}

export function parseRouteId(value: unknown): number | null {
  const routeParam = getSingleRouteParam(value);

  if (routeParam === null) {
    return null;
  }

  const id = Number(routeParam);

  return Number.isSafeInteger(id) && id >= 1
    ? id
    : null;
}

export function parseUuid(value: unknown): string | null {
  const routeParam = getSingleRouteParam(value);

  return routeParam !== null && UUID_PATTERN.test(routeParam)
    ? routeParam
    : null;
}

export function sendAdminError(
  res: Response,
  error: unknown,
  message?: string,
): void {
  if (error instanceof AdminInputError) {
    res.status(400).json({
      success: false,
      message: error.message,
    });

    return;
  }

  if (error instanceof AdminNotFoundError) {
    res.status(404).json({
      success: false,
      message: error.message,
    });

    return;
  }

  if (error instanceof AdminForbiddenError) {
    res.status(403).json({
      success: false,
      message: error.message,
    });

    return;
  }

  if (error instanceof AdminAuthSyncError) {
    res.status(502).json({
      success: false,
      message: error.message,
      restrictionSaved: true,
    });

    return;
  }

  console.error(
    "[admin] Data request failed:",
    error,
  );

  res.status(500).json({
    success: false,
    message: message ?? "Unable to load admin data.",
  });
}

export function getAccessToken(
  res: Response,
): string | null {
  const accessToken = res.locals.accessToken;

  return (
    typeof accessToken === "string" && accessToken
      ? accessToken
      : null
  );
}

export function getAdminUserId(
  res: Response,
): string | null {
  const id = (
    res.locals.user as
      | { id?: unknown }
      | undefined
  )?.id;

  return (
    typeof id === "string" && id
      ? id
      : null
  );
}

export function getVerifiedAdminContext(
  res: Response,
): VerifiedAdminContext | null {
  const accessToken = getAccessToken(res);
  const adminUserId = getAdminUserId(res);

  if (!accessToken || !adminUserId) {
    res.status(401).json({
      success: false,
      message: "Authentication required.",
    });

    return null;
  }

  return {
    accessToken,
    adminUserId,
  };
}

/**
 * Best-effort audit helper for actions that do not write their audit
 * entry transactionally in a database RPC.
 */
export async function recordAdminAudit(
  input: Parameters<typeof writeAdminAuditLog>[0],
): Promise<void> {
  try {
    await writeAdminAuditLog(input);
  } catch (error) {
    console.error(
      "[admin] Audit log call failed:",
      error instanceof Error
        ? error.message
        : error,
    );
  }
}
