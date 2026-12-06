<template>
  <section v-if="key" class="section-video-settings" :aria-label="t('title')">
    <div class="section-video-row section-video-toggle">
      <span>{{ t('title') }}</span>
      <settings-capsule
        :model-value="rule?.enabled === true"
        :aria-label="t('title')"
        :disabled="busy || !ready"
        @update:model-value="save({ enabled: $event })"
      />
    </div>
    <div class="section-video-mv-status">
      <span class="section-video-status-pill" role="status">
        <i :class="mvStatusIcon" aria-hidden="true" />
        {{ t(mvStatus) }}
      </span>
      <button v-if="mvStatus === 'mvFailed'" type="button" @click="mvRetry++">
        {{ t('retryMv') }}
      </button>
    </div>
    <template v-if="rule?.enabled">
      <div class="section-video-row">
        <span>{{ t('source') }}</span>
        <app-select
          :model-value="rule.source"
          :options="sourceOptions"
          :title="t('source')"
          :aria-label="t('source')"
          :disabled="busy"
          @update:model-value="save({ source: $event === 'mv' ? 'mv' : 'local' })"
        />
      </div>
      <label v-if="rule.source === 'mv'" class="section-video-row section-video-offset">
        {{ t('offset') }}
        <input
          type="number"
          step="0.1"
          min="-600"
          max="600"
          :disabled="busy"
          :value="rule.offset"
          @change="changeOffset"
        />
      </label>
      <div v-else>
        <button type="button" :disabled="busy" @click="input?.click()">{{ t('pick') }}</button>
        <input
          ref="input"
          type="file"
          accept="video/*,.mp4,.webm,.mov,.m4v"
          hidden
          @change="pickVideo"
        />
        <p v-if="rule.assetName">{{ rule.assetName }}</p>
        <p v-if="missingVideo">{{ t('missing') }}</p>
      </div>
      <details>
        <summary class="section-video-row">
          <span>{{ t('sections') }} · {{ validCount }}</span>
          <i class="ri-arrow-down-s-line" aria-hidden="true" />
        </summary>
        <div v-if="!sections.length">{{ t('empty') }}</div>
        <label v-for="section in sections" :key="sectionId(section)" class="section-video-option">
          <input
            type="checkbox"
            :checked="rule.sections.includes(sectionId(section))"
            :disabled="busy"
            @change="selectSection(sectionId(section), $event)"
          />
          <span>{{ t(section.kind) }}</span>
          <span class="section-video-time">{{ time(section.start) }}–{{ time(section.end) }}</span>
        </label>
      </details>
      <p v-if="stale" role="status">
        {{ t('stale') }}
        <button type="button" :disabled="busy" @click="save({ sections: currentSelections })">
          {{ t('clearStale') }}
        </button>
      </p>
    </template>
    <p v-if="error" role="alert">{{ t('failed') }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import AppSelect from '@/components/common/AppSelect.vue';
import SettingsCapsule from '@/components/settings/SettingsCapsule.vue';
import { getSectionMvId, useSectionVideo } from '@/composables/useSectionVideo';
import { readSectionVideoAsset } from '@/services/sectionVideoStorage';
import { sectionId, type SectionVideoRule } from '@/utils/sectionVideo';

const { t: translate } = useI18n();
const t = (key: string) => translate('player.sectionVideo.' + key);
const { song, key, platform, rule, ready, lyricsReady, sections, update } = useSectionVideo();
const mvRetry = ref(0);
const mvStatusIcons = {
  mvLoading: 'ri-time-line',
  mvAvailable: 'ri-film-line',
  mvUnavailable: 'ri-film-line',
  mvUnsupported: 'ri-information-line',
  mvFailed: 'ri-error-warning-line'
};
const mvStatus = ref<keyof typeof mvStatusIcons>('mvLoading');
const mvStatusIcon = computed(() => mvStatusIcons[mvStatus.value]);
watch(
  [key, song, mvRetry],
  async ([track, currentSong], _, cleanup) => {
    if (!track) return;
    if (platform.value !== 'netease') {
      mvStatus.value = 'mvUnsupported';
      return;
    }

    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    mvStatus.value = 'mvLoading';
    try {
      const mvId = await getSectionMvId(currentSong);
      if (!cancelled) mvStatus.value = mvId > 0 ? 'mvAvailable' : 'mvUnavailable';
    } catch {
      if (!cancelled) mvStatus.value = 'mvFailed';
    }
  },
  { immediate: true }
);
const input = ref<HTMLInputElement>();
const busy = ref(false);
const error = ref(false);
const missingVideo = ref(false);
const currentSelections = computed(() =>
  sections.value.map(sectionId).filter((id) => rule.value?.sections.includes(id))
);
const sourceOptions = computed(() => [
  ...(platform.value === 'netease' ? [{ value: 'mv', label: t('mv') }] : []),
  { value: 'local', label: t('local') }
]);
const validCount = computed(() => currentSelections.value.length);
const stale = computed(
  () =>
    lyricsReady.value &&
    sections.value.length > 0 &&
    (rule.value?.sections.length ?? 0) > validCount.value
);
watch(
  () => [key.value, rule.value?.source, rule.value?.assetId] as const,
  async ([, source, id], _, cleanup) => {
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    missingVideo.value = false;
    if (source !== 'local' || !id) return;
    const asset = await readSectionVideoAsset(id).catch(() => undefined);
    if (!cancelled) missingVideo.value = !asset;
  },
  { immediate: true }
);
watch(key, () => {
  error.value = false;
});
const checked = (event: Event) => (event.target as HTMLInputElement).checked;
const time = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
async function save(changes: Partial<SectionVideoRule>, file?: File) {
  busy.value = true;
  error.value = false;
  const track = key.value;
  try {
    await update(changes, file);
  } catch {
    if (key.value === track) error.value = true;
  } finally {
    busy.value = false;
  }
}
function changeOffset(event: Event) {
  const input = event.target as HTMLInputElement;
  const value = input.valueAsNumber;
  const offset = Number.isFinite(value)
    ? Math.min(600, Math.max(-600, value))
    : (rule.value?.offset ?? 0);
  input.value = String(offset);
  if (offset !== rule.value?.offset) void save({ offset });
}
function selectSection(id: string, event: Event) {
  const selected = new Set(rule.value?.sections);
  if (checked(event)) selected.add(id);
  else selected.delete(id);
  void save({ sections: [...selected] });
}
function pickVideo(event: Event) {
  const element = event.target as HTMLInputElement;
  const file = element.files?.[0];
  element.value = '';
  if (file?.size)
    void save({ source: 'local', assetId: crypto.randomUUID(), assetName: file.name }, file);
}
</script>

<style scoped>
.section-video-settings {
  display: grid;
  gap: 12px;
}
.section-video-row,
.section-video-option {
  display: flex;
  align-items: center;
  min-height: 44px;
  gap: 12px;
}
.section-video-row {
  justify-content: space-between;
}
.section-video-toggle {
  font-weight: 600;
}
.section-video-mv-status {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-block-start: -6px;
}
.section-video-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 9%, transparent);
  font-size: 0.875rem;
}
.section-video-mv-status button {
  min-height: 44px;
}
.section-video-row :deep(.app-select) {
  width: min(56%, 220px);
}
.section-video-settings details {
  padding-inline: 12px;
  border-radius: 12px;
  background: color-mix(in srgb, currentColor 7%, transparent);
}
.section-video-settings summary {
  list-style: none;
  cursor: pointer;
}
.section-video-settings summary::-webkit-details-marker {
  display: none;
}
.section-video-settings details[open] summary i {
  transform: rotate(180deg);
}
.section-video-option {
  cursor: pointer;
}
.section-video-option input {
  width: 18px;
  height: 18px;
  accent-color: var(--accent-color);
}
.section-video-time {
  margin-inline-start: auto;
  opacity: 0.75;
  font-variant-numeric: tabular-nums;
}
.section-video-offset input,
.section-video-settings button:not(.settings-capsule, .app-select) {
  padding: 6px 10px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 8px;
  color: inherit;
}
.section-video-offset input {
  width: 6.5rem;
  background: transparent;
}
.section-video-settings p {
  overflow-wrap: anywhere;
}
</style>
