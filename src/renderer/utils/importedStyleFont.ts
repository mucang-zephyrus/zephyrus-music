import type { MobilePlayerStyleKey, PlayerStyleCustomConfig } from '@/types/playerStyle';

import { inspectStyleFontWeight, type StyleFontWeight, styleFontWeightDescriptor } from './styleFontWeight';

const DB_NAME = 'zephyrus-style-fonts';
const STORE = 'fonts';
export const MAX_STYLE_FONT_BYTES = 30 * 1024 * 1024;

function withFontStore<T>(
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction(STORE, mode);
      const result = operation(transaction.objectStore(STORE));
      transaction.oncomplete = () => {
        db.close();
        resolve(result.result);
      };
      transaction.onabort = () => {
        db.close();
        reject(transaction.error);
      };
    };
  });
}

type FontSource = Pick<
  PlayerStyleCustomConfig,
  'customFontFamily' | 'customFontAssetId' | 'customFontData'
>;

type LoadedFont = { face: FontFace; weight: StyleFontWeight };
const registeredFonts = new Map<string, { source: string; loaded: Promise<LoadedFont> }>();

async function loadFontFace(family: string, bytes: ArrayBuffer): Promise<LoadedFont> {
  const face = await new FontFace(family, bytes).load();
  const weight = await inspectStyleFontWeight(bytes);
  face.weight = styleFontWeightDescriptor(weight);
  return { face, weight };
}

export async function importStyleFont(file: File, styleKey: MobilePlayerStyleKey) {
  const suffix = Array.from(crypto.getRandomValues(new Uint32Array(2)), (value) =>
    value.toString(16).padStart(8, '0')
  ).join('');
  const family = `ZephyrusStyleFont-${styleKey}-${suffix}`;
  const bytes = await file.arrayBuffer();
  const loaded = await loadFontFace(family, bytes);
  await withFontStore('readwrite', (store) => store.put(bytes, family));
  document.fonts.add(loaded.face);
  registeredFonts.set(family, { source: family, loaded: Promise.resolve(loaded) });
  return {
    customFontFamily: family,
    customFontAssetId: family,
    customFontName: file.name,
    fontWeight: loaded.weight.default
  };
}

export async function loadImportedStyleFont(config: FontSource) {
  const family = config.customFontFamily;
  const source = config.customFontAssetId || config.customFontData;
  if (!family || !source) return undefined;
  const existing = registeredFonts.get(family);
  if (existing?.source === source) {
    const { weight } = await existing.loaded;
    return registeredFonts.get(family) === existing ? { family, weight } : undefined;
  }
  const promise = (async () => {
    const data = config.customFontAssetId
      ? await withFontStore<ArrayBuffer | undefined>('readonly', (store) => store.get(source))
      : source.startsWith('data:') ? await (await fetch(source)).arrayBuffer() : undefined;
    if (!data) throw new Error('Imported font data unavailable');
    return loadFontFace(family, data);
  })();
  const pending = { source, loaded: promise };
  registeredFonts.set(family, pending);
  try {
    const { face, weight } = await promise;
    if (registeredFonts.get(family) !== pending) return undefined;
    if (existing) void existing.loaded.then((old) => document.fonts.delete(old.face), () => {});
    document.fonts.add(face);
    return { family, weight };
  } catch (error) {
    if (registeredFonts.get(family) === pending) registeredFonts.delete(family);
    throw error;
  }
}

export const hasImportedStyleFont = (id: string) =>
  withFontStore('readonly', (store) => store.count(id)).then(Boolean);
