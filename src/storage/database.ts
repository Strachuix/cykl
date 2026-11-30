import { DEFAULT_SETTINGS, type Cycle, type DailyLog, type UserSettings } from '../domain/types';
import { rebuildCyclesFromLogs } from '../domain/cycleEngine';

const DATABASE_NAME = 'rytm-local';
const DATABASE_VERSION = 1;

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
        database.createObjectStore('userSettings', { keyPath: 'id' });
        database.createObjectStore('dailyLogs', { keyPath: 'logDate' });
        database.createObjectStore('cycles', { keyPath: 'id' });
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
  const db = await openDatabase();
  const tx = db.transaction(['dailyLogs', 'cycles'], 'readwrite');
  const logStore = tx.objectStore('dailyLogs');
  const cycleStore = tx.objectStore('cycles');
  logStore.clear();
  cycleStore.clear();
  rebuilt.logs.forEach((log) => logStore.put(log));
  rebuilt.cycles.forEach((cycle) => cycleStore.put(cycle));
  await transactionDone(tx);
}

export async function replaceAllData(logs: DailyLog[], settings: UserSettings): Promise<void> {
  await persistTimeline(logs, settings);
  await saveSettings(settings);
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Nie udało się zapisać zmian.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Zapis został przerwany.'));
  });
}
