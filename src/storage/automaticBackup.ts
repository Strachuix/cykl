import type { Cycle } from '../domain/types';

export function hasNewCycleStart(
  previousCycles: Pick<Cycle, 'startDate'>[],
  currentCycles: Pick<Cycle, 'startDate'>[],
): boolean {
  const previousLatestStart = previousCycles.map((cycle) => cycle.startDate).sort().at(-1);
  const currentLatestStart = currentCycles.map((cycle) => cycle.startDate).sort().at(-1);
  return Boolean(currentLatestStart && (!previousLatestStart || currentLatestStart > previousLatestStart));
}
