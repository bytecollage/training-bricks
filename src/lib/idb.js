/**
 * A minimal key-value store on IndexedDB, for what does not fit in
 * localStorage (a session's samples, #36). Every operation is optional: with
 * IndexedDB blocked or missing, get gives undefined and writes are skipped.
 */
const DB = 'training-bricks';
const STORE = 'kv';

const OLD_DB = 'brickwise'; // the app's former name

let opening = null;
let database = null;
function open() {
  opening ??= new Promise((resolve, reject) => {
    let created = false;
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { created = true; req.result.createObjectStore(STORE); };
    req.onsuccess = () => {
      database = req.result;
      (created ? migrateFrom(OLD_DB, database) : Promise.resolve()).then(() => resolve(database));
    };
    req.onerror = () => reject(req.error);
  });
  return opening;
}

/** Copies the entries of the database the app used under its former name, then deletes it. Never fails. */
function migrateFrom(name, target) {
  return new Promise((resolve) => {
    const req = indexedDB.open(name);
    req.onupgradeneeded = () => req.transaction.abort(); // it did not exist: do not create it
    req.onerror = () => resolve();
    req.onsuccess = () => {
      const old = req.result;
      const done = () => { old.close(); indexedDB.deleteDatabase(name); resolve(); };
      try {
        const src = old.transaction(STORE, 'readonly').objectStore(STORE);
        const keys = src.getAllKeys();
        const values = src.getAll();
        values.onsuccess = () => {
          const dst = target.transaction(STORE, 'readwrite');
          keys.result.forEach((k, i) => dst.objectStore(STORE).put(values.result[i], k));
          dst.oncomplete = done;
          dst.onerror = dst.onabort = done;
        };
        values.onerror = done;
      } catch {
        done();
      }
    };
  });
}

/** With the database open a write starts at once and commits right away: on pagehide there is no later. */
async function run(mode, op) {
  try {
    const db = database ?? await open();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      if (mode === 'readwrite') tx.commit?.();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return undefined; // optional
  }
}

export const idbStore = {
  get: (key) => run('readonly', (s) => s.get(key)),
  set: (key, value) => run('readwrite', (s) => s.put(value, key)),
  del: (key) => run('readwrite', (s) => s.delete(key)),
};
