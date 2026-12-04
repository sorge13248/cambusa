/**
 * Normalizes text for case- and accent-insensitive search matching.
 * Decomposes Unicode characters (NFD), strips combining diacritical marks,
 * and converts to lowercase.
 */
export function normalizeForSearch(value: string | null | undefined): string {
  if (!value) {
    return '';
  }
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}
