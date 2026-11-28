import { describe, expect, it } from 'vitest';
import { fitResult } from './boot-fit';

const boot = { openingWidth: 100, openingHeight: 70, narrowestWidth: 90, usableDepth: 80 };
const item = { width: 85, height: 60, depth: 75 };

describe('boot fit in the supplied orientation', () => {
  it('requires actual vehicle measurements and positive item dimensions', () => {
    expect(fitResult(item)).toContain('Awaiting');
    expect(fitResult(item, { ...boot, openingHeight: 0 })).toContain('Awaiting');
    for (const depth of [null, 0, -1, Infinity]) {
      expect(fitResult({ ...item, depth }, boot)).toContain('Enter all three');
    }
  });

  it('checks the opening, narrowest width and seats-up depth', () => {
    expect(fitResult(item, boot)).toContain('Within');
    expect(fitResult({ ...item, width: 90 }, boot)).toContain('No clearance');
    for (const smaller of [{ openingWidth: 80 }, { narrowestWidth: 84 }, { openingHeight: 59 }, { usableDepth: 74 }]) {
      expect(fitResult(item, { ...boot, ...smaller })).toContain('Exceeds');
    }
  });
});
