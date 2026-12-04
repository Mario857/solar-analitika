import { CachedMonthData } from "@/lib/types";

const DB_NAME = "solar-analitika-cache";
const DB_VERSION = 1;
const STORE_NAME = "monthly-data";

/** Bump when processing changes in a way that makes older cached months wrong.
    2: readings are bucketed by interval start, future padding is dropped. */
export const CACHE_SCHEMA_VERSION = 2;

/** HEP publishes readings with a delay, so a month is only final a couple of days after it ends */
const MONTH_FINAL_AFTER_DAYS = 2;

/**
 * A cached month is stale when it was processed by older logic, or when it was
 * fetched before the month was complete — a month cached on its last afternoon
 * otherwise stays short of its final evening forever.
 */
export function isCachedMonthStale(cached: CachedMonthData): boolean {
  if (cached.schemaVersion !== CACHE_SCHEMA_VERSION) return true;
  const year = parseInt(cached.monthKey.slice(0, 4));
  const month = parseInt(cached.monthKey.slice(5, 7));
  const monthFinalAt = new Date(year, month, 1 + MONTH_FINAL_AFTER_DAYS);
  return new Date(cached.cachedAt).getTime() < monthFinalAt.getTime();
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "monthKey" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getCachedMonth(monthKey: string): Promise<CachedMonthData | null> {
  try {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.get(monthKey);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return null;
  }
}

export async function setCachedMonth(data: CachedMonthData): Promise<void> {
  try {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.put(data);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch {
    /* IndexedDB unavailable (e.g. private browsing) — silently degrade */
  }
}

export async function getAllCachedMonthKeys(): Promise<string[]> {
  try {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.getAllKeys();
      request.onsuccess = () => resolve(request.result as string[]);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return [];
  }
}

export async function clearCache(): Promise<void> {
  try {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      const request = store.clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  } catch {
    /* Silently degrade */
  }
}
