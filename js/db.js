// Kleiner Helfer rund um IndexedDB, die Datenbank, die jeder Browser
// eingebaut hat. Alle Karten bleiben so auf dem eigenen Gerät.

const DB_NAME = 'lernkiste';
const DB_VERSION = 1;
export const STORES = ['decks', 'cards', 'reviews', 'meta'];

let dbPromise = null;

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('decks')) db.createObjectStore('decks', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('cards')) {
        const s = db.createObjectStore('cards', { keyPath: 'id' });
        s.createIndex('deckId', 'deckId');
      }
      if (!db.objectStoreNames.contains('reviews')) {
        const s = db.createObjectStore('reviews', { keyPath: 'id' });
        s.createIndex('cardId', 'cardId');
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Die Datenbank ist blockiert. Bitte andere Tabs der App schließen.'));
  });
  return dbPromise;
}

export async function getAll(store) {
  const db = await openDb();
  return promisify(db.transaction(store, 'readonly').objectStore(store).getAll());
}

// Führt mehrere Änderungen in einem Rutsch aus.
// ops: [{ store, put: obj }] oder [{ store, del: id }]
export async function write(ops) {
  if (!ops.length) return;
  const db = await openDb();
  const names = [...new Set(ops.map((o) => o.store))];
  const tx = db.transaction(names, 'readwrite');
  for (const op of ops) {
    const s = tx.objectStore(op.store);
    if (op.put !== undefined) s.put(op.put);
    else if (op.del !== undefined) s.delete(op.del);
  }
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Speichern abgebrochen'));
  });
}
