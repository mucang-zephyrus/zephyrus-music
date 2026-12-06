<template>
  <div
    ref="rootRef"
    class="scrolling-lyrics amll-scrolling-lyrics"
    :class="[
      config.theme,
      `align-${lyricAlignment}`,
      {
        'select-mode': selectMode,
        'is-interacting': isPointerScrolling,
        'android-lite': androidNative
      }
    ]"
    @pointerdown.capture="handlePointerDown"
    @pointermove.capture="handlePointerMove"
    @pointerup.capture="handlePointerEnd"
    @pointercancel.capture="handlePointerCancel"
    @wheel="notifyScrollActivity"
    @touchstart.stop
    @touchmove.stop="notifyScrollActivity"
    @touchend.stop
    @touchcancel.stop
  >
    <Transition name="lyrics-loading">
      <div
        v-if="showPreparingOverlay && hasSourceLyrics"
        class="lyrics-loading-overlay"
        aria-live="polite"
      >
        <i class="ri-loader-4-line" aria-hidden="true"></i>
      </div>
    </Transition>

    <div v-if="renderAmllPlayer && props.backCloses" class="lyrics-dismiss-zones">
      <button
        v-if="lyricAlignment !== 'left'"
        type="button"
        class="lyrics-dismiss-zone lyrics-dismiss-zone-left"
        aria-label="返回大字歌词"
        tabindex="-1"
        @click.stop="handleDismissZoneClick"
      ></button>
      <button
        v-if="lyricAlignment !== 'right'"
        type="button"
        class="lyrics-dismiss-zone lyrics-dismiss-zone-right"
        aria-label="返回大字歌词"
        tabindex="-1"
        @click.stop="handleDismissZoneClick"
      ></button>
    </div>

    <incremental-amll-lyrics
      v-if="renderAmllPlayer"
      ref="playerRef"
      class="amll-player"
      :style="scrollPlayerStyle"
      :lyric-lines="amllLines"
      :source-key="lyricSourceKey"
      :current-time="currentTimeMs"
      :disabled="amllDisabled"
      :playing="isPlaying && !amllDisabled"
      :align-position="lyricAlignPosition"
      :enable-spring="springEnabled"
      :enable-blur="blurEnabled"
      :enable-scale="!androidNative && !reduceMotion"
      @line-click="handleLineClick"
      @lines-updated="syncSelectionDecorations"
    >
      <template #bottom-line>
        <lyric-merge-notice :visible="!playback.usingTtml.value && !selectMode" />
      </template>
    </incremental-amll-lyrics>

    <div v-else-if="hasSourceLyrics" class="lyric-transition-placeholder" aria-hidden="true">
      {{ transitionLyricText }}
    </div>

    <button
      v-else
      type="button"
      class="empty-lyrics"
      :aria-label="t('player.lrc.noLrc')"
      @click.stop="emit('close')"
    >
      {{ t('player.lrc.noLrc') }}
    </button>

    <Transition name="toast">
      <div v-if="toastMsg" class="lyric-toast">
        <i class="ri-information-line"></i>
        <span>{{ toastMsg }}</span>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import '@applemusic-like-lyrics/core/style.css';

import type {
  LyricLine,
  LyricLineMouseEvent,
  LyricPlayer as CoreLyricPlayer
} from '@applemusic-like-lyrics/core';
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import IncrementalAmllLyrics from '@/components/lyric/IncrementalAmllLyrics.vue';
import LyricMergeNotice from '@/components/lyric/LyricMergeNotice.vue';
import { useLyricSelectionSurface } from '@/composables/useLyricSelectionSurface';
import { useMeasuredLyricMount } from '@/composables/useMeasuredLyricMount';
import { useMobilePlayerTransition } from '@/composables/useMobilePlayerTransition';
import { useWordTimedPlayback } from '@/composables/useWordTimedPlayback';
import { projectedLyricSongKey } from '@/hooks/MusicHook';
import {
  aiLyricTranslationEnabled,
  lyricOptions,
  useAiLyricTranslation
} from '@/services/aiLyricTranslation';
import { isAndroidNative } from '@/services/androidNative';
import { audioService } from '@/services/audioService';
import { currentLyricMergeContext, lyricSongKey } from '@/services/lyricMergePolicy';
import { registerMobileBackLayer } from '@/services/mobileBackStack';
import { useAmllStore } from '@/store/modules/amll';
import { usePlayerStore } from '@/store/modules/player';
import { DEFAULT_LYRIC_CONFIG, type LyricConfig, normalizeLyricAlignment } from '@/types/lyric';
import type { SelectedLyric } from '@/types/share';
import { amllLineIdentity } from '@/utils/amllIncrementalPlayer';
import { followAmllLayout } from '@/utils/amllLayoutFollow';
import {
  type IndexedAmllLyricLine,
  lyricLineText,
  providerLyricsToAmll,
  ttmlLyricsToAmll
} from '@/utils/amllLyricAdapter';
import { ensureFontLoaded, getFontFamily } from '@/utils/fontLoader';
import { formatLyricsForCopy } from '@/utils/lyricCopy';
import { acquirePlayerResource } from '@/utils/playerResourceDiagnostics';

let scrollingLyricsInstanceId = 0;

const props = withDefaults(
  defineProps<{ backCloses?: boolean; active?: boolean; followLayout?: boolean }>(),
  { backCloses: false, active: true, followLayout: false }
);
const emit = defineEmits<{ close: []; interact: []; generatePoster: [lyrics: SelectedLyric[]] }>();
const { t, locale } = useI18n();
const playerStore = usePlayerStore();
const amllStore = useAmllStore();
const playback = useWordTimedPlayback();
const lyricSelection = useLyricSelectionSurface();
const playerTransition = useMobilePlayerTransition();
const selectionOwner = Symbol('amll-mobile-scrolling-lyrics');
const playerRef = ref<InstanceType<typeof IncrementalAmllLyrics> | null>(null);
const rootRef = ref<HTMLElement | null>(null);
const config = ref<LyricConfig>({ ...DEFAULT_LYRIC_CONFIG });
const reduceMotion = ref(false);
const pageVisible = ref(!document.hidden);
const isPointerScrolling = ref(false);
const selectMode = ref(false);
const selectedSet = ref<Set<number>>(new Set());
const toastMsg = ref('');
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let motionQuery: MediaQueryList | null = null;
let longPressTimer: ReturnType<typeof setTimeout> | null = null;
let pointerId: number | null = null;
let pointerStartX = 0;
let pointerStartY = 0;
let longPressTarget: HTMLElement | null = null;
let longPressSourceIndex: number | null = null;
let longPressTriggered = false;
let suppressLineClickUntil = 0;
// 滚动浏览歌词（滚轮/触摸拖动）即视为一次交互：节流后上抛，宿主显示控件与顶栏
let lastScrollInteractAt = 0;
function notifyScrollActivity() {
  const now = performance.now();
  if (now - lastScrollInteractAt < 1200) return;
  lastScrollInteractAt = now;
  emit('interact');
}
let suppressedLineSourceIndex: number | null = null;
let unregisterBackLayer: (() => void) | null = null;
const androidNative = isAndroidNative();
const backLayerId = `mobile-scrolling-lyrics-${++scrollingLyricsInstanceId}`;

const currentTimeMs = computed(() => Math.max(0, Math.round(playback.correctedTime.value * 1000)));
const isPlaying = computed(() => playerStore.isPlaying);
const lyricAlignPosition = 0.48;
// 滚动歌词独立字体配置：字体按需加载，字重/字号直接内联到 AMLL 播放器根节点
const scrollFontFamily = ref('');
watch(
  () => config.value.scrollFontId,
  async (fontId) => {
    if (!fontId) {
      scrollFontFamily.value = '';
      return;
    }
    scrollFontFamily.value = (await ensureFontLoaded(fontId)) ? getFontFamily(fontId) : '';
  },
  { immediate: true }
);
const scrollPlayerStyle = computed(() => ({
  '--amll-align-position': lyricAlignPosition,
  fontFamily: scrollFontFamily.value || undefined,
  fontWeight: config.value.scrollFontWeight || undefined,
  ...(config.value.scrollFontSize > 0
    ? {
        fontSize: `${config.value.scrollFontSize}px`,
        // AMLL 内部行字号走 --amll-lp-font-size 变量（容器默认 clamp），必须一并覆盖
        '--amll-lp-font-size': `${config.value.scrollFontSize}px`
      }
    : {})
}));
const lyricAlignment = computed(() =>
  normalizeLyricAlignment(config.value.lyricAlignment, config.value.centerLyrics)
);
const transitionSettled = computed(
  () =>
    playerTransition.state.value === 'open' ||
    (playerTransition.state.value === 'idle' && playerStore.musicFull)
);
const playerMountAllowed = computed(() => props.active && transitionSettled.value);
const { mounted: hasMountedPlayer, pending: showPreparingOverlay } = useMeasuredLyricMount(
  () => playerMountAllowed.value,
  rootRef
);
const amllDisabled = computed(
  // The host owns visibility. During the capsule's clip-path transition an
  // IntersectionObserver can retain a hidden result after the player opens,
  // leaving AMLL's animation loop stopped and all lyric groups offscreen.
  () => !props.active || !transitionSettled.value || !pageVisible.value
);
const springEnabled = computed(() => !reduceMotion.value);
const blurEnabled = computed(
  () => !androidNative && !reduceMotion.value && !isPointerScrolling.value && !amllDisabled.value
);
const currentSongKey = computed(() => lyricSongKey(playerStore.currentSong));
const emptyLines: IndexedAmllLyricLine[] = [];
const committedLyrics = shallowRef<{
  songKey: string;
  sourceKey: string;
  lines: IndexedAmllLyricLine[];
} | null>(null);
watch(
  () => {
    const song = playerStore.currentSong;
    if (!song?.id) return null;
    const songKey = currentSongKey.value;
    if (playback.usingTtml.value && playback.lyric.value) {
      return {
        songKey,
        sourceKey: JSON.stringify([songKey, 'ttml', amllStore.currentSource, song.lyricsUrl]),
        lines: ttmlLyricsToAmll(playback.lyric.value)
      };
    }
    if (projectedLyricSongKey.value !== songKey) return null;
    const context = currentLyricMergeContext.value;
    return {
      songKey,
      sourceKey: JSON.stringify([
        songKey,
        'provider',
        context?.songKey === songKey ? context.sourceId : playback.source.value
      ]),
      lines: providerLyricsToAmll(playback.displayLines.value)
    };
  },
  (ready) => {
    // The provider clears provenance while recomputing the same song. Keep its
    // last complete projection until the new lines and source arrive together.
    if (ready || committedLyrics.value?.songKey !== currentSongKey.value)
      committedLyrics.value = ready;
  },
  { immediate: true }
);
const lyricSourceKey = computed(() =>
  committedLyrics.value?.songKey === currentSongKey.value ? committedLyrics.value.sourceKey : ''
);
const allAmllLines = computed(() =>
  lyricSourceKey.value ? committedLyrics.value!.lines : emptyLines
);
const hasSourceLyrics = computed(() => allAmllLines.value.some((line) => lyricLineText(line)));
const aiRequest = computed(() => {
  const song = playerStore.currentSong;
  if (
    !aiLyricTranslationEnabled ||
    !lyricOptions.showTranslation ||
    !props.backCloses ||
    !playerMountAllowed.value ||
    !pageVisible.value ||
    !song?.id ||
    allAmllLines.value.some((line) => line.translatedLyric?.trim())
  ) {
    return null;
  }

  const lines = allAmllLines.value.map(lyricLineText);
  if (!lines.some(Boolean)) return null;
  const language = locale.value;
  return {
    key: JSON.stringify([lyricSourceKey.value, language, lines]),
    language,
    lines
  };
});
const aiTranslations = useAiLyricTranslation(aiRequest);
const amllLines = computed(() =>
  deepPlainLines(
    allAmllLines.value.map((line, index) => ({
      ...line,
      translatedLyric: lyricOptions.showTranslation
        ? line.translatedLyric || aiTranslations.value?.[index] || ''
        : '',
      romanLyric: lyricOptions.showRomanization ? line.romanLyric : ''
    }))
  )
);

// AMLL setLyricLines 内部 structuredClone 整个行数组:store 响应式 Proxy
// (TTML 翻译/罗马音数组按引用透出)无法克隆会抛 DataCloneError,
// 进入 core 前统一 JSON 纯净化
function deepPlainLines(lines: IndexedAmllLyricLine[]): IndexedAmllLyricLine[] {
  return JSON.parse(JSON.stringify(lines)) as IndexedAmllLyricLine[];
}
// v-show on the host reports zero heights to AMLL's virtualized lyric rows.
// Those measurements survive re-entry and progressively hide the whole song.
// Dispose while inactive and mount a fresh core only after the viewport returns.
const renderAmllPlayer = computed(
  () => playerMountAllowed.value && hasMountedPlayer.value && hasSourceLyrics.value
);
watch(
  renderAmllPlayer,
  (render, _, onCleanup) => {
    if (render) {
      onCleanup(acquirePlayerResource('lyric-player'));
    } else {
      if (pointerId !== null) releasePointerCapture(pointerId);
      clearLongPress();
      if (selectMode.value) exitSelectMode();
    }
  },
  { flush: 'sync' }
);
const transitionLyricText = computed(() => playback.currentDisplayLine.value?.text || '');
const selectableIndices = computed(() =>
  amllLines.value
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => !line.isBG && lyricLineText(line))
    .map(({ index }) => index)
);
const isAllSelected = computed(
  () =>
    selectableIndices.value.length > 0 && selectedSet.value.size === selectableIndices.value.length
);

watch([amllLines, lyricSourceKey], ([next, source], [previous, previousSource]) => {
  if (!selectMode.value) return;
  if (source !== previousSource) {
    exitSelectMode();
    return;
  }

  const nextByIdentity = new Map<string, number[]>();
  next.forEach((line, index) => {
    const identity = amllLineIdentity(line);
    const matches = nextByIdentity.get(identity);
    if (matches) matches.push(index);
    else nextByIdentity.set(identity, [index]);
  });
  const selection = new Set<number>();
  previous.forEach((line, index) => {
    const match = nextByIdentity.get(amllLineIdentity(line))?.shift();
    if (match !== undefined && selectedSet.value.has(index)) selection.add(match);
  });
  selectedSet.value = selection;
  updateSelectionSurface();
});

function loadConfig() {
  try {
    const next = {
      ...DEFAULT_LYRIC_CONFIG,
      ...JSON.parse(localStorage.getItem('music-full-config') || '{}')
    };
    next.lyricAlignment = normalizeLyricAlignment(next.lyricAlignment, next.centerLyrics);
    config.value = next;
  } catch {
    config.value = { ...DEFAULT_LYRIC_CONFIG };
  }
}

type AmllLineHandle = {
  getElement?: () => HTMLElement;
  getLine?: () => LyricLine & { __zephyrusSourceIndex?: number };
};

function seekToLine(index: number) {
  const line = amllLines.value[index];
  if (!line || !audioService.getCurrentSound()) return;
  audioService.seek(line.startTime / 1000);
  audioService.cancelSeekRecovery();
  audioService.getCurrentSound()?.play();
  resolvedAmllPlayer()?.resetScroll?.();
  emit('interact');
}

type AmllPlayerRuntime = Pick<CoreLyricPlayer, 'calcLayout' | 'update'> & {
  currentLyricGroups?: Array<{ mainLine?: AmllLineHandle }>;
  resetScroll?: () => void;
};

function resolvedAmllPlayer(): AmllPlayerRuntime | null {
  return (playerRef.value?.lyricPlayer as AmllPlayerRuntime | null | undefined) ?? null;
}

watch(
  resolvedAmllPlayer,
  (player, _, onCleanup) => {
    if (!player) return;
    const layout = followAmllLayout(player);
    const stop = watch(() => props.followLayout, layout.setFollowing, {
      immediate: true,
      flush: 'sync'
    });
    onCleanup(() => {
      stop();
      layout.dispose();
    });
  },
  { flush: 'post' }
);

/** 供宿主在手势/页面切换后显式恢复 AMLL 自动跟随（挂起态的兜底出口） */
defineExpose({
  resetFollow: () => {
    resolvedAmllPlayer()?.resetScroll?.();
  }
});

function sourceIndexForEvent(event: LyricLineMouseEvent): number | null {
  const line = event.line as unknown as AmllLineHandle;
  const sourceIndex = sourceIndexForHandle(line);
  return sourceIndex ?? (event.lineIndex >= 0 ? event.lineIndex : null);
}

function elementForEvent(event: LyricLineMouseEvent): HTMLElement | null {
  return (event.line as unknown as AmllLineHandle).getElement?.() ?? null;
}

function handleLineClick(event: LyricLineMouseEvent) {
  event.stopPropagation();
  const sourceIndex = sourceIndexForEvent(event);
  if (sourceIndex === null) return;

  if (performance.now() < suppressLineClickUntil) {
    // Swallow only the synthetic click generated by the long-press release.
    // A later click on another row must remain active in selection mode.
    if (sourceIndex === suppressedLineSourceIndex) {
      suppressLineClickUntil = 0;
      suppressedLineSourceIndex = null;
      return;
    }
    suppressLineClickUntil = 0;
    suppressedLineSourceIndex = null;
  }

  const element = elementForEvent(event);
  if (selectMode.value) toggleSelection(sourceIndex, element ? mainLineElementFor(element) : null);
  else seekToLine(sourceIndex);
}

function handleDismissZoneClick(event: MouseEvent) {
  event.stopPropagation();
  // 选中态下点击空白热区不再退出（防滑动歌词时误触丢选区）；
  // 退出仅走顶栏「退出歌词选择」按钮。非选中态点击空白关闭歌词页不变。
  if (!selectMode.value) emit('close');
}

function lyricHitTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const line = target.closest<HTMLElement>('.FmKaba_lyricLine');
  if (!line || !rootRef.value?.contains(line)) return null;
  return line;
}

function mainLineElementFor(lineElement: HTMLElement): HTMLElement {
  if (!lineElement.classList.contains('FmKaba_lyricBgLine')) return lineElement;
  return (
    lineElement
      .closest<HTMLElement>('.FmKaba_lyricLineWrapper')
      ?.querySelector<HTMLElement>('.FmKaba_lyricLine:not(.FmKaba_lyricBgLine)') || lineElement
  );
}

function clearLongPress() {
  if (longPressTimer) clearTimeout(longPressTimer);
  longPressTimer = null;
  pointerId = null;
  longPressTarget = null;
  longPressSourceIndex = null;
  isPointerScrolling.value = false;
}
function handlePointerDown(event: PointerEvent) {
  if (!event.isPrimary) return;
  isPointerScrolling.value = true;
  pointerStartX = event.clientX;
  pointerStartY = event.clientY;
  longPressTriggered = false;
  const targetLine = lyricHitTarget(event.target);
  if (!targetLine) {
    clearLongPress();
    return;
  }
  longPressTarget = targetLine;
  longPressSourceIndex = sourceIndexForElement(longPressTarget);
  if (longPressSourceIndex === null) {
    clearLongPress();
    return;
  }
  pointerId = event.pointerId;
  // 立即捕获仅限触摸:触摸需要长按选词期间锁住目标;
  // 鼠标立即捕获会把 click 重定向到组件根,歌词行点击定位在电脑端失效。
  if (event.pointerType !== 'mouse') {
    try {
      rootRef.value?.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture is unavailable in a few embedded WebView versions.
    }
  }
  longPressTimer = setTimeout(() => {
    const sourceIndex = longPressSourceIndex;
    if (sourceIndex === null) return;
    longPressTriggered = true;
    suppressLineClickUntil = performance.now() + 700;
    suppressedLineSourceIndex = sourceIndex;
    if (navigator.vibrate) navigator.vibrate(30);
    const currentElement = elementForSourceIndex(sourceIndex) || longPressTarget;
    if (!selectMode.value) enterSelectMode(sourceIndex, currentElement);
    else toggleSelection(sourceIndex, currentElement);
  }, 520);
}

function handlePointerMove(event: PointerEvent) {
  if (event.pointerId !== pointerId) return;
  if (Math.hypot(event.clientX - pointerStartX, event.clientY - pointerStartY) > 10) {
    if (longPressTimer) clearTimeout(longPressTimer);
    longPressTimer = null;
    longPressTarget = null;
    longPressSourceIndex = null;
  }
}

function handlePointerEnd(event: PointerEvent) {
  if (event.pointerId !== pointerId) return;
  if (!longPressTriggered) {
    releasePointerCapture(event.pointerId);
    clearLongPress();
  } else {
    releasePointerCapture(event.pointerId);
    if (longPressTimer) clearTimeout(longPressTimer);
    longPressTimer = null;
    pointerId = null;
    longPressTarget = null;
    longPressSourceIndex = null;
    isPointerScrolling.value = false;
  }
}

function handlePointerCancel(event: PointerEvent) {
  if (event.pointerId === pointerId) {
    releasePointerCapture(event.pointerId);
    clearLongPress();
  }
}

function releasePointerCapture(id: number) {
  try {
    if (rootRef.value?.hasPointerCapture(id)) rootRef.value.releasePointerCapture(id);
  } catch {
    // Pointer capture may already have been released by the browser.
  }
}

function enterSelectMode(initialIndex: number, element?: HTMLElement | null) {
  const line = amllLines.value[initialIndex];
  if (!line || line.isBG || !lyricLineText(line)) return;
  selectMode.value = true;
  selectedSet.value = new Set([initialIndex]);
  if (element) element.dataset.lyricSelected = 'true';
  lyricSelection.begin(
    selectionOwner,
    {
      onCancel: exitSelectMode,
      onToggleAll: toggleSelectAll,
      onCopy: handleCopyLyrics,
      onGeneratePoster: handleGeneratePoster
    },
    { selectedCount: 1, allSelected: false }
  );
  playerTransition.setSurfaceMode('controls');
  playerTransition.showControls(false);
  emit('interact');
}

function exitSelectMode() {
  clearSelectionDecorations();
  selectMode.value = false;
  selectedSet.value = new Set();
  lyricSelection.end(selectionOwner);
  playerTransition.showControls();
}

function updateSelectionSurface() {
  lyricSelection.update(selectionOwner, {
    selectedCount: selectedSet.value.size,
    allSelected: isAllSelected.value
  });
}

function currentAmllLineHandles(): AmllLineHandle[] {
  const player = resolvedAmllPlayer();
  return (player?.currentLyricGroups || [])
    .map((group) => group.mainLine)
    .filter((line): line is AmllLineHandle => Boolean(line));
}

function sourceIndexForElement(element: HTMLElement): number | null {
  const mainElement = mainLineElementFor(element);
  for (const line of currentAmllLineHandles()) {
    if (line.getElement?.() !== mainElement) continue;
    return sourceIndexForHandle(line);
  }
  return null;
}

function sourceIndexForHandle(line: AmllLineHandle): number | null {
  const renderedLine = line.getLine?.();
  if (!renderedLine) return null;
  if (renderedLine.__zephyrusSourceIndex !== undefined) {
    return renderedLine.__zephyrusSourceIndex;
  }

  // AMLL normally keeps the adapter's source index through structuredClone.
  // Older builds did not, so use the immutable timing/text tuple as a fallback
  // instead of making click and long-press depend on object identity.
  const renderedText = lyricLineText(renderedLine);
  const index = amllLines.value.findIndex(
    (candidate) =>
      candidate.startTime === renderedLine.startTime &&
      candidate.endTime === renderedLine.endTime &&
      candidate.isBG === renderedLine.isBG &&
      lyricLineText(candidate) === renderedText
  );
  return index >= 0 ? index : null;
}

function elementForSourceIndex(sourceIndex: number): HTMLElement | null {
  for (const line of currentAmllLineHandles()) {
    if (sourceIndexForHandle(line) === sourceIndex) return line.getElement?.() ?? null;
  }
  return null;
}

function syncSelectionDecorations() {
  for (const line of currentAmllLineHandles()) {
    const index = sourceIndexForHandle(line);
    const element = line.getElement?.();
    if (index === null || !element) continue;
    if (selectMode.value && selectedSet.value.has(index)) element.dataset.lyricSelected = 'true';
    else delete element.dataset.lyricSelected;
  }
}

function clearSelectionDecorations() {
  for (const line of currentAmllLineHandles()) {
    const element = line.getElement?.();
    if (element) delete element.dataset.lyricSelected;
  }
}

function toggleSelection(index: number, element?: HTMLElement | null) {
  const line = amllLines.value[index];
  if (!line || line.isBG || !lyricLineText(line)) return;
  const next = new Set(selectedSet.value);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  selectedSet.value = next;
  if (element) {
    if (next.has(index)) element.dataset.lyricSelected = 'true';
    else delete element.dataset.lyricSelected;
  }
  updateSelectionSurface();
}

function toggleSelectAll() {
  selectedSet.value = isAllSelected.value ? new Set() : new Set(selectableIndices.value);
  syncSelectionDecorations();
  updateSelectionSurface();
}

function selectedLyrics(): SelectedLyric[] {
  return [...selectedSet.value]
    .sort((a, b) => a - b)
    .map((index) => {
      const line = amllLines.value[index];
      return {
        index:
          (line as LyricLine & { __zephyrusOriginalIndex?: number }).__zephyrusOriginalIndex ??
          index,
        text: lyricLineText(line),
        trText: line.translatedLyric || undefined
      };
    });
}

function handleCopyLyrics() {
  const text = formatLyricsForCopy(amllLines.value, selectedSet.value);
  void navigator.clipboard?.writeText(text);
  exitSelectMode();
}

function handleGeneratePoster() {
  // 数量不再限制：长图模式可展示全部选中歌词，普通海报由引擎按画布高度截断（补"……"）
  emit('generatePoster', selectedLyrics());
  exitSelectMode();
}

function handleConfigUpdate() {
  loadConfig();
}

function handleMotionChange(event: MediaQueryListEvent | MediaQueryList) {
  reduceMotion.value = event.matches;
}

function handleVisibilityChange() {
  pageVisible.value = !document.hidden;
}

onMounted(() => {
  unregisterBackLayer = registerMobileBackLayer({
    id: backLayerId,
    // Keep settings (520) above lyrics, while still taking precedence over
    // the player-level fallback layer (500).
    priority: 510,
    isActive: () => props.backCloses,
    onBack: () => {
      emit('close');
      return true;
    }
  });
  loadConfig();
  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  handleMotionChange(motionQuery);
  motionQuery.addEventListener('change', handleMotionChange);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('music-full-config-updated', handleConfigUpdate);
});

onBeforeUnmount(() => {
  unregisterBackLayer?.();
  unregisterBackLayer = null;
  if (toastTimer) clearTimeout(toastTimer);
  clearLongPress();
  lyricSelection.end(selectionOwner);
  motionQuery?.removeEventListener('change', handleMotionChange);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  window.removeEventListener('music-full-config-updated', handleConfigUpdate);
});
</script>

<style scoped>
.scrolling-lyrics {
  position: relative;
  z-index: 10;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  contain: layout paint style;
  touch-action: pan-y;
  /* 容器上下边缘渐隐,歌词行滚出时不被生硬截断 */
  mask-image: linear-gradient(
    to bottom,
    transparent 0,
    #000 var(--lyric-edge-fade, 56px),
    #000 calc(100% - var(--lyric-edge-fade, 56px)),
    transparent 100%
  );
  -webkit-mask-image: linear-gradient(
    to bottom,
    transparent 0,
    #000 var(--lyric-edge-fade, 56px),
    #000 calc(100% - var(--lyric-edge-fade, 56px)),
    transparent 100%
  );
}

.lyrics-loading-overlay {
  position: absolute;
  inset: 0;
  z-index: 40;
  display: grid;
  place-items: center;
  background: var(--player-style-background, #111);
  color: var(--player-ink, #fff);
  pointer-events: none;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.lyrics-loading-overlay i {
  font-size: 28px;
  animation: lyrics-loading-spin 720ms linear infinite;
}

.lyrics-dismiss-zones {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
}

.lyrics-dismiss-zone {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 33.333%;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: default;
  pointer-events: auto;
  touch-action: pan-y;
}

.lyrics-dismiss-zone-left {
  left: 0;
}

.lyrics-dismiss-zone-right {
  right: 0;
}

.align-center .lyrics-dismiss-zone {
  width: 25%;
}

.lyrics-loading-enter-active,
.lyrics-loading-leave-active {
  transition: opacity 160ms ease;
}

.lyrics-loading-enter-from,
.lyrics-loading-leave-to {
  opacity: 0;
}

@keyframes lyrics-loading-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .lyrics-loading-overlay i {
    animation: none;
  }
}

.amll-player {
  position: relative;
  z-index: 1;
  width: 100%;
  height: max(100%, var(--amll-viewport-min-height, 0px));
  /* 可视框缩小时，以同一个对齐比例裁切完整视口；位移直接跟随外层的
   * 实际高度，不触发 AMLL Resize，也不再叠加一条独立的滚动动画。 */
  top: calc((100% - max(100%, var(--amll-viewport-min-height, 0px))) * var(--amll-align-position));
  pointer-events: none;
  --amll-lp-color: var(
    --player-style-custom-main-color,
    var(--text-color-active, var(--player-ink, #fff))
  );
  --amll-lp-font-size: clamp(20px, 6.5vw, 36px);
  --amll-lp-hover-bg-color: rgba(var(--player-ink-rgb, 255, 255, 255), 0.08);
  --amll-lp-line-width-aspect: 0.9;
}

.lyric-transition-placeholder {
  display: grid;
  width: 100%;
  height: 100%;
  padding: 24px;
  color: var(--player-style-custom-main-color, var(--text-color-active, var(--player-ink, #fff)));
  font-size: clamp(20px, 6.5vw, 36px);
  font-weight: 650;
  opacity: 0.92;
  place-items: center;
}

:deep(.FmKaba_lyricLineWrapper) {
  /* AMLL owns full-row click and long-press handling. Only the configured
   * side zones sit above it and return to the large-lyric view. */
  pointer-events: auto;
}

:deep(.FmKaba_lyricLine) {
  pointer-events: auto;
}

:deep(.FmKaba_lyricMainLine span),
:deep(.FmKaba_lyricMainLine ruby),
:deep(.FmKaba_lyricMainLine rt) {
  pointer-events: auto;
}

.is-interacting :deep(.FmKaba_lyricLineWrapper),
.is-interacting :deep(.FmKaba_lyricLine),
.is-interacting :deep(.FmKaba_interludeDots) {
  filter: none !important;
  transition: none !important;
}

/* Alignment controls which side of the screen the primary lyrics sit on.
 * Duet lines (secondary agent) mirror to the opposite side; center centers everything. */
.align-left :deep(.FmKaba_lyricLineWrapper) {
  align-items: flex-start !important;
}

.align-center :deep(.FmKaba_lyricLineWrapper) {
  align-items: center !important;
}

.align-right :deep(.FmKaba_lyricLineWrapper) {
  align-items: flex-end !important;
}

.align-left :deep(.FmKaba_lyricLineWrapper:has(> .FmKaba_lyricDuetLine)) {
  align-items: flex-end !important;
}

.align-right :deep(.FmKaba_lyricLineWrapper:has(> .FmKaba_lyricDuetLine)) {
  align-items: flex-start !important;
}

.align-left :deep(.FmKaba_lyricLine) {
  text-align: left;
  transform-origin: left center;
}

.align-center :deep(.FmKaba_lyricLine) {
  text-align: center;
  transform-origin: center;
}

.align-right :deep(.FmKaba_lyricLine) {
  text-align: right;
  transform-origin: right center;
}

.align-left :deep(.FmKaba_lyricLine.FmKaba_lyricDuetLine) {
  text-align: right;
  transform-origin: right center;
}

.align-right :deep(.FmKaba_lyricLine.FmKaba_lyricDuetLine) {
  text-align: left;
  transform-origin: left center;
}

/* AMLL's duet stagger padding follows the primary side; mirror it when the
 * primary lyrics sit on the right, and neutralize it under center alignment. */
.align-right :deep(.FmKaba_hasDuetLine .FmKaba_lyricLine:not(.FmKaba_lyricDuetLine)) {
  padding-right: 0;
  padding-left: 15%;
}

.align-right :deep(.FmKaba_hasDuetLine .FmKaba_lyricDuetLine) {
  padding-right: 15%;
  padding-left: 0;
}

.align-center :deep(.FmKaba_hasDuetLine .FmKaba_lyricLine) {
  padding-right: 0;
  padding-left: 0;
}

/* Duet background-harmony wrappers mirror their scale origin when the duet
 * line sits on the left side. */
.align-right :deep(.FmKaba_lyricLineWrapper:has(> .FmKaba_lyricDuetLine) .FmKaba_bgWrapper) {
  transform-origin: 0 0;
}

.align-right :deep(.FmKaba_lyricLineWrapper:has(> .FmKaba_lyricDuetLine) .FmKaba_bgWrapperTop) {
  transform-origin: 0 100%;
}

/* AMLL positions interludes independently from lyric lines. The individual
 * translate property composes with AMLL's inline transform, preserving its
 * vertical animation while following the configured horizontal alignment. */
.align-left :deep(.FmKaba_interludeDots) {
  right: auto !important;
  left: 0 !important;
  translate: var(--lyric-line-padding-x, 20px) 0;
}

.align-center :deep(.FmKaba_interludeDots) {
  right: auto !important;
  left: 50% !important;
  translate: -50% 0;
}

.align-right :deep(.FmKaba_interludeDots) {
  right: 0 !important;
  left: auto !important;
  translate: calc(-1 * var(--lyric-line-padding-x, 20px)) 0;
}

.light .amll-player {
  --amll-lp-color: var(--player-style-custom-main-color, var(--text-color-active, #171717));
}

.select-mode .amll-player {
  --amll-lp-hover-bg-color: rgba(var(--accent-color-rgb, 99, 102, 241), 0.18);
}

.select-mode :deep(.FmKaba_lyricLine[data-lyric-selected='true']) {
  border-radius: 0.34em;
  background-color: rgba(var(--player-ink-rgb, 255, 255, 255), 0.14);
  box-shadow: inset 0 0 0 1px rgba(var(--player-ink-rgb, 255, 255, 255), 0.08);
  transition:
    background-color 180ms ease-out,
    box-shadow 180ms ease-out;
}

.select-mode.align-left :deep(.FmKaba_lyricLine[data-lyric-selected='true']::after),
.select-mode.align-right :deep(.FmKaba_lyricLine[data-lyric-selected='true']::after) {
  content: '\2713';
  position: absolute;
  top: 50%;
  display: grid;
  width: 1.15em;
  height: 1.15em;
  border-radius: 50%;
  background: rgba(var(--player-ink-rgb, 255, 255, 255), 0.16);
  color: var(--player-ink, #fff);
  font-size: 0.56em;
  line-height: 1;
  opacity: 0.9;
  transform: translateY(-50%);
  place-items: center;
}

.select-mode.align-left :deep(.FmKaba_lyricLine[data-lyric-selected='true']::after) {
  right: 0.42em;
}

.select-mode.align-right :deep(.FmKaba_lyricLine[data-lyric-selected='true']::after) {
  left: 0.42em;
}

/* Duet lines sit on the opposite side; mirror their checkmark so it stays on
 * the trailing edge away from the lyric text. */
.select-mode.align-left
  :deep(.FmKaba_lyricLine.FmKaba_lyricDuetLine[data-lyric-selected='true']::after) {
  right: auto;
  left: 0.42em;
}

.select-mode.align-right
  :deep(.FmKaba_lyricLine.FmKaba_lyricDuetLine[data-lyric-selected='true']::after) {
  left: auto;
  right: 0.42em;
}

.empty-lyrics {
  display: grid;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--amll-lp-color, var(--player-ink, #fff));
  opacity: 0.48;
  place-items: center;
}

.lyric-toast {
  position: absolute;
  bottom: 18%;
  left: 50%;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: calc(100% - 40px);
  padding: 10px 14px;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.76);
  color: #fff;
  font-size: 13px;
  transform: translateX(-50%);
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 160ms ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
}

@media (orientation: landscape) {
  .amll-player {
    --amll-lp-font-size: clamp(18px, 4.2vw, 32px);
    --amll-lp-line-width-aspect: 0.82;
  }
}

@media (prefers-reduced-motion: reduce) {
  .toast-enter-active,
  .toast-leave-active {
    transition: none;
  }
}
</style>
