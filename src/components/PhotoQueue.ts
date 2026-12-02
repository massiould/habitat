// File d'envoi des photos, persistée dans IndexedDB : rien n'est perdu si le réseau coupe.
import { withLease } from "./useLeaseId";

export type QueueItem = {
  localId: string;
  inventoryId: string;
  /** bail de la page au moment de la prise (absent pour les photos mises en file avant l'étape 2) */
  leaseId?: string | null;
  sectionKey: string;
  phase: "ENTREE" | "SORTIE";
  blob: Blob;
  takenAt: string;
  caption?: string;
  /** Erreur définitive (ex. refus du serveur) : la photo est mise de côté. */
  error?: string;
};

export class PermanentUploadError extends Error {}
export type Uploader = (item: QueueItem) => Promise<void>;

const STORE = "queue";

export class PhotoQueue {
  private dbp: Promise<IDBDatabase>;
  private running = false;
  private listeners = new Set<() => void>();

  constructor(private uploader: Uploader, dbName = "habitat-photos") {
    this.dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(dbName, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "localId" });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.dbp;
    return new Promise((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  subscribe(cb: () => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
  private emit() {
    this.listeners.forEach((l) => l());
  }

  async enqueue(item: QueueItem) {
    await this.tx("readwrite", (s) => s.put(item));
    this.emit();
  }
  async items(): Promise<QueueItem[]> {
    return this.tx("readonly", (s) => s.getAll() as IDBRequest<QueueItem[]>);
  }
  async pending(): Promise<number> {
    return (await this.items()).filter((i) => !i.error).length;
  }
  async remove(localId: string) {
    await this.tx("readwrite", (s) => s.delete(localId));
    this.emit();
  }

  /** Une passe d'envoi ; s'arrête à la première erreur (réseau probablement coupé). */
  async process(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (const it of await this.items()) {
        if (it.error) continue;
        try {
          await this.uploader(it);
        } catch (e) {
          if (e instanceof PermanentUploadError) {
            await this.tx("readwrite", (s) => s.put({ ...it, error: e.message }));
            this.emit();
            continue;
          }
          break;
        }
        await this.tx("readwrite", (s) => s.delete(it.localId));
        this.emit();
      }
    } finally {
      this.running = false;
    }
  }
}

/** Abonne `cb` aux changements de la file ; retourne la fonction de désabonnement. */
export function watchQueue(q: PhotoQueue, cb: () => void): () => void {
  const unsub = q.subscribe(cb);
  return () => {
    unsub();
  };
}

async function check(r: Response, step: string) {
  if (r.ok) return;
  const msg = (await r.json().catch(() => ({})))?.error ?? `${step} : erreur ${r.status}`;
  if ([400, 403, 404, 409, 413].includes(r.status)) throw new PermanentUploadError(msg);
  throw new Error(msg);
}

export const httpUploader: Uploader = async (it) => {
  const pr = await fetch(withLease("/api/photos/presign", it.leaseId ?? null), { method: "POST", body: JSON.stringify({ inventoryId: it.inventoryId, sectionKey: it.sectionKey, phase: it.phase }) });
  await check(pr, "préparation");
  const { key, url } = await pr.json();
  const put = await fetch(url, { method: "PUT", body: it.blob, headers: { "content-type": "image/jpeg" } });
  if (!put.ok) throw new Error(`upload ${put.status}`);
  const reg = await fetch(withLease("/api/photos", it.leaseId ?? null), { method: "POST", body: JSON.stringify({ key, inventoryId: it.inventoryId, sectionKey: it.sectionKey, phase: it.phase, takenAt: it.takenAt, caption: it.caption }) });
  await check(reg, "enregistrement");
};

let shared: PhotoQueue | null = null;
export function sharedQueue(): PhotoQueue {
  if (!shared) {
    shared = new PhotoQueue(httpUploader);
    let delay = 2000;
    const tick = async () => {
      await shared!.process();
      const n = await shared!.pending();
      delay = n ? Math.min(delay * 2, 60000) : 2000;
      setTimeout(tick, n ? delay : 3000);
    };
    window.addEventListener("online", () => shared!.process());
    setTimeout(tick, 500);
  }
  return shared;
}
