<template>
  <div ref="host">
    <Teleport v-if="bottomLine" :to="bottomLine">
      <slot name="bottom-line" />
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { type LyricLine, type LyricLineMouseEvent } from '@applemusic-like-lyrics/core';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, watchEffect } from 'vue';

import { IncrementalAmllPlayer } from '@/utils/amllIncrementalPlayer';
import { MOBILE_AMLL_OPTIMIZE_OPTIONS } from '@/utils/amllLyricAdapter';

const props = defineProps<{
  lyricLines: LyricLine[];
  sourceKey: string;
  currentTime: number;
  playing: boolean;
  disabled: boolean;
  alignPosition: number;
  enableSpring: boolean;
  enableBlur: boolean;
  enableScale: boolean;
}>();
const emit = defineEmits<{ lineClick: [event: LyricLineMouseEvent]; linesUpdated: [] }>();
const host = ref<HTMLElement | null>(null);
const lyricPlayer = shallowRef<IncrementalAmllPlayer | null>(null);
const bottomLine = computed(() => lyricPlayer.value?.getBottomLineElement());
const onLineClick = (event: Event) => emit('lineClick', event as LyricLineMouseEvent);

defineExpose({ lyricPlayer });

onMounted(() => {
  const player = new IncrementalAmllPlayer();
  host.value?.appendChild(player.getElement());
  player.setLyricProcessConfig({ optimizeOptions: MOBILE_AMLL_OPTIMIZE_OPTIONS });
  player.setAlignAnchor('center');
  player.setWordFadeWidth(1);
  player.addEventListener('line-click', onLineClick);
  lyricPlayer.value = player;
});

watchEffect(() => {
  const player = lyricPlayer.value;
  if (!player) return;
  player.setAlignPosition(props.alignPosition);
  player.setEnableSpring(props.enableSpring);
  player.setEnableBlur(props.enableBlur);
  player.setEnableScale(props.enableScale);
  if (props.playing) player.resume();
  else player.pause();
});

watch(
  [lyricPlayer, () => props.lyricLines, () => props.sourceKey],
  ([player, lines, sourceKey]) => {
    if (!player) return;
    player.setDisplayLines(lines, sourceKey, props.currentTime, !props.enableSpring);
    emit('linesUpdated');
  }
);

watch(
  () => props.currentTime,
  (time) => lyricPlayer.value?.setCurrentTime(time)
);

watchEffect((onCleanup) => {
  const player = lyricPlayer.value;
  if (!player || props.disabled) return;
  let frame = 0;
  let previousTime: number | undefined;
  const tick = (time: number) => {
    player.update(previousTime === undefined ? 0 : time - previousTime);
    previousTime = time;
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  onCleanup(() => cancelAnimationFrame(frame));
});

onBeforeUnmount(() => {
  const player = lyricPlayer.value;
  player?.removeEventListener('line-click', onLineClick);
  player?.dispose();
});
</script>
