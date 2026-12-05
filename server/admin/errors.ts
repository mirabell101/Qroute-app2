export class AdminInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminInputError";
  }
}

export class AdminNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminNotFoundError";
  }
}

export class AdminForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminForbiddenError";
  }
}

/** The database restriction committed, but its Supabase Auth sync failed. */
export class AdminAuthSyncError extends Error {
  readonly restrictionSaved = true;

  constructor(message: string) {
    super(message);
    this.name = "AdminAuthSyncError";
  }
}

export function throwAdminRpcError(error: {
  code?: string;
  message?: string;
}): never {
  const message = error.message || "The administrative operation failed.";

  if (error.code === "P0002") {
    throw new AdminNotFoundError(message);
  }

  if (error.code === "42501") {
    throw new AdminForbiddenError(message);
  }

  if (error.code === "22023" || error.code === "P0001") {
    throw new AdminInputError(message);
  }

  throw new Error(message);
}
