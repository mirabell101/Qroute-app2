export function isPlainRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export function isNullableDatabaseString(
  value: unknown,
): value is string | null {
  return value === null || typeof value === "string";
}

export function isNullableFiniteNumber(
  value: unknown,
): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

export function isValidDateString(value: string): boolean {
  return Number.isFinite(new Date(value).getTime());
}

/**
 * PostgREST can type a many-to-one relation as either an object or an array
 * when its generated relationship metadata is incomplete. Normalize the
 * actual payload and reject unexpected multiple related rows.
 */
export function getSingleRelatedRecord(
  value: unknown,
  fieldLabel: string,
): Record<string, unknown> | null {
  if (value === null || value === undefined) {
    return null;
  }

  let relatedValue: unknown = value;

  if (Array.isArray(relatedValue)) {
    if (relatedValue.length === 0) {
      return null;
    }

    if (relatedValue.length !== 1) {
      throw new Error(
        `${fieldLabel} returned more than one related record.`,
      );
    }

    relatedValue = relatedValue[0];
  }

  if (!isPlainRecord(relatedValue)) {
    throw new Error(`${fieldLabel} returned an invalid related record.`);
  }

  return relatedValue;
}
