export type GoalMode = 'health_tracking' | 'trying_to_conceive' | 'avoiding_pregnancy';
export type TempUnit = 'C' | 'F';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type BleedingLevel = 'none' | 'spotting' | 'light' | 'medium' | 'heavy';
export type DisturbanceReason = 'poor_sleep' | 'alcohol' | 'illness' | 'late_measurement' | 'travel' | 'other';
export type OvulationMethod = 'bbt_3_over_6' | 'symptothermal' | null;

export interface UserSettings {
  id: 'current';
  goalMode: GoalMode;
  tempUnit: TempUnit;
  defaultLutealDays: number;
  cycleLookbackN: number;
  pinEnabled: boolean;
  pinSalt: string | null;
  pinHash: string | null;
  themeMode: ThemeMode;
  onboardingComplete: boolean;
  privacyNoticeAcknowledged: boolean;
}

export interface DailyLog {
  logDate: string;
  cycleId: string | null;
  bleedingLevel: BleedingLevel;
  isPeriodStart: boolean;
  dailyNote: string;
  bbt: {
    temperatureC: number;
    measuredAt?: string;
    isDisturbed: boolean;
    disturbanceReason?: DisturbanceReason;
  } | null;
  mucus: {
    sensation: 'none' | 'dry' | 'damp' | 'wet' | 'slippery';
    appearance: 'none' | 'cloudy' | 'creamy' | 'clear' | 'egg_white';
    fertilityGrade: 0 | 1 | 2 | 3;
  } | null;
  lhTests: Array<{ id: string; testedAt: string; result: 'negative' | 'low' | 'high' | 'peak' | 'positive'; ratioValue?: number }>;
  symptoms: Array<{ code: string; label: string; severity: 1 | 2 | 3 }>;
}

export interface Cycle {
  id: string;
  cycleNumber: number;
  startDate: string;
  endDate: string | null;
  lengthDays: number | null;
  bleedingDays: number;
  estimatedOvulationDay: number | null;
  confirmedOvulationDay: number | null;
  ovulationMethod: OvulationMethod;
  peakMucusDay: number | null;
  isOutlier: boolean;
  startsNewSeriesAfterGap: boolean;
}

export interface CyclePrediction {
  averageLength: number;
  confidence: 'low' | 'medium' | 'high';
  lutealDays: number;
  ovulationDay: number;
  fertileWindow: { startDay: number; endDay: number };
}

export interface FertilityStatus {
  status: 'observation' | 'fertile_confirmed' | 'luteal_safe';
  closureDay: number | null;
  peakMucusDay: number | null;
  bbtThirdHighDay: number | null;
}

export const DEFAULT_SETTINGS: UserSettings = {
  id: 'current',
  goalMode: 'health_tracking',
  tempUnit: 'C',
  defaultLutealDays: 14,
  cycleLookbackN: 6,
  pinEnabled: false,
  pinSalt: null,
  pinHash: null,
  themeMode: 'light',
  onboardingComplete: false,
  privacyNoticeAcknowledged: false,
};

export function emptyDailyLog(logDate: string): DailyLog {
  return {
    logDate,
    cycleId: null,
    bleedingLevel: 'none',
    isPeriodStart: false,
    dailyNote: '',
    bbt: null,
    mucus: null,
    lhTests: [],
    symptoms: [],
  };
}
