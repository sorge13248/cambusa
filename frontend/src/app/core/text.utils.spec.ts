import { describe, it, expect } from 'vitest';
import { normalizeForSearch } from './text.utils.js';

describe('normalizeForSearch', () => {
  it('returns empty string for null, undefined, or empty input', () => {
    expect(normalizeForSearch(null)).toBe('');
    expect(normalizeForSearch(undefined)).toBe('');
    expect(normalizeForSearch('')).toBe('');
  });

  it('folds Italian and European accents and lowercases text', () => {
    expect(normalizeForSearch('Purè fatto in casa')).toBe('pure fatto in casa');
    expect(normalizeForSearch('Caffè espresso')).toBe('caffe espresso');
    expect(normalizeForSearch('ÀÈÉÌÒÙ àèéìòù')).toBe('aeeiou aeeiou');
    expect(normalizeForSearch('Crème brûlée')).toBe('creme brulee');
    expect(normalizeForSearch('Jalapeño & Müller')).toBe('jalapeno & muller');
  });

  it('preserves plain ASCII text in lowercase', () => {
    expect(normalizeForSearch('Pasta Barilla 500g')).toBe('pasta barilla 500g');
  });
});
