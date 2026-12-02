import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, emptyDailyLog } from '../domain/types';
import { isCloudProfile, makeCloudProfile } from './cloud';

describe('cloud profile data', () => {
  it('does not upload the device PIN with a profile', () => {
    const settings = { ...DEFAULT_SETTINGS, pinEnabled: true, pinSalt: 'salt', pinHash: 'hash' };
    const profile = makeCloudProfile(settings, [emptyDailyLog('2025-01-12')]);

    expect(profile.settings.pinEnabled).toBe(false);
    expect(profile.settings.pinSalt).toBeNull();
    expect(profile.settings.pinHash).toBeNull();
    expect(profile.logs).toHaveLength(1);
  });

  it('accepts valid profile backups and rejects malformed dates and temperatures', () => {
    const valid = makeCloudProfile(DEFAULT_SETTINGS, [emptyDailyLog('2025-01-12')]);
    expect(isCloudProfile(valid)).toBe(true);

    const invalidDate = structuredClone(valid);
    invalidDate.logs[0]!.logDate = '2025-02-30';
    expect(isCloudProfile(invalidDate)).toBe(false);

    const invalidTemperature = structuredClone(valid);
    invalidTemperature.logs[0]!.bbt = {
      temperatureC: Number.NaN,
      isDisturbed: false,
    };
    expect(isCloudProfile(invalidTemperature)).toBe(false);
  });
});
