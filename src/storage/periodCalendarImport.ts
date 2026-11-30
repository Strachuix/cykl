import { emptyDailyLog, type BleedingLevel, type DailyLog } from '../domain/types';

export interface ImportedPeriod {
  startDate: string;
  endDate: string | null;
}

export interface PeriodCalendarImport {
  periods: ImportedPeriod[];
  averagePeriodDays: number;
}

export interface BleedingProfile {
  startDays: number;
  startLevel: Exclude<BleedingLevel, 'none'>;
  middleDays: number;
  middleLevel: Exclude<BleedingLevel, 'none'>;
  endDays: number;
  endLevel: Exclude<BleedingLevel, 'none'>;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dateFromKey(value: unknown): string {
  const key = String(value);
  if (/^\d{8}$/.test(key)) {
    const date = `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}`;
    if (isValidDate(date)) return date;
  }
  if (isValidDate(key)) return key;
  throw new Error(`Eksport zawiera nieprawidłową datę: ${key}`);
}

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function markerIsSet(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

export function parsePeriodCalendarExports(files: unknown[]): PeriodCalendarImport {
  const starts = new Set<string>();
  const ends = new Set<string>();
  const cycleEnds = new Map<string, string>();
  let averageFromSettings: number | null = null;
  let recognized = false;

  for (const file of files) {
    if (!isRecord(file)) continue;
    if (Array.isArray(file.cycleList)) {
      recognized = true;
      for (const item of file.cycleList) {
        if (!isRecord(item) || item.cycleStartDate === undefined) {
          throw new Error('Eksport cykli zawiera wpis bez daty rozpoczęcia.');
        }
        const startDate = dateFromKey(item.cycleStartDate);
        starts.add(startDate);
        if (item.cycleEndDate !== undefined && item.cycleEndDate !== null) {
          const endDate = dateFromKey(item.cycleEndDate);
          if (endDate < startDate) throw new Error(`Data końca miesiączki jest wcześniejsza niż jej początek (${startDate}).`);
          cycleEnds.set(startDate, endDate);
        }
      }
    }

    if (Array.isArray(file.entryList)) {
      recognized = true;
      for (const item of file.entryList) {
        if (!isRecord(item) || item.entrydatekey === undefined) {
          throw new Error('Eksport wpisów dziennych zawiera wpis bez daty.');
        }
        const date = dateFromKey(item.entrydatekey);
        if (markerIsSet(item.pStartedToday)) starts.add(date);
        if (markerIsSet(item.pEndedToday)) ends.add(date);
      }
    }

    if (file.averagePLength !== undefined) {
      const length = Number(file.averagePLength);
      if (Number.isFinite(length) && Number.isInteger(length) && length > 0 && length <= 30) {
        averageFromSettings = length;
      }
    }
  }

  if (!recognized) {
    throw new Error('Nie rozpoznano plików eksportu. Wybierz plik cykli lub wpisów dziennych.');
  }
  const sortedStarts = [...starts].sort();
  if (sortedStarts.length === 0) {
    throw new Error('W wybranych plikach nie znaleziono dat rozpoczęcia miesiączki.');
  }

  const periods = sortedStarts.map((startDate, index) => {
    const nextStartDate = sortedStarts[index + 1];
    const endMarker = [...ends].sort().find((date) =>
      date >= startDate && (!nextStartDate || date < nextStartDate));
    const endDate = cycleEnds.get(startDate) ?? endMarker ?? null;
    if (endDate && nextStartDate && endDate >= nextStartDate) {
      throw new Error(`Okres rozpoczęty ${startDate} kończy się w dniu kolejnego początku.`);
    }
    return { startDate, endDate };
  });

  const recordedLengths = periods.flatMap((period) => period.endDate
    ? [Math.round((Date.parse(`${period.endDate}T00:00:00Z`) - Date.parse(`${period.startDate}T00:00:00Z`)) / 86_400_000) + 1]
    : []);
  const averagePeriodDays = recordedLengths.length
    ? Math.round(recordedLengths.reduce((total, length) => total + length, 0) / recordedLengths.length)
    : averageFromSettings ?? 5;

  return { periods, averagePeriodDays };
}

export function buildBleedingProfileLogs(periods: ImportedPeriod[], profile: BleedingProfile): DailyLog[] {
  const phases = [
    { days: profile.startDays, level: profile.startLevel },
    { days: profile.middleDays, level: profile.middleLevel },
    { days: profile.endDays, level: profile.endLevel },
  ];
  if (phases.some((phase) => !Number.isInteger(phase.days) || phase.days < 0 || phase.days > 30)) {
    throw new Error('Długość każdej fazy musi być całkowitą liczbą dni od 0 do 30.');
  }
  const profileLength = phases.reduce((total, phase) => total + phase.days, 0);
  if (profileLength < 1 || profileLength > 30) {
    throw new Error('Łączny profil krwawienia musi trwać od 1 do 30 dni.');
  }

  const sortedPeriods = [...periods].sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (let index = 1; index < sortedPeriods.length; index += 1) {
    const gap = Math.round((
      Date.parse(`${sortedPeriods[index]!.startDate}T00:00:00Z`) -
      Date.parse(`${sortedPeriods[index - 1]!.startDate}T00:00:00Z`)
    ) / 86_400_000);
    if (profileLength > gap) {
      throw new Error(`Profil trwa ${profileLength} dni i nachodzi na kolejny początek miesiączki. Skróć profil krwawienia.`);
    }
  }

  return sortedPeriods.flatMap((period) => {
    let dayOffset = 0;
    return phases.flatMap((phase) => {
      const entries = Array.from({ length: phase.days }, (_, dayIndex) => {
        const logDate = new Date(
          Date.parse(`${period.startDate}T00:00:00Z`) + (dayOffset + dayIndex) * 86_400_000,
        ).toISOString().slice(0, 10);
        const log = emptyDailyLog(logDate);
        log.bleedingLevel = phase.level;
        log.isPeriodStart = dayOffset + dayIndex === 0;
        return log;
      });
      dayOffset += phase.days;
      return entries;
    });
  });
}
