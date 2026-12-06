import type { SectionVideoRule } from '@/utils/sectionVideo';

const RULES = 'rules';
const ASSETS = 'videos';
let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('zephyrus-section-video', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(RULES);
      request.result.createObjectStore(ASSETS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      database = undefined;
      reject(request.error);
    };
  }));
}

async function transaction<T>(
  stores: string[],
  mode: IDBTransactionMode,
  action: (tx: IDBTransaction) => () => T
) {
  const db = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    tx.onabort = () => reject(tx.error ?? new Error('Storage aborted'));
    try {
      const result = action(tx);
      tx.oncomplete = () => resolve(result());
    } catch (error) {
      tx.abort();
      reject(error);
    }
  });
}

export const readSectionVideoRule = (key: string) =>
  transaction<SectionVideoRule | undefined>([RULES], 'readonly', (tx) => {
    const request = tx.objectStore(RULES).get(key);
    return () => request.result;
  });
export const readSectionVideoAsset = (id: string) =>
  transaction<Blob | undefined>([ASSETS], 'readonly', (tx) => {
    const request = tx.objectStore(ASSETS).get(id);
    return () => request.result;
  });
export const listSectionVideoRules = () =>
  transaction<Record<string, SectionVideoRule>>([RULES], 'readonly', (tx) => {
    const store = tx.objectStore(RULES);
    const keys = store.getAllKeys();
    const values = store.getAll();
    return () => Object.fromEntries(keys.result.map((key, index) => [key, values.result[index]]));
  });
export async function writeSectionVideoRule(key: string, rule: SectionVideoRule, asset?: File) {
  // IndexedDB cannot clone reactive arrays passed in by the player settings.
  const record: SectionVideoRule = {
    enabled: rule.enabled,
    source: rule.source,
    offset: rule.offset,
    sections: [...rule.sections],
    ...(rule.followClimax === true ? { followClimax: true } : {}),
    assetId: rule.assetId,
    assetName: rule.assetName
  };
  await transaction([RULES, ASSETS], 'readwrite', (tx) => {
    if (asset && rule.assetId) tx.objectStore(ASSETS).put(asset, rule.assetId);
    const rules = tx.objectStore(RULES);
    if (asset) {
      const previous = rules.get(key);
      previous.onsuccess = () => {
        const oldId = previous.result?.assetId;
        if (oldId && oldId !== rule.assetId) tx.objectStore(ASSETS).delete(oldId);
      };
    }
    rules.put(record, key);
    return () => undefined;
  });
  window.dispatchEvent(new CustomEvent('section-video-settings-updated', { detail: key }));
}
export async function mergeSectionVideoRules(rules: Record<string, SectionVideoRule>) {
  await transaction([RULES], 'readwrite', (tx) => {
    const store = tx.objectStore(RULES);
    Object.entries(rules).forEach(([key, value]) => store.put(value, key));
    return () => undefined;
  });
}

export const hasSectionVideoAsset = (id: string) =>
  transaction<boolean>([ASSETS], 'readonly', (tx) => {
    const request = tx.objectStore(ASSETS).count(id);
    return () => Boolean(request.result);
  });
