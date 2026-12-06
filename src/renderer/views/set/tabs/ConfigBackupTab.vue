<template>
  <section class="backup-page" :aria-busy="Boolean(busy)">
    <div v-if="!result" class="backup-card">
      <h2>{{ t('export') }}</h2>
      <p>{{ t('includes') }}</p>
      <n-button
        v-if="!generated"
        :loading="busy === 'export'"
        :disabled="Boolean(busy)"
        @click="generate"
      >
        {{ t('export') }}
      </n-button>
      <template v-else>
        <p>{{ t('keyExplanation') }}</p>
        <label for="generated-backup-key">{{ t('key') }}</label>
        <input
          id="generated-backup-key"
          ref="keyField"
          class="backup-key"
          :value="generated.recoveryKey"
          readonly
          autocomplete="off"
          spellcheck="false"
          @focus="keyField?.select()"
        />
        <div class="backup-actions">
          <n-button :disabled="Boolean(busy)" @click="copyKey">{{ t('copy') }}</n-button>
          <n-button
            type="primary"
            :loading="busy === 'save'"
            :disabled="Boolean(busy)"
            @click="save"
            >{{ t('save') }}</n-button
          >
          <n-button text :disabled="Boolean(busy)" @click="generated = null">{{
            t('close')
          }}</n-button>
        </div>
      </template>
    </div>

    <form v-if="!result" class="backup-card" @submit.prevent="preview">
      <h2>{{ t('import') }}</h2>
      <template v-if="!pending">
        <p>{{ t('restoreExplanation') }}</p>
        <label for="backup-file">{{ t('file') }}</label>
        <input
          id="backup-file"
          ref="fileField"
          type="file"
          accept=".json,application/json"
          :disabled="Boolean(busy)"
          @change="onFile"
        />
        <label for="backup-recovery-key">{{ t('key') }}</label>
        <input
          id="backup-recovery-key"
          v-model.trim="recoveryKey"
          class="backup-key"
          type="password"
          autocomplete="off"
          spellcheck="false"
          :disabled="Boolean(busy)"
        />
        <n-button
          attr-type="submit"
          :loading="busy === 'preview'"
          :disabled="!file || !recoveryKey || Boolean(busy)"
          >{{ t('preview') }}</n-button
        >
      </template>
      <template v-else>
        <h3>{{ t('preview') }}</h3>
        <p>
          {{
            t('summary', {
              general: Object.keys(pending.general).length + Object.keys(pending.auxiliary).length,
              player: Object.keys(pending.player).length,
              rules: Object.keys(pending.rules).length
            })
          }}
        </p>
        <div v-if="pending.accounts.length">
          <p>{{ t('accounts') }}</p>
          <ul>
            <li v-for="account in pending.accounts" :key="account.accountId">
              {{ account.platform }} · {{ account.nickname || account.userId || account.accountId }}
            </li>
          </ul>
        </div>
        <p>{{ t('confirmExplanation') }}</p>
        <div class="backup-actions">
          <n-button
            type="primary"
            :loading="busy === 'restore'"
            :disabled="Boolean(busy)"
            @click="restore"
            >{{ t('confirm') }}</n-button
          >
          <n-button :disabled="Boolean(busy)" @click="cancelImport">{{ t('cancel') }}</n-button>
        </div>
      </template>
    </form>

    <div v-if="result" class="backup-card" aria-live="polite">
      <h2>{{ t('restored') }}</h2>
      <p>{{ t('sessions', { count: result.restoredSessionCount }) }}</p>
      <div v-if="result.relogin.length">
        <p>{{ t('relogin') }}</p>
        <ul>
          <li v-for="account in result.relogin" :key="account">{{ account }}</li>
        </ul>
      </div>
      <div v-if="result.missing.length">
        <p>{{ t('assets') }}</p>
        <ul>
          <li v-for="(asset, index) in result.missing" :key="index">
            {{ t(asset.kind) }}{{ asset.name ? ` · ${asset.name}` : '' }}
          </li>
        </ul>
      </div>
      <n-button type="primary" @click="reload">{{ t('reload') }}</n-button>
    </div>
    <p v-if="notice" class="backup-feedback" :role="failed ? 'alert' : 'status'">{{ t(notice) }}</p>
  </section>
</template>

<script setup lang="ts">
import { NButton } from 'naive-ui';
import { ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave } from 'vue-router';

import {
  exportConfiguration,
  previewConfiguration,
  restoreConfiguration
} from '@/services/configBackup';
import { saveConfigurationFile } from '@/services/configBackupFile';
import { MAX_BACKUP_FILE_BYTES } from '@/utils/configBackupCrypto';

const { t: common } = useI18n();
const t = (key: string, values: Record<string, number> = {}) =>
  common(`settings.configBackup.${key}`, values);
const generated = shallowRef<Awaited<ReturnType<typeof exportConfiguration>> | null>(null);
const pending = shallowRef<Awaited<ReturnType<typeof previewConfiguration>> | null>(null);
const result = shallowRef<Awaited<ReturnType<typeof restoreConfiguration>> | null>(null);
const busy = ref('');
const file = shallowRef<File>();
const keyField = ref<HTMLInputElement>();
const fileField = ref<HTMLInputElement>();
const recoveryKey = ref('');
const notice = ref('');
const failed = ref(false);
const show = (key: string, isError = false) => {
  notice.value = key;
  failed.value = isError;
};
const reload = () => window.location.reload();
onBeforeRouteLeave(() => {
  if (busy.value === 'restore') return false;
  if (result.value) setTimeout(reload, 0);
  return true;
});

async function generate() {
  show('');
  busy.value = 'export';
  try {
    generated.value = await exportConfiguration();
  } catch {
    show('exportError', true);
  } finally {
    busy.value = '';
  }
}
async function copyKey() {
  if (!generated.value) return;
  try {
    await navigator.clipboard.writeText(generated.value.recoveryKey);
  } catch {
    keyField.value?.focus();
    if (!document.execCommand('copy')) return show('copyError', true);
  }
  show('copied');
}
async function save() {
  if (!generated.value) return;
  show('');
  busy.value = 'save';
  try {
    const status = await saveConfigurationFile(generated.value.content);
    if (status === 'saved' || status === 'download') show(status);
  } catch {
    show('saveError', true);
  } finally {
    busy.value = '';
  }
}
function onFile(event: Event) {
  file.value = (event.target as HTMLInputElement).files?.[0];
  show('');
}
function cancelImport() {
  pending.value = null;
  file.value = undefined;
  if (fileField.value) fileField.value.value = '';
  recoveryKey.value = '';
  show('');
}
async function preview() {
  if (!file.value || !recoveryKey.value || busy.value) return;
  if (file.value.size > MAX_BACKUP_FILE_BYTES) return show('sizeError', true);
  busy.value = 'preview';
  show('');
  try {
    pending.value = await previewConfiguration(await file.value.text(), recoveryKey.value);
    recoveryKey.value = '';
  } catch (error) {
    show(
      error instanceof Error && error.message === 'Unsupported backup version'
        ? 'versionError'
        : 'readError',
      true
    );
  } finally {
    busy.value = '';
  }
}
async function restore() {
  if (!pending.value || busy.value) return;
  busy.value = 'restore';
  show('');
  try {
    result.value = await restoreConfiguration(pending.value);
    cancelImport();
    generated.value = null;
  } catch {
    show('restoreError', true);
  } finally {
    busy.value = '';
  }
}
</script>

<style scoped>
.backup-page {
  display: grid;
  gap: 16px;
}
.backup-card {
  background: var(--cover-surface, var(--m-surface-container));
  border: 1px solid var(--cover-border, var(--m-outline-variant));
  border-radius: 18px;
  padding: 18px;
  display: grid;
  gap: 10px;
  justify-items: start;
  min-width: 0;
}
.backup-card h2,
.backup-card h3,
.backup-card p,
.backup-card ul {
  margin: 0;
}
.backup-card h2 {
  font-size: 1.1rem;
}
.backup-card p {
  color: var(--cover-text-secondary, var(--m-text-secondary));
}
.backup-card ul {
  padding-inline-start: 1.5em;
  overflow-wrap: anywhere;
}
.backup-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.backup-key {
  width: min(100%, 440px);
  min-width: 0;
  min-height: 42px;
  border: 1px solid var(--cover-border, var(--m-outline-variant));
  border-radius: 9px;
  padding: 8px;
  background: var(--cover-bg, var(--m-bg));
  color: inherit;
  font:
    1rem ui-monospace,
    monospace;
}
.backup-key:focus-visible {
  outline: 2px solid var(--accent-color);
  outline-offset: 2px;
}
.backup-card input[type='file'] {
  max-width: 100%;
}
.backup-feedback {
  overflow-wrap: anywhere;
}
</style>
