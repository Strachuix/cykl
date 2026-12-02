import { describe, expect, it } from 'vitest';
import { hasNewCycleStart } from './automaticBackup';

describe('automatic cycle backups', () => {
  it('creates a snapshot for the first cycle or a newly started latest cycle', () => {
    expect(hasNewCycleStart([], [{ startDate: '2026-01-01' }])).toBe(true);
    expect(hasNewCycleStart(
      [{ startDate: '2026-01-01' }],
      [{ startDate: '2026-01-01' }, { startDate: '2026-02-01' }],
    )).toBe(true);
  });

  it('does not create another snapshot when an existing cycle is edited or older history is added', () => {
    const previous = [{ startDate: '2026-02-01' }];
    expect(hasNewCycleStart(previous, [{ startDate: '2026-01-01' }, { startDate: '2026-02-01' }])).toBe(false);
    expect(hasNewCycleStart(previous, [])).toBe(false);
  });
});
