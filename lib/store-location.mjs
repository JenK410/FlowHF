/** Parse a required location coordinate without allowing missing or blank input
 * to coerce to zero. Zero itself remains a valid explicit coordinate.
 * @param {string | null | undefined} value
 * @param {'latitude' | 'longitude'} kind
 */
export function parseLocationCoordinate(value, kind) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`A valid ${kind} is required.`);
  }
  const coordinate = Number(value);
  const maximum = kind === 'latitude' ? 90 : 180;
  if (!Number.isFinite(coordinate) || Math.abs(coordinate) > maximum) {
    throw new Error(`A valid ${kind} is required.`);
  }
  return coordinate;
}

/** @param {unknown} value @param {'latitude' | 'longitude'} kind */
export function validateProviderCoordinate(value, kind) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  return Math.abs(value) <= (kind === 'latitude' ? 90 : 180);
}
