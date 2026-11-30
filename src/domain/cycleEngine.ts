import type { Cycle, CyclePrediction, DailyLog, FertilityStatus, UserSettings } from './types';

const DAY_MS = 86_400_000;

function dateMs(date: string): number {
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed)) throw new Error(`Nieprawidłowa data: ${date}`);
  return parsed;
}

function cycleDay(startDate: string, logDate: string): number {
  return Math.floor((dateMs(logDate) - dateMs(startDate)) / DAY_MS) + 1;
}

function median(values: number[]): number {
  if (values.length === 0) throw new Error('Mediana wymaga co najmniej jednej wartości.');
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function isBleeding(level: DailyLog['bleedingLevel']): boolean {
  return level === 'light' || level === 'medium' || level === 'heavy';
}

interface Shift {
  firstHighDate: string;
  thirdHighDate: string;
  ovulationDay: number;
}

function findBbtShift(logs: DailyLog[], startDate: string): Shift | null {
  const readings = logs
    .filter((log) => log.bbt && !log.bbt.isDisturbed)
    .map((log) => ({ date: log.logDate, temperature: log.bbt!.temperatureC }))
    .sort((a, b) => a.date.localeCompare(b.date));
  for (let index = 6; index + 2 < readings.length; index += 1) {
    const baseline = median(readings.slice(index - 6, index).map((reading) => reading.temperature));
    const highs = readings.slice(index, index + 3);
    if (
      highs.every((reading) => reading.temperature > baseline) &&
      highs[2]!.temperature >= baseline + 0.2
    ) {
      const ovulationDate = new Date(dateMs(highs[0]!.date) - DAY_MS).toISOString().slice(0, 10);
      return {
        firstHighDate: highs[0]!.date,
        thirdHighDate: highs[2]!.date,
        ovulationDay: cycleDay(startDate, ovulationDate),
      };
    }
  }
  return null;
}

export function getFertilityStatus(logs: DailyLog[], cycle: Cycle, asOfDate?: string): FertilityStatus {
  const cycleLogs = logs.filter((log) => log.cycleId === cycle.id || (
    log.logDate >= cycle.startDate && (!cycle.endDate || log.logDate <= cycle.endDate)
  )).filter((log) => !asOfDate || log.logDate <= asOfDate);
  const shift = findBbtShift(cycleLogs, cycle.startDate);
  const bbtThirdHighDay = shift ? cycleDay(cycle.startDate, shift.thirdHighDate) : null;
  const eligibleMucus = cycleLogs
    .filter((log) => log.mucus?.fertilityGrade === 3 && (!shift || log.logDate < shift.firstHighDate))
    .map((log) => cycleDay(cycle.startDate, log.logDate));
  const peakMucusDay = eligibleMucus.length ? Math.max(...eligibleMucus) : null;
  const closureDay = bbtThirdHighDay === null
    ? null
    : peakMucusDay === null ? bbtThirdHighDay : Math.max(bbtThirdHighDay, peakMucusDay + 3);
  const todayCycleDay = asOfDate
    ? cycleDay(cycle.startDate, asOfDate)
    : cycleLogs.length ? Math.max(...cycleLogs.map((log) => cycleDay(cycle.startDate, log.logDate))) : 0;
  return {
    status: closureDay !== null && todayCycleDay >= closureDay
      ? 'luteal_safe'
      : peakMucusDay !== null ? 'fertile_confirmed' : 'observation',
    closureDay,
    peakMucusDay,
    bbtThirdHighDay,
  };
}

export function rebuildCyclesFromLogs(
  inputLogs: DailyLog[],
  settings: Pick<UserSettings, 'defaultLutealDays'> &
    Partial<Pick<UserSettings, 'cycleLookbackN' | 'goalMode'>> = { defaultLutealDays: 14 },
): { cycles: Cycle[]; logs: DailyLog[] } {
  const logs = inputLogs.map((log) => ({ ...log, lhTests: [...log.lhTests], symptoms: [...log.symptoms] }))
    .sort((a, b) => a.logDate.localeCompare(b.logDate));
  for (let index = 1; index < logs.length; index += 1) {
    if (logs[index]!.logDate === logs[index - 1]!.logDate) {
      throw new Error(`Wiele wpisów dla daty ${logs[index]!.logDate}.`);
    }
  }

  const startDates: string[] = [];
  let lastBleedingDate: string | null = null;
  for (const log of logs) {
    if (log.isPeriodStart) {
      if (startDates[startDates.length - 1] !== log.logDate) startDates.push(log.logDate);
      lastBleedingDate = log.logDate;
    } else if (isBleeding(log.bleedingLevel) &&
      ((lastBleedingDate === null && startDates.length === 0) ||
        (lastBleedingDate !== null && dateMs(log.logDate) - dateMs(lastBleedingDate) >= 11 * DAY_MS))) {
      if (startDates[startDates.length - 1] !== log.logDate) startDates.push(log.logDate);
    }
    if (log.bleedingLevel !== 'none') lastBleedingDate = log.logDate;
  }

  const cycles: Cycle[] = startDates.map((startDate, index) => {
    const nextStartDate = startDates[index + 1] ?? null;
    const finalSeriesGap = nextStartDate !== null &&
      dateMs(nextStartDate) - dateMs(startDate) > 60 * DAY_MS;
    const endDate = nextStartDate
      ? finalSeriesGap
        ? logs.filter((log) => log.logDate >= startDate && log.logDate < nextStartDate).at(-1)?.logDate ?? startDate
        : new Date(dateMs(nextStartDate) - DAY_MS).toISOString().slice(0, 10)
      : null;
    const cycleLogs = logs.filter((log) => log.logDate >= startDate && (!nextStartDate || log.logDate < nextStartDate));
    const id = `cycle-${startDate}`;
    const partial: Cycle = {
      id,
      cycleNumber: index + 1,
      startDate,
      endDate,
      lengthDays: nextStartDate && !finalSeriesGap ? Math.floor((dateMs(nextStartDate) - dateMs(startDate)) / DAY_MS) : null,
      bleedingDays: cycleLogs.filter((log) => log.isPeriodStart || isBleeding(log.bleedingLevel)).length,
      estimatedOvulationDay: null,
      confirmedOvulationDay: null,
      ovulationMethod: null,
      peakMucusDay: null,
      isOutlier: false,
      startsNewSeriesAfterGap: index > 0 && dateMs(startDate) - dateMs(startDates[index - 1]!) > 60 * DAY_MS,
    };
    for (const log of cycleLogs) log.cycleId = id;
    const shift = findBbtShift(cycleLogs, startDate);
    partial.confirmedOvulationDay = shift?.ovulationDay ?? null;
    partial.ovulationMethod = shift ? 'bbt_3_over_6' : null;
    const mucusDays = cycleLogs
      .filter((log) => log.mucus?.fertilityGrade === 3 && (!shift || log.logDate < shift.firstHighDate))
      .map((log) => cycleDay(startDate, log.logDate));
    partial.peakMucusDay = mucusDays.length ? Math.max(...mucusDays) : null;
    if (partial.confirmedOvulationDay !== null && partial.peakMucusDay !== null) {
      partial.ovulationMethod = 'symptothermal';
    }
    partial.isOutlier = partial.lengthDays !== null && (partial.lengthDays < 18 || partial.lengthDays > 45);
    return partial;
  });

  const prediction = predictCycle(
    cycles,
    settings.defaultLutealDays,
    settings.cycleLookbackN ?? 6,
    settings.goalMode ?? 'health_tracking',
  );
  const latest = cycles[cycles.length - 1];
  if (latest) {
    latest.estimatedOvulationDay = prediction.ovulationDay;
    const latestLogs = logs.filter((log) => log.cycleId === latest.id);
    if (latest.confirmedOvulationDay === null && latestLogs.length) {
      latest.estimatedOvulationDay = prediction.ovulationDay;
    }
  }
  return { cycles, logs };
}

export function predictCycle(
  cycles: Cycle[],
  defaultLutealDays = 14,
  cycleLookbackN = 6,
  goalMode: UserSettings['goalMode'] = 'health_tracking',
): CyclePrediction {
  const closed = cycles.filter((cycle) => cycle.lengthDays !== null);
  const nonOutlier = closed.filter((cycle) => !cycle.isOutlier);
  const samples = nonOutlier.slice(-Math.max(1, cycleLookbackN)).map((cycle) => cycle.lengthDays!);
  let averageLength = 28;
  let confidence: CyclePrediction['confidence'] = 'low';
  if (closed.length >= 1 && closed.length <= 2) {
    averageLength = closed.reduce((sum, cycle) => sum + cycle.lengthDays!, 0) / closed.length;
  } else if (closed.length >= 3 && samples.length > 0) {
    averageLength = median(samples);
    confidence = samples.length >= 6 && Math.max(...samples) - Math.min(...samples) <= 7 ? 'high' : 'medium';
  }
  const lutealSamples = cycles
    .filter((cycle) => cycle.lengthDays !== null && cycle.confirmedOvulationDay !== null)
    .map((cycle) => cycle.lengthDays! - cycle.confirmedOvulationDay!);
  const lutealDays = lutealSamples.length ? median(lutealSamples) : defaultLutealDays;
  const ovulationDay = Math.max(5, Math.round(averageLength - lutealDays));
  const spread = samples.length > 1 ? Math.max(...samples) - Math.min(...samples) : 0;
  const conservative = spread > 7 || goalMode === 'avoiding_pregnancy';
  return {
    averageLength,
    confidence,
    lutealDays,
    ovulationDay,
    fertileWindow: {
      startDay: Math.max(1, ovulationDay - 5 - (conservative ? 3 : 0)),
      endDay: ovulationDay + 1,
    },
  };
}

export function getPredictedCyclePhase(
  cycles: Cycle[],
  prediction: CyclePrediction,
  date: string,
  asOfDate: string,
): { period: boolean; fertile: boolean; ovulation: boolean } {
  const noPhase = { period: false, fertile: false, ovulation: false };
  const latest = cycles.at(-1);
  if (!latest || date < asOfDate || date < latest.startDate) return noPhase;

  const cycleLength = Math.max(1, Math.round(prediction.averageLength));
  const recordedPeriodLengths = cycles
    .filter((cycle) => cycle.lengthDays !== null && cycle.bleedingDays > 1)
    .slice(-6)
    .map((cycle) => cycle.bleedingDays);
  const periodLength = Math.min(cycleLength, recordedPeriodLengths.length ? Math.round(median(recordedPeriodLengths)) : 5);
  const dayOffset = Math.floor((dateMs(date) - dateMs(latest.startDate)) / DAY_MS);
  const cycleIndex = Math.floor(dayOffset / cycleLength);
  const cycleDay = dayOffset % cycleLength + 1;
  const ovulationDay = cycleIndex === 0 && latest.confirmedOvulationDay !== null
    ? latest.confirmedOvulationDay
    : prediction.ovulationDay;
  const ovulationConfirmed = cycleIndex === 0 && latest.confirmedOvulationDay !== null;

  return {
    period: cycleDay <= periodLength,
    fertile: !ovulationConfirmed &&
      cycleDay >= prediction.fertileWindow.startDay &&
      cycleDay <= prediction.fertileWindow.endDay,
    ovulation: cycleDay === ovulationDay,
  };
}
