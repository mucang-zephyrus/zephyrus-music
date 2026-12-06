<template>
  <Teleport to="body">
    <dialog ref="dialog" class="agreement" aria-labelledby="agreement-title" @cancel.prevent>
      <div class="agreement-inner">
        <header>
          <h2 id="agreement-title" ref="heading" tabindex="-1">{{ t('comp.agreement.title') }}</h2>
          <p>{{ t('comp.agreement.read') }}</p>
        </header>
        <div
          class="agreement-markdown"
          role="region"
          aria-labelledby="agreement-title"
          tabindex="0"
          lang="zh-CN"
          v-html="agreementHtml"
        ></div>
        <footer>
          <button type="button" @click="decline">
            {{ t(native ? 'comp.agreement.exit' : 'comp.agreement.decline') }}
          </button>
          <button type="button" class="primary" @click="accept">
            {{ t('comp.agreement.accept') }}
          </button>
        </footer>
        <p v-if="declined" class="declined" role="status">{{ t('comp.agreement.closeTab') }}</p>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { marked } from 'marked';
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { exitApp, isAndroidNative } from '@/services/androidNative';
import { registerMobileBackLayer } from '@/services/mobileBackStack';
import { userAgreementText } from '@/utils/userAgreement';

const emit = defineEmits<{ agree: [] }>();
const { t } = useI18n();
const dialog = ref<HTMLDialogElement>();
const heading = ref<HTMLElement>();
const declined = ref(false);
const native = isAndroidNative();
const agreementHtml = marked.parse(userAgreementText, { async: false });

function accept() {
  localStorage.setItem('disclaimer_agreed_timestamp', Date.now().toString());
  dialog.value?.close();
  emit('agree');
}

function decline() {
  if (native) exitApp();
  else declined.value = true;
}

const unregisterBack = registerMobileBackLayer({
  id: 'user-agreement',
  priority: 2000,
  isActive: () => Boolean(dialog.value?.open),
  onBack: () => true
});

onMounted(() => {
  dialog.value?.showModal();
  heading.value?.focus();
});
onBeforeUnmount(unregisterBack);
</script>

<style scoped>
.agreement {
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(560px, calc(100% - 32px));
  max-height: min(720px, calc(100dvh - 32px));
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--floating-line);
  border-radius: 20px;
  background: var(--floating-surface);
  color: var(--floating-text);
}

.agreement::backdrop {
  background: rgb(0 0 0 / 58%);
}

.agreement-inner {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  max-height: min(718px, calc(100dvh - 34px));
}

header,
footer {
  flex: none;
  padding: 14px 18px;
}

header h2 {
  margin: 0;
  font-size: 19px;
  font-weight: 700;
}

header p,
.declined {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--floating-muted);
}

.agreement-markdown {
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 12px 18px;
  border-block: 1px solid var(--floating-line);
  font-size: 14px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  user-select: text;
}

.agreement-markdown:focus-visible {
  outline-offset: -3px;
}

.agreement-markdown :deep(h1) {
  display: none;
}

.agreement-markdown :deep(h2) {
  margin: 1em 0 0.35em;
  font-size: 15px;
  font-weight: 700;
}

.agreement-markdown :deep(p) {
  margin: 0.55em 0;
}

.agreement-markdown :deep(a) {
  text-decoration: underline;
}

footer {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

button {
  flex: 1 1 105px;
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

.declined {
  padding: 0 18px 12px;
}
</style>
