<template>
  <video
    v-if="url"
    :key="mediaVersion"
    ref="video"
    :src="url"
    class="section-video-background"
    :class="{ 'section-video-visible': visible }"
    preload="auto"
    :muted.prop="true"
    :defaultMuted.prop="true"
    playsinline
    disablepictureinpicture
    aria-hidden="true"
    @loadedmetadata="onMetadata"
    @canplay="sync()"
    @loadeddata="sync()"
    @seeked="sync()"
    @error="onError"
    @waiting="onBuffering"
    @stalled="onBuffering"
    @playing="sync()"
    @volumechange="silenceVideo"
  />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';

import { getSectionMvId, resolveSectionMv, useSectionVideo } from '@/composables/useSectionVideo';
import { playbackSeekRevision } from '@/hooks/MusicHook';
import { readSectionVideoAsset } from '@/services/sectionVideoStorage';
import { activeVideoSection, resolveSectionVideoClock, sectionId } from '@/utils/sectionVideo';

const emit = defineEmits<{ visibility: [shown: boolean] }>();
const { key, platform, rule, song, sections, nowTime, player } = useSectionVideo();
const hasValidSelection = computed(
  () =>
    rule.value?.enabled === true &&
    sections.value.some((section) => rule.value?.sections.includes(sectionId(section)))
);
const active = computed(() =>
  rule.value?.enabled
    ? activeVideoSection(sections.value, rule.value.sections, nowTime.value)
    : undefined
);
const activeId = computed(() => (active.value ? sectionId(active.value) : ''));
const video = ref<HTMLVideoElement>();
const url = ref('');
const visible = ref(false);
const mediaVersion = ref(0);
const resolutions = [undefined, 480, 240];
const loadTimeoutMs = 8_000;
let loadMedia: ((retry: number) => Promise<void>) | undefined;
let retryCount = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let bufferTimer: ReturnType<typeof setTimeout> | undefined;
let mediaFailed = false;
let retryable = true;
let nextDriftCheck = 0;
let pendingPlay: HTMLVideoElement | undefined;
watch(visible, (value) => emit('visibility', value));

function silenceVideo() {
  const element = video.value;
  if (!element) return;
  if (!element.defaultMuted) element.defaultMuted = true;
  if (!element.muted) element.muted = true;
  if (element.volume !== 0) element.volume = 0;
}

function hideVideo() {
  visible.value = false;
  video.value?.pause();
}

function clearBufferTimer() {
  clearTimeout(bufferTimer);
  bufferTimer = undefined;
}

function resetMedia() {
  hideVideo();
  const element = video.value;
  if (element) {
    element.removeAttribute('src');
    element.load();
  }
  url.value = '';
  mediaVersion.value++;
  nextDriftCheck = 0;
}

function retryMv() {
  if (
    !active.value ||
    retryTimer ||
    rule.value?.source !== 'mv' ||
    !loadMedia ||
    retryCount >= resolutions.length - 1
  )
    return;
  retryTimer = setTimeout(
    () => {
      retryTimer = undefined;
      if (active.value) void loadMedia?.(++retryCount);
    },
    retryCount === 0 ? 350 : 1_000
  );
}

function fail() {
  clearBufferTimer();
  mediaFailed = true;
  resetMedia();
  retryMv();
}

function onError(event: Event) {
  if (event.target === video.value && url.value) fail();
}

function onBuffering() {
  if (!active.value || mediaFailed || bufferTimer) return;
  bufferTimer = setTimeout(fail, loadTimeoutMs);
}

// Only changing the source or removing all valid selections should reload the media.
watch(
  [
    key,
    hasValidSelection,
    () => rule.value?.source,
    () => (rule.value?.source === 'local' ? rule.value.assetId : undefined)
  ],
  ([track, hasSelection, source, assetId], _, cleanup) => {
    const controller = new AbortController();
    let objectUrl = '';
    cleanup(() => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    });
    clearTimeout(retryTimer);
    retryTimer = undefined;
    clearBufferTimer();
    resetMedia();
    retryCount = 0;
    mediaFailed = false;
    retryable = true;
    loadMedia = undefined;
    if (
      !track ||
      !hasSelection ||
      (source === 'local' && !assetId) ||
      (source === 'mv' && platform.value !== 'netease')
    )
      return;
    const currentSong = song.value;
    let attempt = 0;
    loadMedia = async (retry) => {
      const revision = ++attempt;
      const isCurrent = () => !controller.signal.aborted && revision === attempt && !mediaFailed;
      mediaFailed = false;
      onBuffering();
      try {
        if (source === 'mv') {
          const mvId = await getSectionMvId(currentSong);
          if (!isCurrent()) return;
          if (!mvId) {
            retryable = false;
            retryCount = resolutions.length - 1;
            fail();
            return;
          }
          const resolved = await resolveSectionMv(mvId, resolutions[retry], controller.signal);
          if (!isCurrent()) return;
          if (resolved) url.value = resolved;
          else fail();
        } else if (assetId) {
          const asset = await readSectionVideoAsset(assetId);
          if (isCurrent() && asset) url.value = objectUrl = URL.createObjectURL(asset);
          else if (isCurrent()) fail();
        } else if (isCurrent()) fail();
      } catch {
        if (isCurrent()) fail();
      }
    };
    void loadMedia(0);
  },
  { immediate: true }
);

function onMetadata() {
  sync(true);
}

function sync(forceSeek = false) {
  const selection = active.value;
  const currentRule = rule.value;
  const element = video.value;
  if (!selection || !currentRule) {
    hideVideo();
    clearBufferTimer();
    return;
  }
  if (mediaFailed) return;
  if (!element || element.readyState < 1) {
    onBuffering();
    return;
  }
  silenceVideo();
  const clock = resolveSectionVideoClock(
    selection,
    currentRule,
    nowTime.value,
    element.duration,
    player.isPlaying
  );
  if (!clock) {
    hideVideo();
    clearBufferTimer();
    return;
  }
  const { time, playing } = clock;
  if (element.seeking && !forceSeek) {
    onBuffering();
    return;
  }

  const now = performance.now();
  const drift = Math.abs(element.currentTime - time);
  const narrowTolerance = forceSeek || !playing;
  if (
    drift > (narrowTolerance ? 0.015 : 0.65) &&
    (narrowTolerance || (element.readyState >= 2 && now >= nextDriftCheck))
  ) {
    if (forceSeek) visible.value = false;
    if (!playing) element.pause();
    nextDriftCheck = now + 1_200;
    element.currentTime = time;
    onBuffering();
    return;
  }
  if (element.seeking || element.readyState < 2 || !element.videoWidth) {
    onBuffering();
    return;
  }
  // Let the decoder catch up after a seek before correcting drift again.
  if (!element.paused && playing && element.readyState < 3) onBuffering();
  else clearBufferTimer();
  visible.value = true;
  element.playbackRate = player.playbackRate;
  if (!playing) {
    element.pause();
  } else if (element.paused && pendingPlay !== element) {
    pendingPlay = element;
    onBuffering();
    void element
      .play()
      .catch((error: DOMException) => {
        if (video.value === element && url.value && active.value && error.name !== 'AbortError')
          fail();
      })
      .finally(() => {
        if (pendingPlay === element) pendingPlay = undefined;
      });
  }
}

watch(
  video,
  () => {
    silenceVideo();
    sync();
  },
  { flush: 'post' }
);
watch(
  [
    activeId,
    nowTime,
    () => player.isPlaying,
    () => player.playbackRate,
    playbackSeekRevision,
    () => rule.value?.offset
  ],
  (
    [section, , , , seekRevision, offset],
    [previousSection, , , , previousSeekRevision, previousOffset]
  ) => {
    if (!section) {
      clearTimeout(retryTimer);
      retryTimer = undefined;
    } else if (!previousSection && mediaFailed && rule.value?.source === 'mv') {
      // Re-entering a selected range gives an exhausted transport attempt another chance.
      if (retryCount >= resolutions.length - 1 && retryable) {
        retryCount = 0;
        void loadMedia?.(0);
      } else retryMv();
    }
    sync(
      section !== previousSection ||
        seekRevision !== previousSeekRevision ||
        offset !== previousOffset
    );
  }
);

onBeforeUnmount(() => {
  clearBufferTimer();
  clearTimeout(retryTimer);
  resetMedia();
});
</script>

<style scoped>
.section-video-background {
  position: absolute;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: brightness(0.58);
  opacity: 0;
  pointer-events: none;
}
.section-video-visible {
  opacity: 1;
}
</style>
