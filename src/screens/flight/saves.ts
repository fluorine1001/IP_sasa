/*
 * Saved mission progress (user, 2026-12-02): the plan being built and every flight on record,
 * kept per mission until the player saves again or clears it. Ctrl+S in a mission saves; the
 * mission opens from its save next time.
 *
 * Flights carry their recorded frames (for replay), which can run to megabytes, so saves live
 * in IndexedDB, not localStorage. Without IndexedDB (private windows, some embeds) saving
 * reports that it could not save and the game plays on as before.
 */
import type { Trial } from '../../world/evidence';
import type { RoutePlan } from '../../world/types';

export type MissionSave = {
  stageId: string;
  plan: RoutePlan;
  trials: Trial[];
  /** Epoch milliseconds. */
  savedAt: number;
};

const DB = 'apollo-saves';
const STORE = 'missions';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE))
        req.result.createObjectStore(STORE, { keyPath: 'stageId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = act(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function loadMission(stageId: string): Promise<MissionSave | undefined> {
  try {
    return (await run('readonly', (s) => s.get(stageId))) as MissionSave | undefined;
  } catch {
    return undefined;
  }
}

/** Resolves true when stored. */
export async function saveMission(save: MissionSave): Promise<boolean> {
  try {
    // Plain data only: structured clone drops nothing the replay needs.
    await run('readwrite', (s) => s.put(structuredClone(save)));
    return true;
  } catch {
    return false;
  }
}

export async function clearMission(stageId: string): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(stageId));
  } catch {
    /* nothing stored */
  }
}

/** Ids of every mission with a save (for the mission list). */
export async function savedMissionIds(): Promise<Set<string>> {
  try {
    return new Set((await run('readonly', (s) => s.getAllKeys())) as string[]);
  } catch {
    return new Set();
  }
}
