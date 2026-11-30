import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';
import { readPeriodCalendarZip } from './periodCalendarZip';

async function createArchive(password?: string): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'));
  const options = password ? { password } : undefined;
  await writer.add('backup/cyclesData_device.json', new TextReader(JSON.stringify({
    cycleList: [{ cycleStartDate: 20261101, cycleEndDate: 20261105 }],
  })), options);
  await writer.add('backup/dayEntries_device.json', new TextReader(JSON.stringify({
    entryList: [{ entrydatekey: 20261101, pStartedToday: 1 }],
  })), options);
  await writer.add('backup/settingsData_device.json', new TextReader(JSON.stringify({ averagePLength: 5 })), options);
  return writer.close();
}

describe('period calendar ZIP import', () => {
  it('finds required exports inside nested folders and reads optional settings', async () => {
    const archive = await createArchive();
    const files = await readPeriodCalendarZip(archive);

    expect(files).toHaveLength(3);
    expect(files[0]).toMatchObject({ cycleList: [{ cycleStartDate: 20261101 }] });
    expect(files[1]).toMatchObject({ entryList: [{ entrydatekey: 20261101, pStartedToday: 1 }] });
    expect(files[2]).toMatchObject({ averagePLength: 5 });
  });

  it('requires and validates a password for encrypted exports', async () => {
    const archive = await createArchive('local-secret');

    await expect(readPeriodCalendarZip(archive)).rejects.toThrow(/wpisz hasło/i);
    await expect(readPeriodCalendarZip(archive, 'wrong-password')).rejects.toThrow(/sprawdź hasło/i);
    await expect(readPeriodCalendarZip(archive, 'local-secret')).resolves.toHaveLength(3);
  });
});
