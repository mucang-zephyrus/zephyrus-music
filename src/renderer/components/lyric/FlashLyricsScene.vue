<template>
  <div
    class="flash-scene"
    :class="{ 'flash-quiet': reduced }"
    :style="font ? { '--flash-font': font } : undefined"
  >
    <div v-if="customBackground" class="flash-custom-background" aria-hidden="true" />
    <template v-else>
      <div class="flash-plate" :style="plateStyle" aria-hidden="true" />
      <!-- Mesh drift 着色器背景：铺在石材纹理之上（WebGL 不可用时纹理兜底） -->
      <shader-mesh-drift
        ref="shaderRef"
        v-if="!reduced"
        :climax="climaxNow"
        :tint="shaderTint || 'default'"
        :song-color="songTintColor"
      />
    </template>
    <section-video-background v-if="active && !reduced" @visibility="videoVisible = $event" />
    <div class="flash-finish" aria-hidden="true" />
    <!-- 高潮特效：CRT 扫描线 + 噪点暗角，覆盖整个画面（含歌词大字） -->
    <div class="flash-crt-layer" :class="{ active: climaxNow && !reduced }" aria-hidden="true">
      <div class="flash-crt-scanlines" />
      <div class="flash-crt-grain" />
    </div>
    <div v-if="wallText" class="flash-wall" :class="`wall-${frame.wall?.kind}`" aria-hidden="true">
      <div v-for="row in 9" :key="row" class="flash-wall-row">
        <span v-for="column in 7" :key="column">{{ wallText }}</span>
      </div>
    </div>
    <div class="flash-stage" :class="{ 'with-controls': controls }">
      <div v-if="frame.title" class="flash-title">
        <div>{{ song.title }}</div>
        <small v-if="song.artist">{{ song.artist }}</small>
      </div>
      <div v-else-if="word || wholeLineWords.length || frame.auxiliary.length" class="flash-lyrics">
        <!-- 整行模式：逐词排为一行，特殊词唱到即变色+动画（非逐字开场预变色） -->
        <div v-if="wholeLineWords.length" class="flash-line">
          <span
            v-for="(item, index) in wholeLineWords"
            :key="index"
            class="flash-line-word"
            :class="[`tone-${item.tone}`, item.effect]"
            :data-echo="item.echo"
            >{{ item.text }}</span
          >
        </div>
        <div
          v-else-if="word"
          class="flash-word"
          :class="[`tone-${word.tone}`, effectClass]"
          :data-echo="effectClass === 'register' ? word.text : undefined"
        >
          {{ word.text }}
        </div>
        <div v-for="voice in frame.auxiliary" :key="voice.key" class="flash-voice">
          {{ voice.text }}
        </div>
        <div v-if="translation" class="flash-translation">{{ translation }}</div>
        <div v-if="roman" class="flash-translation">{{ roman }}</div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useDocumentVisibility } from '@vueuse/core';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import metal from '@/assets/flash-lyrics/metal.webp';
import rock from '@/assets/flash-lyrics/rock.webp';
import scratch from '@/assets/flash-lyrics/scratch.webp';
import smoke from '@/assets/flash-lyrics/smoke.webp';
import stone from '@/assets/flash-lyrics/stone.webp';
import ShaderMeshDrift from '@/components/lyric/ShaderMeshDrift.vue';
import SectionVideoBackground from '@/components/player/SectionVideoBackground.vue';
import { correctionTime, nowTime, playbackSeekRevision } from '@/hooks/MusicHook';
import { audioService } from '@/services/audioService';
import { NativeAudioPlayer } from '@/services/nativeAudioPlayer';
import { usePlayerStore } from '@/store/modules/player';
import { useStyleEngineStore } from '@/store/modules/styleEngine';
import {
  buildFlashArrangement,
  buildFlashTimeline,
  flashTextureFrame,
  resolveFlashFrame
} from '@/utils/flashLyrics';
import { ensureFontLoaded } from '@/utils/fontLoader';
import type { CloudInput } from '@/utils/wordCloud';
import { ensureWordSplitterReady, splitLyricsWithTags } from '@/utils/wordSplitter';

const props = defineProps<{
  inputs: readonly CloudInput[];
  song: { title: string; artist: string; key: string };
  active: boolean;
  controls: boolean;
  climaxes: readonly { start: number; end: number }[];
  duration: number;
  reduced: boolean;
  customBackground: boolean;
  font?: string;
  showTranslation: boolean;
  showRoman: boolean;
  /** 高潮跳帧同步源：random=随机间隔；bpm/beat/energy 由 styleEngine 信号触发 */
  jumpSync?: string;
  /** Mesh drift 背景染色：default=原灰白配方；song=跟随歌曲主题色 */
  shaderTint?: string;
  /** 强制显示整行：特殊词逐字唱到即变色+动画；非逐字开场预变色 */
  wholeLine?: boolean;
}>();

const plates = [rock, scratch, smoke, stone, metal];
const cropPositions = ['50% 50%', '47% 54%', '55% 46%', '44% 47%', '53% 55%'];
const player = usePlayerStore();
const documentVisibility = useDocumentVisibility();
const active = computed(() => props.active && documentVisibility.value === 'visible');
const songTime = ref(nowTime.value);
const videoVisible = ref(false);
const segmenterReady = ref(false);
const toTraditional = ref<(text: string) => string>();
let frameRequest = 0;
let cachedPlate = { plate: 0, crop: 0 };
let lastClock = { key: props.song.key, time: nowTime.value };

onMounted(() => {
  void ensureFontLoaded('noto-serif-sc');
  void ensureWordSplitterReady().then(() => {
    segmenterReady.value = true;
  });
  void import('opencc-js/cn2t')
    .then(({ Converter }) => {
      toTraditional.value = Converter({ from: 'cn', to: 't' });
    })
    .catch(() => undefined);
});

function readClock() {
  const audio = audioService.getCurrentSound();
  const next = audio instanceof NativeAudioPlayer ? audio.visualPosition() : audio?.seek();
  return typeof next === 'number' && Number.isFinite(next) ? next : nowTime.value;
}

function syncClock(discontinuity = false) {
  const time = readClock();
  // Native reports are coarse and may correct the estimate slightly backwards.
  if (discontinuity || lastClock.key !== props.song.key || time < lastClock.time - 0.25) {
    lastClock = { key: props.song.key, time };
  } else if (player.isPlaying) {
    lastClock.time = Math.max(time, lastClock.time);
  }
  songTime.value = lastClock.time;
}

function tick() {
  frameRequest = 0;
  if (!active.value || !player.isPlaying) return;
  syncClock();
  maybeTriggerSyncJump(performance.now());
  frameRequest = requestAnimationFrame(tick);
}

watch(
  [active, () => player.isPlaying],
  ([visible, playing], before) => {
    cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    if (!visible) {
      videoVisible.value = false;
      return;
    }
    // On pause, preserve the last rendered clock sample.
    if (!before?.[0] || playing) syncClock(true);
    if (playing) frameRequest = requestAnimationFrame(tick);
  },
  { immediate: true }
);
watch([playbackSeekRevision, () => props.song.key], () => {
  if (active.value) syncClock(true);
});
watch(nowTime, (time) => {
  if (active.value && !player.isPlaying && Math.abs(time - songTime.value) > 0.25) syncClock(true);
});
watch(
  () => props.reduced,
  (value) => {
    if (value) videoVisible.value = false;
  }
);
onBeforeUnmount(() => cancelAnimationFrame(frameRequest));

const timeline = computed(() =>
  buildFlashTimeline(
    props.inputs,
    props.song.key,
    segmenterReady.value ? splitLyricsWithTags : undefined
  )
);
const arrangement = computed(() =>
  buildFlashArrangement(timeline.value, props.duration, props.climaxes, correctionTime.value)
);
const lyricTime = computed(() => Math.max(0, songTime.value + correctionTime.value));
const frame = computed(() =>
  resolveFlashFrame(timeline.value, arrangement.value, lyricTime.value, songTime.value)
);
const word = computed(() => frame.value.primary?.word);
const translation = computed(() =>
  props.showTranslation ? frame.value.primary?.line.input.translation : ''
);
const roman = computed(() => (props.showRoman ? frame.value.primary?.line.input.roman : ''));
const wallText = computed(() => {
  const wall = frame.value.wall;
  if (!wall?.text) return '';
  const text = Array.from(wall.text.trim()).slice(0, 32).join('');
  if (wall.kind === 'interlude' || !/^[\p{Script=Han}\p{P}\s]+$/u.test(text)) return text;
  return toTraditional.value?.(text) ?? text;
});
const effectClass = computed(() => {
  const cue = word.value;
  if (props.reduced || !cue || cue.effect === 'none') return '';
  return cuePhaseClass(cue, lyricTime.value, Boolean(props.font));
});

// ==================== 整行模式（强制显示整行歌词） ====================
// 主行窗口内按分词 Cue 排出整行；特殊词（tone≠ink，即会变色/动画的词）：
// 逐字歌词唱到即变色并按相位播动画（唱完保持变色）；非逐字行开场直接预变色、不播动画
interface LineWordView {
  text: string;
  tone: string;
  effect: string;
  echo: string | undefined;
}

function cuePhaseClass(
  cue: { begin: number; end: number; effect: string },
  time: number,
  hasFont: boolean
): string {
  if (cue.effect === 'none') return '';
  const phase = Math.floor((time - cue.begin) / ((cue.end - cue.begin) / 3));
  if (cue.effect === 'type') return hasFont ? '' : phase === 1 ? 'type-contrast' : '';
  if (cue.effect === 'register') return phase < 2 ? 'register' : '';
  return phase === 1 ? 'form-contrast' : '';
}

const wholeLineWords = computed<LineWordView[]>(() => {
  if (!props.wholeLine) return [];
  const primary = frame.value.primary;
  if (!primary) return [];
  const time = lyricTime.value;
  const wordTimed = primary.line.wordTimed;
  const hasFont = Boolean(props.font);
  return primary.line.cues.map((cue) => {
    const sung = time >= cue.begin;
    const singing = sung && time < cue.end;
    const special = cue.tone !== 'ink';
    // 非逐字：行一开始特殊词就直接显示变色，且不播动画
    const lit = special && (wordTimed ? sung : true);
    const effect =
      wordTimed && special && singing && !props.reduced ? cuePhaseClass(cue, time, hasFont) : '';
    return {
      text: cue.text,
      tone: lit ? cue.tone : 'ink',
      effect,
      echo: effect === 'register' ? cue.text : undefined
    };
  });
});
// 高潮时段（自动高潮分析区间）：驱动背景跳帧加速与全画面 CRT 特效层
const climaxNow = computed(() =>
  arrangement.value.climaxes.some(
    ({ start, end }) => songTime.value >= start && songTime.value < end
  )
);
// 背景染色源：跟随当前歌的主题色——playMusic 的取色是起播后异步完成的，
// 响应式更新即「延迟更改」；styleEngine.primaryColor 只在启动时同步一次，不能用
const songTintColor = computed(() => player.playMusic?.primaryColor || styleEngine.primaryColor);

// ==================== 高潮跳帧同步（卡BPM / 卡鼓点 / 卡能量） ====================
// styleEngine 每 50ms 分发节拍/鼓点/能量信号（Web 走 WebAudio 检测器，
// Android 走原生分析推送），此处按所选模式把信号转成背景跳变触发
const styleEngine = useStyleEngineStore();
const shaderRef = ref<InstanceType<typeof ShaderMeshDrift> | null>(null);
let lastJumpAt = 0;
let energyBase = 0;

function maybeTriggerSyncJump(nowMs: number) {
  const mode = props.jumpSync || 'random';
  if (mode === 'random' || !climaxNow.value || !shaderRef.value) return;
  const energy = styleEngine.energyLevel;
  if (energyBase <= 0) energyBase = energy;
  // 能量模式的自适应基准：缓慢逼近当前能量，能量快速抬升即视为一次峰
  energyBase = Math.min(energyBase + 0.3 * 0.016, Math.max(energyBase, energy));
  let fire = false;
  let minGapMs = 120;
  if (mode === 'bpm') {
    fire = styleEngine.isBeat;
    minGapMs = 90;
  } else if (mode === 'beat') {
    fire = styleEngine.isStrongBeat || (styleEngine.isBeat && styleEngine.kickEnergy > 0.5);
    minGapMs = 120;
  } else if (mode === 'energy') {
    fire = energy - energyBase > 0.08;
    minGapMs = 150;
  }
  if (!fire || nowMs - lastJumpAt < minGapMs) return;
  lastJumpAt = nowMs;
  shaderRef.value.triggerJump();
}
const plateStyle = computed(() => {
  if (props.reduced) return { backgroundImage: `url(${rock})` };
  if (!videoVisible.value) cachedPlate = flashTextureFrame(props.song.key, songTime.value);
  return {
    backgroundImage: `url(${plates[cachedPlate.plate]})`,
    backgroundPosition: cropPositions[cachedPlate.crop]
  };
});
</script>

<style scoped>
.flash-scene {
  position: absolute;
  inset: 0;
  overflow: hidden;
  isolation: isolate;
  pointer-events: none;
  color: #e6e4e0;
  container-type: size;
  --flash-font: 'ZephyrusNotoSerifSC', 'Songti SC', SimSun, serif;
}
.flash-plate,
.flash-custom-background,
.flash-finish,
.flash-wall,
.flash-stage {
  position: absolute;
  inset: 0;
}
.flash-plate {
  background-color: #272727;
  background-size: cover;
  background-position: center;
}
.flash-custom-background {
  background: var(--player-style-background);
  filter: blur(var(--player-style-background-blur, 0px))
    brightness(var(--player-style-background-brightness, 1)) brightness(0.28) grayscale(1);
  transform: scale(1.04);
}
/* Keep every background frame, including user video, below the general flash luminance delta. */
.flash-scene :deep(.section-video-background) {
  filter: grayscale(1) brightness(0.3);
}
.flash-finish {
  z-index: 1;
  background:
    radial-gradient(ellipse at 50% 46%, rgb(0 0 0 / 0.2), transparent 55%, rgb(0 0 0 / 0.34)),
    repeating-linear-gradient(0deg, rgb(0 0 0 / 0.09) 0 1px, transparent 1px 4px);
}
/* 高潮 CRT 层：扫描线 + 噪点暗角覆盖整个画面（含歌词大字），随高潮平滑显隐 */
.flash-crt-layer {
  position: absolute;
  inset: 0;
  z-index: 4;
  opacity: 0;
  transition: opacity 0.55s ease;
}
.flash-crt-layer.active {
  opacity: 1;
}
.flash-crt-scanlines,
.flash-crt-grain {
  position: absolute;
  inset: 0;
}
.flash-crt-scanlines {
  background: repeating-linear-gradient(0deg, rgb(0 0 0 / 0.26) 0 1px, transparent 1px 3px);
}
/* 噪点暗角：闪烁噪点经径向遮罩只在画面边缘显现，越靠边越浓 */
.flash-crt-grain {
  inset: -60px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.52'/%3E%3C/svg%3E");
  animation: flash-crt-grain 0.45s steps(4) infinite;
  -webkit-mask-image: radial-gradient(ellipse 72% 66% at 50% 46%, transparent 36%, black 88%);
  mask-image: radial-gradient(ellipse 72% 66% at 50% 46%, transparent 36%, black 88%);
}
@keyframes flash-crt-grain {
  0% {
    transform: translate(0, 0);
  }
  25% {
    transform: translate(-18px, 12px);
  }
  50% {
    transform: translate(14px, -16px);
  }
  75% {
    transform: translate(-10px, -8px);
  }
  100% {
    transform: translate(16px, 10px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .flash-crt-layer {
    display: none;
  }
}
.flash-wall {
  z-index: 2;
  display: grid;
  grid-template-rows: repeat(9, 1fr);
  align-items: center;
  color: #575451;
  font: 700 clamp(12px, 3.1cqh, 32px) / 1 var(--flash-font);
  user-select: none;
}
.flash-wall-row {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  width: 116%;
  text-align: center;
  transform: translateX(-8%);
}
.flash-wall-row:nth-child(even) {
  transform: translateX(-13%) scaleX(-1);
}
.flash-wall-row span {
  overflow: hidden;
  white-space: nowrap;
}
.wall-stamp {
  opacity: 0.43;
  color: #68504d;
}
.wall-interlude {
  color: #4e5656;
}
.flash-stage {
  z-index: 3;
  display: grid;
  place-items: center;
  margin: calc(var(--safe-area-inset-top, 0px) + 48px) 6%
    calc(var(--safe-area-inset-bottom, 0px) + 72px);
  text-align: center;
  font-family: var(--flash-font);
  font-weight: var(--player-style-font-weight, 600);
}
.flash-stage.with-controls {
  margin-block-end: calc(var(--safe-area-inset-bottom, 0px) + 172px);
}
.flash-lyrics,
.flash-title {
  min-width: 0;
  max-width: min(100%, 56rem);
}
.flash-word,
.flash-title > div {
  position: relative;
  font-size: clamp(23px, min(10cqw, 13cqh), 116px);
  line-height: 1.12;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-shadow:
    0 2px #1d1c1b,
    0 0 13px #171616;
}
.flash-word.tone-ink {
  color: var(--player-style-lyric-color, #e6e4e0);
}
.flash-word.tone-red {
  color: #d2a4a4;
}
.flash-word.tone-cyan {
  color: #c5d7d5;
}
.flash-word.tone-blue {
  color: #a6bae0;
}
.flash-word.type-contrast {
  font-family: system-ui, sans-serif;
}
.flash-word.form-contrast {
  letter-spacing: 0.055em;
}
.flash-word.register::after {
  content: attr(data-echo);
  position: absolute;
  inset: 0;
  opacity: 0.27;
  color: #a2bed3;
  transform: translateX(1px);
  clip-path: polygon(0 43%, 100% 43%, 100% 47%, 0 47%);
}
/* 整行模式：主行逐词排为一行，特殊词唱到变色+动画（非逐字开场预变色） */
.flash-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: center;
  column-gap: 0.22em;
  row-gap: 2px;
  max-height: calc(4 * 1.32em);
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: clamp(19px, min(6.4cqw, 8.2cqh), 54px);
  line-height: 1.32;
  font-weight: var(--player-style-font-weight, 600);
  text-shadow:
    0 2px #1d1c1b,
    0 0 13px #171616;
}
.flash-line-word {
  position: relative;
  color: var(--player-style-lyric-color, #e6e4e0);
  transition: color 220ms ease;
}
.flash-line-word.tone-red {
  color: #d2a4a4;
}
.flash-line-word.tone-cyan {
  color: #c5d7d5;
}
.flash-line-word.tone-blue {
  color: #a6bae0;
}
.flash-line-word.type-contrast {
  font-family: system-ui, sans-serif;
}
.flash-line-word.form-contrast {
  letter-spacing: 0.055em;
}
.flash-line-word.register::after {
  content: attr(data-echo);
  position: absolute;
  inset: 0;
  opacity: 0.27;
  color: #a2bed3;
  transform: translateX(1px);
  clip-path: polygon(0 43%, 100% 43%, 100% 47%, 0 47%);
}
.flash-voice,
.flash-translation,
.flash-title small {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 1;
  overflow: hidden;
  overflow-wrap: anywhere;
  margin-top: 0.45em;
  line-height: 1.25;
  color: #d1cfcb;
  font-size: clamp(12px, min(4cqw, 4.7cqh), 28px);
  text-shadow: 0 1px 4px #151515;
}
.flash-title > div {
  font-size: clamp(22px, min(8cqw, 10cqh), 82px);
}
@media (max-height: 540px) and (orientation: landscape) {
  .flash-stage {
    margin-inline: max(5%, var(--safe-area-inset-left, 0px), var(--safe-area-inset-right, 0px));
  }
  .flash-stage.with-controls {
    margin-block-end: calc(var(--safe-area-inset-bottom, 0px) + 112px);
  }
  .flash-word {
    font-size: clamp(19px, 10cqh, 50px);
    -webkit-line-clamp: 2;
  }
  .flash-line {
    font-size: clamp(16px, 6.4cqh, 40px);
  }
  .flash-voice,
  .flash-translation {
    margin-top: 0.2em;
  }
}
</style>
