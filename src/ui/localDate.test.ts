import { describe, expect, it } from 'vitest';
import { localDateKey } from './localDate';

describe('localDateKey', () => {
  it('uses the displayed calendar day at local midnight in winter and summer', () => {
    expect(localDateKey(new Date(2025, 0, 1))).toBe('2025-01-01');
    expect(localDateKey(new Date(2025, 6, 15))).toBe('2025-07-15');
  });

  it('preserves local days across daylight saving and year boundaries', () => {
    const date = new Date(2025, 2, 30);
    date.setDate(date.getDate() + 1);
    expect(localDateKey(date)).toBe('2025-03-31');
    date.setDate(date.getDate() + 1);
    expect(localDateKey(date)).toBe('2025-04-01');
    expect(localDateKey(new Date(2025, 11, 31, 23, 59))).toBe('2025-12-31');
  });

  it('preserves the local date at noon when navigating', () => {
    expect(localDateKey(new Date(2025, 0, 1, 12))).toBe('2025-01-01');
  });
});
