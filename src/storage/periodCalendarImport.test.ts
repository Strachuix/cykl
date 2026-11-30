import { describe, expect, it } from 'vitest';
import { buildBleedingProfileLogs, parsePeriodCalendarExports } from './periodCalendarImport';

describe('period calendar import', () => {
  it('combines cycle and daily-entry files and reads compact date keys', () => {
    const result = parsePeriodCalendarExports([
      {
        cycleList: [
          { cycleStartDate: 20261101, cycleEndDate: 20261105 },
          { cycleStartDate: 20261001, cycleEndDate: 20261005 },
        ],
      },
      {
        entryList: [
          { entrydatekey: 20261101, pStartedToday: 1 },
          { entrydatekey: 20261105, pEndedToday: 1 },
          { entrydatekey: 20261001, pStartedToday: 1 },
          { entrydatekey: 20261005, pEndedToday: 1 },
        ],
      },
      { averagePLength: 4 },
    ]);

    expect(result.periods).toEqual([
      { startDate: '2026-10-01', endDate: '2026-10-05' },
      { startDate: '2026-11-01', endDate: '2026-11-05' },
    ]);
    expect(result.averagePeriodDays).toBe(5);
  });

  it('builds the selected three-phase profile for every imported period', () => {
    const periods = parsePeriodCalendarExports([{
      entryList: [
        { entrydatekey: 20260101, pStartedToday: 1 },
        { entrydatekey: 20260201, pStartedToday: 1 },
      ],
    }]).periods;
    const logs = buildBleedingProfileLogs(periods, {
      startDays: 2, startLevel: 'heavy',
      middleDays: 2, middleLevel: 'medium',
      endDays: 1, endLevel: 'spotting',
    });

    expect(logs).toHaveLength(10);
    expect(logs.slice(0, 5).map((log) => [log.logDate, log.bleedingLevel, log.isPeriodStart])).toEqual([
      ['2026-01-01', 'heavy', true],
      ['2026-01-02', 'heavy', false],
      ['2026-01-03', 'medium', false],
      ['2026-01-04', 'medium', false],
      ['2026-01-05', 'spotting', false],
    ]);
    expect(logs[5]?.isPeriodStart).toBe(true);
  });

  it('rejects a profile that overlaps the next recorded period', () => {
    const periods = [
      { startDate: '2026-01-01', endDate: '2026-01-05' },
      { startDate: '2026-01-04', endDate: '2026-01-08' },
    ];

    expect(() => buildBleedingProfileLogs(periods, {
      startDays: 2, startLevel: 'heavy',
      middleDays: 2, middleLevel: 'medium',
      endDays: 1, endLevel: 'light',
    })).toThrow(/nachodzi na kolejny początek/);
  });

  it('marks the first day as Day 1 when the starting phase is empty', () => {
    const logs = buildBleedingProfileLogs([
      { startDate: '2026-01-01', endDate: '2026-01-05' },
    ], {
      startDays: 0, startLevel: 'heavy',
      middleDays: 2, middleLevel: 'medium',
      endDays: 1, endLevel: 'light',
    });

    expect(logs[0]).toMatchObject({
      logDate: '2026-01-01',
      bleedingLevel: 'medium',
      isPeriodStart: true,
    });
  });
});
