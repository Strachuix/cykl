import type { Cycle, DailyLog } from '../domain/types';

export interface PeriodCalendarExport {
  cycleList: Array<{ cycleStartDate: number; cycleEndDate?: number }>;
  entryList: Array<{ entrydatekey: number; pStartedToday: number; pEndedToday: number }>;
  averagePLength: number;
}

function compactDate(date: string): number {
  return Number(date.replace(/-/g, ''));
}

export function createPeriodCalendarExport(logs: DailyLog[], cycles: Cycle[]): PeriodCalendarExport {
  const sortedLogs = [...logs].sort((a, b) => a.logDate.localeCompare(b.logDate));
  const starts = [...new Set([
    ...cycles.map((cycle) => cycle.startDate),
    ...sortedLogs.filter((log) => log.isPeriodStart).map((log) => log.logDate),
  ])].sort();
  const ends = new Map<string, string>();

  starts.forEach((startDate, index) => {
    const nextStart = starts[index + 1];
    const lastBleedingLog = sortedLogs
      .filter((log) => log.logDate >= startDate && (!nextStart || log.logDate < nextStart) && log.bleedingLevel !== 'none')
      .at(-1);
    if (lastBleedingLog) ends.set(startDate, lastBleedingLog.logDate);
  });

  const recordedLengths = starts.flatMap((startDate) => {
    const endDate = ends.get(startDate);
    return endDate
      ? [Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86_400_000) + 1]
      : [];
  });
  const endDates = new Set(ends.values());

  return {
    cycleList: starts.map((startDate) => ({
      cycleStartDate: compactDate(startDate),
      ...(ends.has(startDate) ? { cycleEndDate: compactDate(ends.get(startDate)!) } : {}),
    })),
    entryList: sortedLogs.map((log) => ({
      entrydatekey: compactDate(log.logDate),
      pStartedToday: log.isPeriodStart ? 1 : 0,
      pEndedToday: endDates.has(log.logDate) ? 1 : 0,
    })),
    averagePLength: recordedLengths.length
      ? Math.round(recordedLengths.reduce((total, length) => total + length, 0) / recordedLengths.length)
      : 5,
  };
}
