import { shallowRef, watch } from 'vue';

import type { PlayerStyleCustomConfig } from '@/types/playerStyle';
import { loadImportedStyleFont } from '@/utils/importedStyleFont';

export function useImportedStyleFont(config: () => PlayerStyleCustomConfig) {
  const font = shallowRef<Awaited<ReturnType<typeof loadImportedStyleFont>>>();
  watch(
    [
      () => config().mode,
      () => config().builtinFontId,
      () => config().customFontFamily,
      () => config().customFontAssetId,
      () => config().customFontData
    ],
    ([mode, builtin, family], _, onCleanup) => {
      font.value = undefined;
      if (mode !== 'custom' || builtin || !family) return;
      let stale = false;
      onCleanup(() => {
        stale = true;
      });
      void loadImportedStyleFont(config()).then(
        (loaded) => {
          if (!stale) font.value = loaded;
        },
        (error) => {
          if (!stale) console.warn('[StyleFont] Load failed:', error);
        }
      );
    },
    { immediate: true }
  );
  return font;
}
