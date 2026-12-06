<template>
  <div class="credit-settings">
    <label class="credit-toggle punctuation-setting">
      <span>{{ t('settings.lyricSettings.punctuationMode') }}</span>
      <select :value="lyricCreditConfig.lyricPunctuationMode" @change="setPunctuationMode">
        <option v-for="mode in LYRIC_PUNCTUATION_MODES" :key="mode" :value="mode">
          {{ t(`settings.lyricSettings.punctuationModes.${mode}`) }}
        </option>
      </select>
    </label>
    <label class="credit-toggle parentheticals-setting">
      <span>{{ t('settings.lyricSettings.removeParentheticals') }}</span>
      <settings-capsule
        :model-value="lyricCreditConfig.removeLyricParentheticals"
        :aria-label="t('settings.lyricSettings.removeParentheticals')"
        @update:model-value="toggleParentheticals"
      />
    </label>
    <label class="credit-toggle">
      <span>{{ t('settings.lyricSettings.hideIntroOutroCredits') }}</span>
      <settings-capsule
        :model-value="lyricCreditConfig.hideIntroOutroCredits"
        :aria-label="t('settings.lyricSettings.hideIntroOutroCredits')"
        @update:model-value="toggle"
      />
    </label>
    <p>{{ t('settings.lyricSettings.creditDescription') }}</p>
    <label class="credit-editor">
      <span>{{ t('settings.lyricSettings.creditKeywords') }}</span>
      <textarea v-model="draft" rows="6" spellcheck="false" />
    </label>
    <p>{{ t('settings.lyricSettings.creditKeywordsHelp') }}</p>
    <div class="credit-actions">
      <button type="button" :disabled="!dirty" @click="save">
        {{ t('settings.lyricSettings.saveCreditKeywords') }}
      </button>
      <button type="button" @click="restore">
        {{ t('settings.lyricSettings.restoreCreditKeywords') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import SettingsCapsule from '@/components/settings/SettingsCapsule.vue';
import { lyricCreditConfig, saveLyricCreditConfig } from '@/services/lyricCreditConfig';
import { cleanCreditKeywords, DEFAULT_LYRIC_CREDIT_KEYWORDS } from '@/utils/lyricCredits';
import { LYRIC_PUNCTUATION_MODES, type LyricPunctuationMode } from '@/utils/lyricTextDisplay';

const { t } = useI18n();
const savedText = computed(() => lyricCreditConfig.value.lyricCreditKeywords.join('\n'));
const draft = ref(savedText.value);
watch(savedText, (value) => {
  draft.value = value;
});
const dirty = computed(() => draft.value !== savedText.value);
function setPunctuationMode(event: Event) {
  saveLyricCreditConfig({
    lyricPunctuationMode: (event.target as HTMLSelectElement).value as LyricPunctuationMode
  });
}
function toggleParentheticals(value: boolean) {
  saveLyricCreditConfig({ removeLyricParentheticals: value });
}
function toggle(value: boolean) {
  saveLyricCreditConfig({ hideIntroOutroCredits: value });
}
function save() {
  saveLyricCreditConfig({ lyricCreditKeywords: cleanCreditKeywords(draft.value.split(/\r?\n/u)) });
  draft.value = savedText.value;
}
function restore() {
  saveLyricCreditConfig({ lyricCreditKeywords: [...DEFAULT_LYRIC_CREDIT_KEYWORDS] });
  draft.value = savedText.value;
}
</script>

<style scoped>
.credit-settings {
  padding: 12px;
  border-radius: 16px;
  background: rgb(127 127 127 / 7%);
}
.credit-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  font-size: 14px;
}
.punctuation-setting {
  flex-wrap: wrap;
  margin-bottom: 12px;
  gap: 8px;
}
.punctuation-setting select {
  max-width: 100%;
  padding: 6px;
  border: 1px solid rgb(127 127 127 / 30%);
  border-radius: 8px;
  color: inherit;
  background: var(--m-surface-container, var(--cover-surface, Canvas));
  font: inherit;
}
.parentheticals-setting {
  padding-bottom: 12px;
  margin-bottom: 12px;
  border-bottom: 1px solid rgb(127 127 127 / 20%);
}
p {
  font-size: 12px;
  opacity: 0.65;
  margin: 8px 0 12px;
  line-height: 1.6;
}
.credit-editor {
  display: grid;
  gap: 8px;
  font-size: 13px;
}
textarea {
  width: 100%;
  box-sizing: border-box;
  resize: vertical;
  min-height: 100px;
  max-height: 320px;
  padding: 10px;
  border: 1px solid rgb(127 127 127 / 30%);
  border-radius: 10px;
  background: rgb(127 127 127 / 8%);
  color: inherit;
  font: inherit;
  line-height: 1.6;
}
.credit-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.credit-actions button {
  padding: 8px 12px;
  border-radius: 10px;
  background: rgb(127 127 127 / 15%);
  font: inherit;
  font-size: 12px;
}
.credit-actions button:disabled {
  opacity: 0.4;
}
</style>
