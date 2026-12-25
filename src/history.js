const DB_NAME = 'giflab-local-creations';
const DB_VERSION = 1;
const STORE = 'creations';
const MAX_ITEMS = 12;

function openDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('IndexedDB not available'));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

function txRequest(mode, fn) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    let result;
    try { result = fn(store); } catch (err) { db.close(); reject(err); return; }
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onerror = () => { const err = tx.error; db.close(); reject(err); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('Transaction aborted')); };
  }));
}

export async function listCreations() {
  const all = await new Promise((resolve, reject) => {
    openDB().then(db => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).getAll();
      let items = [];
      req.onsuccess = () => { items = req.result || []; };
      tx.oncomplete = () => { db.close(); resolve(items); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    }).catch(reject);
  });
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

export async function putCreation(record) {
  await txRequest('readwrite', store => store.put(record));
  const all = await listCreations();
  if (all.length > MAX_ITEMS) {
    const toRemove = all.slice(MAX_ITEMS);
    await txRequest('readwrite', store => { toRemove.forEach(r => store.delete(r.id)); });
  }
}

export async function removeCreation(id) {
  return txRequest('readwrite', store => store.delete(id));
}

export async function clearCreations() {
  return txRequest('readwrite', store => store.clear());
}

export const HISTORY_LIMIT = MAX_ITEMS;
