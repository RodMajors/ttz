import { type PositioningSaveInput, positioningSaveSchema } from "@ttz/contracts/positioning";

const TABLE = "drafts";
let connection: Promise<IDBDatabase> | undefined;

function openDrafts() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("ttz-positioning", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return connection;
}

export async function readPositioningDraft(key: string) {
  const db = await openDrafts();
  return new Promise<PositioningSaveInput | null>((resolve, reject) => {
    const req = db.transaction(TABLE).objectStore(TABLE).get(key);
    req.onsuccess = () => {
      const result = positioningSaveSchema.safeParse(req.result);
      resolve(result.success ? result.data : null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function writePositioningDraft(key: string, value: PositioningSaveInput | null) {
  const db = await openDrafts();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(TABLE, "readwrite");
    const store = tx.objectStore(TABLE);
    if (value) store.put(value, key);
    else store.delete(key);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}
