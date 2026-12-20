import { describe, expect, it } from 'vitest';
import { emptyDailyLog } from '../domain/types';
import { parsePeriodCalendarExports } from './periodCalendarImport';
import { createPeriodCalendarExport } from './periodCalendarExport';

describe('period calendar export', () => {
  it('creates a file accepted by the period calendar importer', () => {
    const firstStart = { ...emptyDailyLog('2026-10-01'), isPeriodStart: true, bleedingLevel: 'heavy' as const };
    const firstEnd = { ...emptyDailyLog('2026-10-03'), bleedingLevel: 'light' as const };
    const secondStart = { ...emptyDailyLog('2026-11-02'), isPeriodStart: true, bleedingLevel: 'medium' as const };
    const secondEnd = { ...emptyDailyLog('2026-11-04'), bleedingLevel: 'spotting' as const };

    const exported = createPeriodCalendarExport([firstStart, firstEnd, secondStart, secondEnd], []);

    expect(exported).toEqual({
      cycleList: [
        { cycleStartDate: 20261001, cycleEndDate: 20261003 },
        { cycleStartDate: 20261102, cycleEndDate: 20261104 },
      ],
      entryList: [
        { entrydatekey: 20261001, pStartedToday: 1, pEndedToday: 0 },
        { entrydatekey: 20261003, pStartedToday: 0, pEndedToday: 1 },
        { entrydatekey: 20261102, pStartedToday: 1, pEndedToday: 0 },
        { entrydatekey: 20261104, pStartedToday: 0, pEndedToday: 1 },
      ],
      averagePLength: 3,
    });
    expect(parsePeriodCalendarExports([exported])).toMatchObject({
      periods: [
        { startDate: '2026-10-01', endDate: '2026-10-03' },
        { startDate: '2026-11-02', endDate: '2026-11-04' },
      ],
      averagePeriodDays: 3,
    });
  });
});
