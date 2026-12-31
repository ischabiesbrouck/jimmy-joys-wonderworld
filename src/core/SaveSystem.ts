import { SAVE } from '../config/gameplay';
import type { EventBus } from './EventBus';

/**
 * A system that contributes a section to the save file.
 * `apply` receives untrusted data (it came from disk) and must validate it.
 */
export interface SaveProvider {
  collect(): unknown;
  apply(data: unknown): void;
}

/** What is stored: gameplay state only, never personal information. */
interface SaveRecord {
  version: number;
  savedAt: number;
  sections: Record<string, unknown>;
}

function isSaveRecord(value: unknown): value is SaveRecord {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Partial<SaveRecord>;
  return typeof v.version === 'number' && typeof v.sections === 'object' && v.sections !== null;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = indexedDB.open(SAVE.dbName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SAVE.storeName)) db.createObjectStore(SAVE.storeName);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
}

/**
 * Local-only save system (IndexedDB). Falls back to memory if storage is
 * unavailable (e.g. some private-browsing modes) so the game always runs.
 */
export class SaveSystem {
  private db: IDBDatabase | null = null;
  private memoryRecord: SaveRecord | null = null;
  private readonly providers = new Map<string, SaveProvider>();
  private readonly events: EventBus;
  private sinceSave = 0;
  private saving = false;
  /** Something changed while a save was being written: write once more. */
  private again = false;

  constructor(events: EventBus) {
    this.events = events;
  }

  get persistent(): boolean {
    return this.db !== null;
  }

  async init(): Promise<void> {
    try {
      this.db = await openDatabase();
    } catch (err) {
      console.warn('[SaveSystem] IndexedDB unavailable; progress lasts only this session.', err);
      this.db = null;
    }
  }

  register(section: string, provider: SaveProvider): void {
    this.providers.set(section, provider);
  }

  /** Called every playing frame; autosaves on a relaxed interval. */
  tick(dt: number): void {
    this.sinceSave += dt;
    if (this.sinceSave >= SAVE.autosaveSeconds) {
      this.sinceSave = 0;
      void this.saveAll();
    }
  }

  async saveAll(): Promise<boolean> {
    if (this.saving) {
      this.again = true;
      return false;
    }
    this.saving = true;
    this.again = false;
    const sections: Record<string, unknown> = {};
    for (const [name, provider] of this.providers) {
      try {
        sections[name] = provider.collect();
      } catch (err) {
        console.warn(`[SaveSystem] could not collect "${name}"`, err);
      }
    }
    const record: SaveRecord = { version: SAVE.version, savedAt: Date.now(), sections };
    let ok = true;
    try {
      if (this.db) {
        const store = this.db.transaction(SAVE.storeName, 'readwrite').objectStore(SAVE.storeName);
        await requestToPromise(store.put(record, SAVE.slot));
      } else {
        this.memoryRecord = record;
      }
    } catch (err) {
      console.warn('[SaveSystem] save failed', err);
      ok = false;
    } finally {
      this.saving = false;
    }
    this.sinceSave = 0;
    this.events.emit('save:written', { ok });
    if (this.again) return this.saveAll();
    return ok;
  }

  async loadAll(): Promise<boolean> {
    let record: SaveRecord | null = this.memoryRecord;
    if (this.db) {
      try {
        const store = this.db.transaction(SAVE.storeName, 'readonly').objectStore(SAVE.storeName);
        const raw = await requestToPromise<unknown>(store.get(SAVE.slot));
        record = isSaveRecord(raw) ? raw : null;
      } catch (err) {
        console.warn('[SaveSystem] load failed', err);
        record = null;
      }
    }
    // Future phases add migrations here; unknown versions are ignored rather than crashing.
    const found = record !== null && record.version === SAVE.version;
    if (found && record) {
      for (const [name, provider] of this.providers) {
        if (!(name in record.sections)) continue;
        try {
          provider.apply(record.sections[name]);
        } catch (err) {
          console.warn(`[SaveSystem] could not apply "${name}"`, err);
        }
      }
    }
    this.events.emit('save:loaded', { found });
    return found;
  }

  /** Wipe the save slot (Parent Settings "reset save" uses this in Phase 7). */
  async reset(): Promise<void> {
    this.memoryRecord = null;
    if (!this.db) return;
    const store = this.db.transaction(SAVE.storeName, 'readwrite').objectStore(SAVE.storeName);
    await requestToPromise(store.delete(SAVE.slot));
  }

  dispose(): void {
    this.db?.close();
    this.db = null;
  }
}
