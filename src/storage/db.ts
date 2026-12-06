const DB_NAME = 'gtidle3d';
const STORE = 'saves';
const KEY = 'main';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveGame(json: string, meta: Record<string, unknown> = {}): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ json, at: Date.now(), ...meta }, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    localStorage.setItem('gtidle3d.backup', json);
  } catch {
    localStorage.setItem('gtidle3d.backup', json);
  }
}

export async function loadGame(): Promise<string | null> {
  try {
    const db = await open();
    const value = await new Promise<{ json: string } | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(KEY);
      req.onsuccess = () => resolve(req.result as { json: string } | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (value?.json) return value.json;
  } catch {
    /* fallthrough */
  }
  return localStorage.getItem('gtidle3d.backup');
}

export async function clearSave(): Promise<void> {
  try {
    const db = await open();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(KEY);
      tx.oncomplete = () => resolve();
    });
    db.close();
  } catch {
    /* ignore */
  }
  localStorage.removeItem('gtidle3d.backup');
}
