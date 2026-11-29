import { describe, expect, it } from 'vitest';
import { fitVerdict } from './boot-fit';

const boot = { openingWidth: 100, openingHeight: 70, narrowestWidth: 90, usableDepth: 80 };
const item = { width: 85, height: 60, depth: 75 };

describe('will it fit', () => {
  it('asks for all three sizes before answering', () => {
    for (const depth of [null, 0, -1, Infinity]) {
      expect(fitVerdict({ ...item, depth }, boot).title).toContain('Enter all three');
    }
  });

  it('with dealer measurements: checks the opening, narrowest width and seats-up depth', () => {
    expect(fitVerdict(item, boot)).toMatchObject({ tone: 'yes', title: 'Yes, it should fit' });
    expect(fitVerdict({ ...item, width: 90 }, boot)).toMatchObject({ tone: 'maybe', title: 'It is a very tight fit' });
    for (const smaller of [{ openingWidth: 80 }, { narrowestWidth: 84 }, { openingHeight: 59 }, { usableDepth: 74 }]) {
      expect(fitVerdict(item, { ...boot, ...smaller }).tone).not.toBe('yes');
    }
    const tooBig = fitVerdict({ width: 120, height: 60, depth: 95 }, boot);
    expect(tooBig).toMatchObject({ tone: 'no', title: 'No, it is too big' });
    expect(tooBig.detail).toContain('30 cm too wide');
    expect(tooBig.detail).toContain('15 cm too deep');
  });

  it('with dealer measurements: says when the item only fits turned round', () => {
    const turned = fitVerdict({ width: 95, height: 60, depth: 70 }, { ...boot, usableDepth: 100 });
    expect(turned).toMatchObject({ tone: 'maybe', title: 'It fits if you turn it' });
    expect(turned.detail).toContain('70 cm wide');
  });

  it('ignores measurements that are not complete', () => {
    expect(fitVerdict(item, { ...boot, openingHeight: 0 }).title).toContain('not measured');
    expect(fitVerdict(item, { ...boot, openingHeight: 0 }, { seatsUp: 350 }).title).toBe('Not with the rear seats up');
  });

  it('without measurements: uses the boot volume, and never says a plain yes', () => {
    const volume = { seatsUp: 350, seatsDown: 1170 };
    expect(fitVerdict({ width: 335, height: 44666, depth: 44 }, undefined, volume)).toMatchObject({ tone: 'no', title: 'No, it will not fit' });
    expect(fitVerdict({ width: 100, height: 60, depth: 80 }, undefined, volume)).toMatchObject({ tone: 'maybe', title: 'Not with the rear seats up' });
    const small = fitVerdict({ width: 60, height: 40, depth: 50 }, undefined, volume);
    expect(small).toMatchObject({ tone: 'maybe', title: 'It may fit' });
    expect(small.detail).toContain('120 litres');
    expect(small.detail).toContain('350 litres');
    expect(fitVerdict({ width: 100, height: 60, depth: 80 }, undefined, { seatsUp: 350 }).title).toBe('Not with the rear seats up');
    expect(fitVerdict({ width: 335, height: 44666, depth: 44 }, undefined, { seatsUp: 350 }).tone).toBe('no');
  });

  it('with nothing known about the boot: offers to measure', () => {
    expect(fitVerdict(item)).toMatchObject({ tone: 'info', title: 'We have not measured this boot yet' });
  });
});
