import { describe, it, expect } from 'vitest';
import { parseLabels, labelsText, MAX_LABELS } from './labels.js';

describe('parseLabels', () => {
  it('splits on commas, trims, collapses spaces and drops duplicates ignoring case', () => {
    expect(parseLabels(' frontend ,customer   reported, FRONTEND,, ')).toEqual(['frontend', 'customer reported']);
  });
  it('caps the count and the length', () => {
    expect(parseLabels(Array.from({ length: 30 }, (_, i) => `l${i}`).join(','))).toHaveLength(MAX_LABELS);
    expect(parseLabels('x'.repeat(50))[0]).toHaveLength(40);
  });
  it('round-trips through labelsText', () => {
    expect(parseLabels(labelsText(['a b', 'c']))).toEqual(['a b', 'c']);
    expect(parseLabels('')).toEqual([]);
  });
});
