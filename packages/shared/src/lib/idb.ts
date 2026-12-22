import { get, set, entries, createStore, promisifyRequest } from 'idb-keyval';

/** An IndexedDB store for this app. Failed reads resolve empty; failed writes reject. */
export const idbStore = (name: string, database = `${__APP_NAME__}-${name}`) => {
  const store = createStore(database, name);
  let filling: IDBTransaction | null = null;
  return {
    get: <T>(key: string): Promise<T | undefined> => get<T>(key, store).catch(() => undefined),
    set: (key: string, value: unknown): Promise<void> => set(key, value, store),
    entries: (): Promise<[string, unknown][]> => entries<string>(store).catch(() => []),
    /** Swaps the whole content, or keeps the old one. Each put is its own task unless `urgent`. */
    replace: (records: [string, unknown][], urgent = false): Promise<void> => {
      // Nothing queued behind a running swap lands at page exit, and this one makes it pointless.
      filling?.abort();
      filling = null;
      return store('readwrite', async (target) => {
        const { transaction } = target;
        filling = transaction;
        try {
          target.clear();
          for (const [key, value] of records) {
            const put = target.put(value, key);
            if (!urgent) await promisifyRequest(put);
          }
          transaction.commit();
          filling = null;
        } catch (e) {
          if (filling === transaction) {
            filling = null;
            transaction.abort();
          }
          throw e;
        }
        return promisifyRequest(transaction);
      });
    },
  };
};
