<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="trial-prompt"
      aria-labelledby="trial-title"
      aria-describedby="trial-description"
      @cancel.prevent="dismiss"
    >
      <h2 id="trial-title">{{ t('comp.trialPlayback.title') }}</h2>
      <p id="trial-description">{{ t('comp.trialPlayback.description') }}</p>
      <footer>
        <button type="button" autofocus @click="dismiss">
          {{ t('comp.trialPlayback.keepListening') }}
        </button>
        <button type="button" class="primary" @click="goToLogin">
          {{ t('comp.trialPlayback.login') }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import { type AudioHandle, audioService } from '@/services/audioService';
import { registerMobileBackLayer } from '@/services/mobileBackStack';
import { hasTrialPlatformCredentials } from '@/services/trialPlaybackAccount';
import { usePlayerStore } from '@/store/modules/player';
import type { SongResult } from '@/types/music';
import { isThirtySecondTrial, type TrialPlatform } from '@/utils/trialPlayback';

const { t } = useI18n();
const router = useRouter();
const player = usePlayerStore();
const dialog = ref<HTMLDialogElement>();
const prompted = new WeakSet<AudioHandle>();
let displayed: { sound: AudioHandle; platform: TrialPlatform } | undefined;

function dismiss() {
  displayed = undefined;
  dialog.value?.close();
}

function dismissIfChanged() {
  if (displayed && displayed.sound !== audioService.getCurrentSound()) dismiss();
}

function maybePrompt(sound: AudioHandle) {
  dismissIfChanged();
  const track = audioService.getCurrentTrack();
  const source = track?.trialPlaybackSource;
  const modal = dialog.value;
  if (
    !modal ||
    !source ||
    sound !== audioService.getCurrentSound() ||
    !sound.playing() ||
    prompted.has(sound) ||
    document.querySelector(':modal, [aria-modal="true"]') ||
    (router.currentRoute.value.path === '/user/accounts' &&
      router.currentRoute.value.query.panel === 'login') ||
    !isThirtySecondTrial(
      source,
      audioService.getCurrentUrl(),
      Number(sound.duration()),
      track?.dt
    ) ||
    hasTrialPlatformCredentials(source.platform)
  )
    return;

  modal.showModal();
  displayed = { sound, platform: source.platform };
  prompted.add(sound);
}

function onPlay(event?: { sound?: AudioHandle }) {
  if (event?.sound) maybePrompt(event.sound);
}

function onCrossfadeComplete(event?: { track?: SongResult }) {
  const sound = audioService.getCurrentSound();
  if (sound && event?.track === audioService.getCurrentTrack()) maybePrompt(sound);
}

function goToLogin() {
  const platform = displayed?.platform;
  dismiss();
  if (!platform) return;
  player.setMusicFull(false);
  void router.push({ path: '/user/accounts', query: { panel: 'login', platform } });
}

const unregisterBack = registerMobileBackLayer({
  id: 'trial-login',
  priority: 1800,
  isActive: () => Boolean(dialog.value?.open),
  onBack: dismiss
});

onMounted(() => {
  audioService.on('play', onPlay);
  audioService.on('load', dismissIfChanged);
  audioService.on('stop', dismiss);
  audioService.on('end', dismiss);
  audioService.on('crossfade-complete', onCrossfadeComplete);
});
onBeforeUnmount(() => {
  audioService.off('play', onPlay);
  audioService.off('load', dismissIfChanged);
  audioService.off('stop', dismiss);
  audioService.off('end', dismiss);
  audioService.off('crossfade-complete', onCrossfadeComplete);
  unregisterBack();
});
</script>

<style scoped>
.trial-prompt {
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(380px, calc(100% - 32px));
  max-height: calc(100dvh - 32px);
  padding: 18px;
  border: 1px solid var(--floating-line);
  border-radius: 20px;
  background: var(--floating-surface);
  color: var(--floating-text);
}

.trial-prompt::backdrop {
  background: rgb(0 0 0 / 58%);
}

h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

p {
  margin: 8px 0 18px;
  font-size: 15px;
  line-height: 1.5;
}

footer {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

button {
  flex: 1 1 118px;
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 999px;
  background: var(--floating-control);
  color: var(--floating-text);
  font-size: 14px;
  font-weight: 600;
}

button.primary {
  background: var(--accent-color, #d4a056);
  color: #1a1a1c;
}
</style>
