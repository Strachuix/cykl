import { describe, expect, it } from 'vitest';
import { getFertilityStatus, getPredictedCyclePhase, predictCycle, rebuildCyclesFromLogs } from './cycleEngine';
import { emptyDailyLog, type Cycle, type DailyLog } from './types';

function makeCycle(startDate = '2025-01-01'): Cycle {
  return {
    id: `cycle-${startDate}`,
    cycleNumber: 1,
    startDate,
    endDate: null,
    lengthDays: null,
    bleedingDays: 0,
    estimatedOvulationDay: null,
    confirmedOvulationDay: null,
    ovulationMethod: null,
    peakMucusDay: null,
    isOutlier: false,
    startsNewSeriesAfterGap: false,
  };
}

function log(date: string, patch: Partial<DailyLog> = {}): DailyLog {
  return { ...emptyDailyLog(date), ...patch };
}

describe('cycle engine', () => {
  it('uses a 28-day cold-start prediction and low confidence', () => {
    expect(predictCycle([])).toMatchObject({
      averageLength: 28, confidence: 'low', ovulationDay: 14, fertileWindow: { startDay: 9, endDay: 15 },
    });
  });

  it('uses the median of recent non-outlier cycles and flags outliers', () => {
    const { cycles } = rebuildCyclesFromLogs([
      log('2025-01-01', { isPeriodStart: true }),
      log('2025-01-25', { isPeriodStart: true }),
      log('2025-02-18', { isPeriodStart: true }),
      log('2025-03-16', { isPeriodStart: true }),
      log('2025-05-10', { isPeriodStart: true }),
    ]);
    expect(cycles[3]?.lengthDays).toBe(55);
    expect(cycles[3]?.isOutlier).toBe(true);
    expect(predictCycle(cycles).averageLength).toBe(24);
  });

  it('projects bleeding, fertile days, and ovulation into upcoming cycles only', () => {
    const cycles = rebuildCyclesFromLogs([
      log('2025-01-01', { isPeriodStart: true, bleedingLevel: 'medium' }),
      log('2025-01-02', { bleedingLevel: 'light' }),
      log('2025-01-03', { bleedingLevel: 'light' }),
      log('2025-01-29', { isPeriodStart: true, bleedingLevel: 'medium' }),
      log('2025-01-30', { bleedingLevel: 'light' }),
      log('2025-01-31', { bleedingLevel: 'light' }),
    ]).cycles;
    const prediction = {
      averageLength: 28, confidence: 'high' as const, lutealDays: 14, ovulationDay: 14,
      fertileWindow: { startDay: 9, endDay: 15 },
    };

    expect(getPredictedCyclePhase(cycles, prediction, '2025-02-26', '2025-02-01')).toEqual({
      period: true, fertile: false, ovulation: false,
    });
    expect(getPredictedCyclePhase(cycles, prediction, '2025-03-06', '2025-02-01')).toEqual({
      period: false, fertile: true, ovulation: false,
    });
    expect(getPredictedCyclePhase(cycles, prediction, '2025-03-11', '2025-02-01')).toEqual({
      period: false, fertile: true, ovulation: true,
    });
    expect(getPredictedCyclePhase(cycles, prediction, '2025-02-01', '2025-02-01')).toEqual({
      period: false, fertile: false, ovulation: false,
    });
    expect(getPredictedCyclePhase(cycles, prediction, '2025-01-30', '2025-02-01')).toEqual({
      period: false, fertile: false, ovulation: false,
    });

    const sparseCycles = rebuildCyclesFromLogs([
      log('2025-01-01', { isPeriodStart: true }),
      log('2025-01-29', { isPeriodStart: true }),
    ]).cycles;
    expect(getPredictedCyclePhase(sparseCycles, prediction, '2025-02-02', '2025-01-30').period).toBe(true);
    expect(getPredictedCyclePhase(sparseCycles, prediction, '2025-02-03', '2025-01-30').period).toBe(false);
  });

  it('rebuilds timeline after a backdated explicit Day 1 edit', () => {
    const initial = rebuildCyclesFromLogs([
      log('2025-01-01', { isPeriodStart: true }),
      log('2025-02-01', { isPeriodStart: true }),
      log('2025-01-20', { bleedingLevel: 'spotting' }),
    ]);
    expect(initial.cycles).toHaveLength(2);
    const edited = rebuildCyclesFromLogs(initial.logs.map((entry) =>
      entry.logDate === '2025-01-20' ? { ...entry, isPeriodStart: true } : entry));
    expect(edited.cycles.map((cycle) => cycle.startDate)).toEqual(['2025-01-01', '2025-01-20', '2025-02-01']);
    expect(edited.logs.find((entry) => entry.logDate === '2025-01-20')?.cycleId).toBe('cycle-2025-01-20');
  });

  it('does not start a cycle for spotting and detects bleeding after ten clear days', () => {
    const { cycles } = rebuildCyclesFromLogs([
      log('2025-01-01', { isPeriodStart: true }),
      log('2025-01-02', { bleedingLevel: 'spotting' }),
      log('2025-01-05', { bleedingLevel: 'medium' }),
      log('2025-01-16', { bleedingLevel: 'heavy' }),
    ]);
    expect(cycles.map((cycle) => cycle.startDate)).toEqual(['2025-01-01', '2025-01-16']);
  });

  it('confirms 3-over-6 after six valid baselines and skips disturbed readings', () => {
    const dates = ['01','02','03','04','05','06','07','08','09','10'].map((day) => `2025-01-${day}`);
    const readings = [36.4, 36.45, 36.42, 36.5, 36.43, 36.46, 37, 36.8, 36.9, 36.8];
    const logs = dates.map((date, index) => log(date, {
      bbt: { temperatureC: readings[index]!, isDisturbed: index === 6 },
    }));
    logs[0]!.isPeriodStart = true;
    const { cycles } = rebuildCyclesFromLogs(logs);
    expect(cycles[0]?.confirmedOvulationDay).toBe(7);
    expect(cycles[0]?.ovulationMethod).toBe('bbt_3_over_6');
  });

  it('resets the mucus peak to the later fertile patch and closes on the later rule', () => {
    const cycle = makeCycle();
    const logs = Array.from({ length: 15 }, (_, index) => {
      const day = index + 1;
      const temperatureC = day <= 6 ? 36.4 : day === 13 ? 36.7 : day === 14 ? 36.8 : day === 15 ? 36.9 : null;
      return log(`2025-01-${String(day).padStart(2, '0')}`, {
        isPeriodStart: day === 1,
        bbt: temperatureC === null ? null : { temperatureC, isDisturbed: false },
        mucus: day === 8 || day === 12
          ? { sensation: 'slippery', appearance: 'egg_white', fertilityGrade: 3 }
          : null,
      });
    });
    const { cycles: rebuilt, logs: linked } = rebuildCyclesFromLogs(logs);
    expect(rebuilt[0]?.peakMucusDay).toBe(12);
    expect(rebuilt[0]?.ovulationMethod).toBe('symptothermal');
    const status = getFertilityStatus(linked, { ...cycle, id: rebuilt[0]!.id });
    expect(status.closureDay).toBe(15);
    expect(status.status).toBe('luteal_safe');
  });

  it('preserves multiple LH tests on a single date', () => {
    const entry = log('2025-01-01', {
      isPeriodStart: true,
      lhTests: [
        { id: 'a', testedAt: '10:00', result: 'negative' },
        { id: 'b', testedAt: '19:00', result: 'positive' },
      ],
    });
    const rebuilt = rebuildCyclesFromLogs([entry]);
    expect(rebuilt.logs[0]?.lhTests).toHaveLength(2);
  });

  it('starts a new series after a gap longer than 60 days', () => {
    const { cycles } = rebuildCyclesFromLogs([
      log('2025-01-01', { isPeriodStart: true }),
      log('2025-01-02', { bleedingLevel: 'medium' }),
      log('2025-04-15', { isPeriodStart: true }),
    ]);
    expect(cycles[0]?.lengthDays).toBeNull();
    expect(cycles[1]?.startsNewSeriesAfterGap).toBe(true);
  });
});
