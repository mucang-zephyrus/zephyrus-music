import { computed, onUnmounted, ref } from 'vue';

import { useImportedStyleFont } from '@/composables/useImportedStyleFont';
import {
  createPlayerStyleConfig,
  resolvePlayerStyleConfig,
  resolvePlayerStyleEffects
} from '@/config/playerStyleConfig';
import type { MobilePlayerStyleKey, PlayerStyleCustomConfig } from '@/types/playerStyle';
import { ensureFontLoaded } from '@/utils/fontLoader';
import { resolveStyleFontWeight } from '@/utils/styleFontWeight';

export function useStyleCustomConfig(styleKey: MobilePlayerStyleKey) {
  const savedConfig = ref<PlayerStyleCustomConfig>(resolvePlayerStyleConfig(styleKey));

  function load() {
    try {
      const saved = localStorage.getItem('music-full-config');
      const parsed = saved ? JSON.parse(saved) : {};
      savedConfig.value = resolvePlayerStyleConfig(styleKey, parsed.styleCustomConfig?.[styleKey]);
      if (savedConfig.value.mode === 'custom' && savedConfig.value.builtinFontId) {
        void ensureFontLoaded(savedConfig.value.builtinFontId);
      }
    } catch {
      savedConfig.value = resolvePlayerStyleConfig(styleKey);
    }
  }

  load();

  const importedFont = useImportedStyleFont(() => savedConfig.value);

  const handler = () => load();
  window.addEventListener('music-full-config-updated', handler);
  window.addEventListener('storage', handler);
  onUnmounted(() => {
    window.removeEventListener('music-full-config-updated', handler);
    window.removeEventListener('storage', handler);
  });

  const isCustom = computed(() => savedConfig.value.mode === 'custom');
  const config = computed(() =>
    isCustom.value
      ? {
          ...savedConfig.value,
          customFontFamily: importedFont.value?.family,
          fontWeight: resolveStyleFontWeight(
            savedConfig.value.fontWeight ?? 600,
            importedFont.value?.weight
          ),
          wordDropFontWeight: resolveStyleFontWeight(
            savedConfig.value.wordDropFontWeight ?? 900,
            importedFont.value?.weight
          )
        }
      : {
          ...createPlayerStyleConfig(styleKey),
          ...(styleKey === 'flashLyrics'
            ? {
                flashReduceMotion: savedConfig.value.flashReduceMotion,
                climaxJumpSync: savedConfig.value.climaxJumpSync,
                shaderTint: savedConfig.value.shaderTint,
                flashWholeLine: savedConfig.value.flashWholeLine
              }
            : {})
        }
  );
  const effects = computed(() => resolvePlayerStyleEffects(styleKey, savedConfig.value));

  return { config, effects, isCustom, reload: load };
}
