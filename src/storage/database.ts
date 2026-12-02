import { DEFAULT_SETTINGS, type Cycle, type DailyLog, type UserSettings } from '../domain/types';
import { rebuildCyclesFromLogs } from '../domain/cycleEngine';
import { hasNewCycleStart } from './automaticBackup';

const DATABASE_NAME = 'rytm-local';
const DATABASE_VERSION = 2;
const MAX_AUTOMATIC_BACKUPS = 12;

export interface AutomaticBackup {
  id: string;
  createdAt: string;
  settings: UserSettings;
  logs: DailyLog[];
}

let connection: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) {
    return Promise.reject(new Error('Ta przeglądarka nie obsługuje IndexedDB. Nie można zapisać danych lokalnie.'));
  }
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('userSettings')) {
          database.createObjectStore('userSettings', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('dailyLogs')) {
          database.createObjectStore('dailyLogs', { keyPath: 'logDate' });
        }
        if (!database.objectStoreNames.contains('cycles')) {
          database.createObjectStore('cycles', { keyPath: 'id' });
        }
        if (!database.objectStoreNames.contains('automaticBackups')) {
          database.createObjectStore('automaticBackups', { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Nie udało się otworzyć lokalnej bazy danych.'));
      request.onblocked = () => reject(new Error('Zamknij inne karty aplikacji, aby zaktualizować lokalną bazę.'));
    });
  }
  return connection;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Nie udało się odczytać lokalnych danych.'));
  });
}

export async function getSettings(): Promise<UserSettings> {
  const db = await openDatabase();
  const tx = db.transaction('userSettings', 'readonly');
  const stored = await requestResult(tx.objectStore('userSettings').get('current')) as UserSettings | undefined;
  return stored ? { ...DEFAULT_SETTINGS, ...stored } : { ...DEFAULT_SETTINGS };
}

export async function saveSettings(settings: UserSettings): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('userSettings', 'readwrite');
  tx.objectStore('userSettings').put(settings);
  await transactionDone(tx);
}

export async function getLogs(): Promise<DailyLog[]> {
  const db = await openDatabase();
  const tx = db.transaction('dailyLogs', 'readonly');
  return await requestResult(tx.objectStore('dailyLogs').getAll()) as DailyLog[];
}

export async function getCycles(): Promise<Cycle[]> {
  const db = await openDatabase();
  const tx = db.transaction('cycles', 'readonly');
  return await requestResult(tx.objectStore('cycles').getAll()) as Cycle[];
}

export async function saveLog(log: DailyLog, settings: UserSettings): Promise<void> {
  const logs = await getLogs();
  const updated = [...logs.filter((entry) => entry.logDate !== log.logDate), log];
  await persistTimeline(updated, settings);
}

export async function deleteLog(logDate: string, settings: UserSettings): Promise<void> {
  await persistTimeline((await getLogs()).filter((log) => log.logDate !== logDate), settings);
}

export async function persistTimeline(logs: DailyLog[], settings: UserSettings): Promise<void> {
  const rebuilt = rebuildCyclesFromLogs(logs, settings);
  const previousCycles = await getCycles();
  const db = await openDatabase();
  const tx = db.transaction(['dailyLogs', 'cycles'], 'readwrite');
  const logStore = tx.objectStore('dailyLogs');
  const cycleStore = tx.objectStore('cycles');
  logStore.clear();
  cycleStore.clear();
  rebuilt.logs.forEach((log) => logStore.put(log));
  rebuilt.cycles.forEach((cycle) => cycleStore.put(cycle));
  await transactionDone(tx);
  if (hasNewCycleStart(previousCycles, rebuilt.cycles)) {
    try {
      await saveAutomaticBackup(settings, rebuilt.logs);
    } catch (error) {
      console.warn('Nie udało się zapisać automatycznej kopii danych.', error);
    }
  }
}

export async function replaceAllData(logs: DailyLog[], settings: UserSettings): Promise<void> {
  await persistTimeline(logs, settings);
  await saveSettings(settings);
}

export async function getLatestAutomaticBackup(): Promise<AutomaticBackup | undefined> {
  const db = await openDatabase();
  const tx = db.transaction('automaticBackups', 'readonly');
  const backups = await requestResult(tx.objectStore('automaticBackups').getAll()) as AutomaticBackup[];
  return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

async function saveAutomaticBackup(settings: UserSettings, logs: DailyLog[]): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction('automaticBackups', 'readwrite');
  const store = tx.objectStore('automaticBackups');
  const request = store.getAll();
  const backup: AutomaticBackup = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    settings,
    logs,
  };
  request.onsuccess = () => {
    const backups = [...request.result as AutomaticBackup[], backup]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    backups.slice(0, -MAX_AUTOMATIC_BACKUPS).forEach((oldBackup) => store.delete(oldBackup.id));
    store.put(backup);
  };
  await transactionDone(tx);
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Nie udało się zapisać zmian.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Zapis został przerwany.'));
  });
}
