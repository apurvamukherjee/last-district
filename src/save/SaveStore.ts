import { openDB, type IDBPDatabase } from 'idb';
import type { Snapshot } from '../sim/types';

export type Slot = 'checkpoint' | 'manual';

export interface SaveEntry {
  slot: Slot;
  snapshot: Snapshot;
}

/** Saves live in IndexedDB in this browser. The game only talks to this interface. */
export interface SaveStore {
  write(slot: Slot, s: Snapshot): Promise<void>;
  read(slot: Slot): Promise<Snapshot | null>;
  latest(): Promise<SaveEntry | null>;
  clear(): Promise<void>;
}

const DB = 'last-district';
const STORE = 'saves';

export class IdbSaveStore implements SaveStore {
  private db: Promise<IDBPDatabase>;

  constructor() {
    this.db = openDB(DB, 1, {
      upgrade(db) {
        db.createObjectStore(STORE);
      },
    });
    // Ask the browser not to evict saves under storage pressure. It may say no; saves still work.
    void navigator.storage?.persist?.().catch(() => false);
  }

  async write(slot: Slot, s: Snapshot): Promise<void> {
    await (await this.db).put(STORE, s, slot);
  }

  async read(slot: Slot): Promise<Snapshot | null> {
    const s = (await (await this.db).get(STORE, slot)) as Snapshot | undefined;
    return s && s.version === 1 ? s : null;
  }

  async latest(): Promise<SaveEntry | null> {
    const [c, m] = await Promise.all([this.read('checkpoint'), this.read('manual')]);
    if (!c && !m) return null;
    if (!m || (c && c.savedAt >= m.savedAt)) return { slot: 'checkpoint', snapshot: c! };
    return { slot: 'manual', snapshot: m };
  }

  async clear(): Promise<void> {
    await (await this.db).clear(STORE);
  }
}

/** Fallback when IndexedDB is unavailable (some private windows): saves last for the session only. */
export class MemorySaveStore implements SaveStore {
  private map = new Map<Slot, Snapshot>();
  async write(slot: Slot, s: Snapshot): Promise<void> {
    this.map.set(slot, structuredClone(s));
  }
  async read(slot: Slot): Promise<Snapshot | null> {
    return this.map.get(slot) ?? null;
  }
  async latest(): Promise<SaveEntry | null> {
    const c = this.map.get('checkpoint');
    const m = this.map.get('manual');
    if (!c && !m) return null;
    if (!m || (c && c.savedAt >= m.savedAt)) return { slot: 'checkpoint', snapshot: c! };
    return { slot: 'manual', snapshot: m };
  }
  async clear(): Promise<void> {
    this.map.clear();
  }
}
