// The graph snapshot only holds URLs. Keep the image bytes separately so reading the
// graph or saving a new expansion never copies its artwork collection.
const DATABASE = 'constellation-artwork';
const IMAGES = 'images';
const LIMIT_BYTES = 512 * 1024 * 1024;
const TRIM_BYTES = LIMIT_BYTES - 16 * 1024 * 1024;

type Entry = { blob: Blob; savedAt: number };
type StoredArtwork = Entry & { url: string };
let opening: Promise<IDBDatabase | null> | undefined;

function database(): Promise<IDBDatabase | null> {
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(IMAGES).createIndex('savedAt', 'savedAt');
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          opening = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(() => null);
  }
  return opening;
}

/** Look up the preferred size first. Stop reading as soon as one candidate is present. */
export async function readArtwork(urls: string[]): Promise<StoredArtwork | undefined> {
  const db = await database();
  if (!db || !urls.length) return;
  return new Promise<StoredArtwork | undefined>((resolve, reject) => {
    const tx = db.transaction(IMAGES);
    const store = tx.objectStore(IMAGES);
    let next = 0;
    const lookup = () => {
      const url = urls[next++];
      const request = store.get(url);
      request.onsuccess = () => {
        const entry = request.result as Entry | undefined;
        if (entry) resolve({ ...entry, url });
        else if (next === urls.length) resolve(undefined);
        else lookup();
      };
    };
    tx.onabort = () => reject(tx.error);
    lookup();
  }).catch(() => undefined);
}

/** Insert and trim in one transaction so concurrent requests and restarts keep the budget exact. */
export async function storeArtwork(url: string, blob: Blob): Promise<void> {
  if (!blob.size || blob.size > TRIM_BYTES) return;
  const db = await database();
  if (!db) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IMAGES, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore(IMAGES);
    // URLs are string keys. This numeric key holds the byte count and has no savedAt index entry.
    const total = store.get(0);
    const previous = store.get(url);
    previous.onsuccess = () => {
      const old = previous.result as Entry | undefined;
      let used = (total.result ?? 0) + blob.size - (old?.blob.size ?? 0);
      store.put({ blob, savedAt: Date.now() } satisfies Entry, url);
      if (used <= LIMIT_BYTES) {
        store.put(used, 0);
        return;
      }
      const oldest = store.index('savedAt').openCursor();
      oldest.onsuccess = () => {
        const cursor = oldest.result;
        if (cursor && used > TRIM_BYTES) {
          used -= (cursor.value as Entry).blob.size;
          cursor.delete();
          cursor.continue();
        } else store.put(used, 0);
      };
    };
  }).catch(() => {});
}
