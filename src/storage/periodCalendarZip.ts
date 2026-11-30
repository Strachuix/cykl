import { BlobReader, ZipReader, type FileEntry } from '@zip.js/zip.js';

const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024;
const MAX_ARCHIVE_ENTRIES = 5000;
const MAX_JSON_ENTRY_BYTES = 10 * 1024 * 1024;
const REQUIRED_EXPORTS = ['cyclesData_device.json', 'dayEntries_device.json'] as const;

class PeriodCalendarZipError extends Error {}

function basename(path: string): string {
  return path.split(/[\\/]/).pop()?.toLowerCase() ?? '';
}

async function readJsonEntry(
  entry: FileEntry,
  password: string,
  maxBytes: number,
): Promise<{ value: unknown; bytesRead: number }> {
  let text: string;
  let bytesRead = 0;
  let sizeLimitExceeded = false;
  const decoder = new TextDecoder();
  try {
    text = '';
    await entry.getData(new WritableStream<Uint8Array>({
      write(chunk) {
        bytesRead += chunk.byteLength;
        if (bytesRead > maxBytes) {
          sizeLimitExceeded = true;
          throw new Error('Plik przekracza dozwolony rozmiar.');
        }
        text += decoder.decode(chunk, { stream: true });
      },
      close() {
        text += decoder.decode();
      },
    }), password ? { password } : undefined);
  } catch {
    if (sizeLimitExceeded) throw new PeriodCalendarZipError('Pliki JSON w archiwum przekraczają limit rozmiaru.');
    if (entry.encrypted) {
      throw new PeriodCalendarZipError('Nie udało się odszyfrować pliku z archiwum. Sprawdź hasło i spróbuj ponownie.');
    }
    throw new PeriodCalendarZipError(`Nie udało się odczytać pliku ${basename(entry.filename)} z archiwum.`);
  }
  try {
    return { value: JSON.parse(text) as unknown, bytesRead };
  } catch {
    throw new PeriodCalendarZipError(`Plik ${basename(entry.filename)} w archiwum nie zawiera prawidłowego JSON.`);
  }
}

export async function readPeriodCalendarZip(file: Blob, password = ''): Promise<unknown[]> {
  if (file.size > MAX_ARCHIVE_BYTES) {
    throw new PeriodCalendarZipError('Archiwum ZIP jest za duże. Maksymalny rozmiar to 100 MB.');
  }
  const reader = new ZipReader(new BlobReader(file));
  try {
    const matches = new Map<string, FileEntry[]>();
    let entryCount = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      entryCount += 1;
      if (entryCount > MAX_ARCHIVE_ENTRIES) {
        throw new PeriodCalendarZipError('Archiwum ZIP zawiera zbyt wiele plików. Limit wynosi 5000.');
      }
      if (entry.directory || entry.symlink) continue;
      const name = basename(entry.filename);
      if (REQUIRED_EXPORTS.some((requiredName) => requiredName.toLowerCase() === name) || (name.includes('setting') && name.endsWith('.json'))) {
        const found = matches.get(name) ?? [];
        found.push(entry);
        matches.set(name, found);
      }
    }

    const selected: FileEntry[] = [];
    for (const requiredName of REQUIRED_EXPORTS) {
      const found = [...matches.entries()]
        .filter(([name]) => name === requiredName.toLowerCase())
        .flatMap(([, entries]) => entries);
      if (!found.length) throw new PeriodCalendarZipError(`W archiwum ZIP nie znaleziono pliku ${requiredName}.`);
      if (found.length > 1) throw new PeriodCalendarZipError(`W archiwum ZIP znaleziono kilka plików ${requiredName}. Usuń duplikaty i spróbuj ponownie.`);
      selected.push(found[0]!);
    }

    const settingsEntries = [...matches.entries()]
      .filter(([name]) => name.includes('setting') && name.endsWith('.json'))
      .flatMap(([, entries]) => entries);
    if (settingsEntries.length === 1) selected.push(settingsEntries[0]!);

    const totalJsonSize = selected.reduce((total, entry) => total + entry.uncompressedSize, 0);
    if (selected.some((entry) => entry.uncompressedSize > MAX_JSON_ENTRY_BYTES) || totalJsonSize > MAX_JSON_ENTRY_BYTES * 2) {
      throw new PeriodCalendarZipError('Pliki eksportu w archiwum ZIP są za duże.');
    }
    if (selected.some((entry) => entry.encrypted) && !password) {
      throw new PeriodCalendarZipError('To archiwum ZIP jest zaszyfrowane. Wpisz hasło do archiwum.');
    }

    const parsed: unknown[] = [];
    let remainingBytes = MAX_JSON_ENTRY_BYTES * 2;
    for (const entry of selected) {
      const result = await readJsonEntry(entry, password, Math.min(MAX_JSON_ENTRY_BYTES, remainingBytes));
      remainingBytes -= result.bytesRead;
      parsed.push(result.value);
    }
    return parsed;
  } catch (error) {
    if (error instanceof PeriodCalendarZipError) throw error;
    throw new PeriodCalendarZipError('Nie udało się odczytać archiwum ZIP. Sprawdź, czy plik jest prawidłowy i czy podano właściwe hasło.');
  } finally {
    await reader.close();
  }
}
