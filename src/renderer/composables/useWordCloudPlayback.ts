import { computed } from 'vue';

import { useWordTimedPlayback } from '@/composables/useWordTimedPlayback';
import { playMusic, projectedLyricSongKey } from '@/hooks/MusicHook';
import { lyricSongKey } from '@/services/lyricMergePolicy';
import { providerCloudInputs, ttmlCloudInputs } from '@/utils/wordCloudInput';
export function useWordCloudPlayback(forFlashLyrics = false) {
  const playback = useWordTimedPlayback();
  const inputs = computed(() => {
    if (playback.usingTtml.value && playback.lyric.value)
      return ttmlCloudInputs(playback.lyric.value);
    if (
      forFlashLyrics &&
      (!playMusic.value || projectedLyricSongKey.value !== lyricSongKey(playMusic.value))
    ) {
      return [];
    }
    return providerCloudInputs(playback.displayLines.value, playback.source.value, {
      blankEndsAreReliable: !forFlashLyrics
    });
  });
  return { inputs, time: playback.correctedTime };
}
