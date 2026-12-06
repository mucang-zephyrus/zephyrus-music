<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="test-notice"
      aria-label="测试版首次使用与鸣谢设置"
      @cancel.prevent="handleCancel"
    >
      <div class="notice-inner">
        <header class="notice-heading">
          <h2 tabindex="-1">{{ managedElsewhere ? '已完成鸣谢选择' : title }}</h2>
          <ol v-if="!managedElsewhere" class="stepper" aria-label="当前进度" role="list">
            <li
              v-for="({ key, label }, index) in visibleSteps"
              :key="key"
              :aria-current="index === currentIndex ? 'step' : undefined"
              :class="{ 'is-complete': index < currentIndex }"
            >
              <span class="step-label">{{ label }}</span>
              <span class="step-node" aria-hidden="true"></span>
              <span
                v-if="index < visibleSteps.length - 1"
                class="step-link"
                aria-hidden="true"
              ></span>
            </li>
          </ol>
        </header>

        <div class="step-stage" :class="direction">
          <Transition name="notice-step" @before-leave="deactivatePanel">
            <section :key="managedElsewhere ? 'managed' : step" class="step-panel">
              <template v-if="managedElsewhere">
                <p>已在另一台设备作出选择。可在原设备的「关于」修改。</p>
                <footer><button type="button" @click="closeNotice">关闭</button></footer>
              </template>

              <template v-else-if="step === 'notice'">
                <p>测试版可能不稳定。遇到问题时，请在反馈里附上版本号、设备和复现步骤。</p>
                <div class="notice-links">
                  <a
                    :href="feedbackUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    @click="openFeedback"
                  >
                    反馈 Bug（GitHub）<span aria-hidden="true">↗</span>
                  </a>
                  <a v-if="!native && testDownload" :href="testDownload" download>
                    下载 Android 测试包<span aria-hidden="true">↓</span>
                  </a>
                </div>
                <footer>
                  <button type="button" :disabled="busy" @click="continueUsing">继续使用</button>
                </footer>
              </template>

              <template v-else-if="step === 'consent'">
                <p>
                  是否愿意在正式版鸣谢中公开您的显示名称和头像？同一音乐账号在其他设备上也会沿用您的选择。
                </p>
                <p v-if="error" class="notice-error" role="alert">{{ error }}</p>
                <footer class="consent-actions">
                  <div class="action-pair">
                    <button type="button" class="secondary" :disabled="busy" @click="finish(null)">
                      {{ edit ? '取消公开' : '不公开' }}
                    </button>
                    <button type="button" :disabled="busy" @click="goTo('identity')">
                      愿意公开
                    </button>
                  </div>
                  <button type="button" class="quiet" :disabled="busy" @click="closeNotice">
                    {{ edit ? '取消' : '稍后决定' }}
                  </button>
                </footer>
              </template>

              <form v-else @submit.prevent="finish(credit)">
                <p>选择一个账号的昵称和头像，或填写自己的展示资料。</p>
                <label>
                  展示资料
                  <select id="credit-profile" v-model="selection" :disabled="busy">
                    <option value="">自己填写</option>
                    <option
                      v-for="account in profileAccounts"
                      :key="account.accountId"
                      :value="account.accountId"
                    >
                      {{ account.nickname }} · {{ account.platform }}
                    </option>
                  </select>
                </label>
                <div v-if="!selectedAccount" class="custom-profile">
                  <label>
                    显示名称
                    <input
                      id="credit-name"
                      v-model.trim="name"
                      maxlength="48"
                      required
                      :disabled="busy"
                    />
                  </label>
                  <div class="avatar-field">
                    <span>头像（可选）</span>
                    <div class="avatar-row" role="group" aria-label="头像图片">
                      <div class="avatar-preview">
                        <img v-if="avatarPreview" :src="avatarPreview" alt="头像预览" />
                        <span v-else aria-hidden="true">{{ name.slice(0, 1) }}</span>
                      </div>
                      <input
                        ref="avatarInput"
                        type="file"
                        accept="image/*"
                        hidden
                        :disabled="busy || preparingAvatar"
                        @change="selectAvatar"
                      />
                      <button
                        type="button"
                        class="secondary"
                        :disabled="busy || preparingAvatar"
                        @click="avatarInput?.click()"
                      >
                        {{
                          preparingAvatar ? '正在处理…' : avatarPreview ? '更换图片' : '选择图片'
                        }}
                      </button>
                      <button
                        v-if="avatarPreview"
                        type="button"
                        class="quiet"
                        :disabled="busy || preparingAvatar"
                        @click="removeAvatar"
                      >
                        移除
                      </button>
                    </div>
                    <p v-if="avatarError" class="notice-error" role="alert">{{ avatarError }}</p>
                  </div>
                </div>
                <p v-if="error" class="notice-error" role="alert">{{ error }}</p>
                <footer>
                  <button type="button" class="secondary" :disabled="busy" @click="goTo('consent')">
                    返回
                  </button>
                  <button type="submit" :disabled="busy || preparingAvatar || !credit.name">
                    {{ busy ? '正在保存…' : '保存并继续' }}
                  </button>
                </footer>
              </form>
            </section>
          </Transition>
        </div>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { openExternalUrl } from '@/api/bilibili';
import { type CreditProfile, loadTesterCredit, saveTesterCredit } from '@/api/testerCredits';
import { isAndroidNative } from '@/services/androidNative';
import { usePlatformAccountsStore } from '@/store/modules/platformAccounts';
import { APP_VERSION } from '@/utils/appVersion';
import { compressImage } from '@/utils/imageCompress';
import { getLatestReleaseInfo } from '@/utils/update';

const props = defineProps<{ edit?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const accountStore = usePlatformAccountsStore();
const dialog = ref<HTMLDialogElement>();
const native = isAndroidNative();
const steps = [
  { key: 'notice', label: '测试说明' },
  { key: 'consent', label: '鸣谢选择' },
  { key: 'identity', label: '展示资料' }
] as const;
type Step = (typeof steps)[number]['key'];
const step = ref<Step>(props.edit ? 'consent' : 'notice');
const direction = ref<'forward' | 'backward'>('forward');
const visibleSteps = computed(() => (props.edit ? steps.slice(1) : steps));
const currentIndex = computed(() => visibleSteps.value.findIndex(({ key }) => key === step.value));
const title = computed(() =>
  step.value === 'notice'
    ? `测试版本 ${APP_VERSION}`
    : step.value === 'consent'
      ? '测试人员鸣谢'
      : '您希望如何显示？'
);
const feedbackUrl =
  'https://github.com/mucang-zephyrus/zephyrus-music/issues/new?template=bug-report.zh-CN.yml';
const storageKey = `test-version-acknowledged:${APP_VERSION}`;
const creditKey = `tester-credit-choice:${APP_VERSION.split('-')[0]}`;
const managedElsewhere = ref(false);
const selection = ref('');
const name = ref('');
const savedAvatar = ref('');
const savedAvatarIsUpload = ref(false);
const avatarUpload = ref<{ base64: string; dataUrl: string }>();
const avatarPreview = computed(() => avatarUpload.value?.dataUrl || savedAvatar.value);
const avatarInput = ref<HTMLInputElement>();
const avatarError = ref('');
const preparingAvatar = ref(false);
const error = ref('');
const busy = ref(false);
const testDownload = ref('');
const accountKeys = computed(() =>
  accountStore.accounts
    .filter((account) => account.userId && account.loginMethod !== 'uid')
    .map((account) => `${account.platform}:${account.userId}`)
);
const profileAccounts = computed(() => accountStore.accounts.filter((account) => account.nickname));
const selectedAccount = computed(() =>
  profileAccounts.value.find((account) => account.accountId === selection.value)
);
const credit = computed<CreditProfile>(() => {
  const account = selectedAccount.value;
  if (account) {
    return {
      name: account.nickname.trim().slice(0, 48),
      avatar: account.avatarUrl?.replace(/^http:/, 'https:') || ''
    };
  }
  if (avatarUpload.value) return { name: name.value, avatarUpload: avatarUpload.value.base64 };
  if (savedAvatarIsUpload.value) return { name: name.value, keepUploadedAvatar: true };
  return { name: name.value, avatar: savedAvatar.value };
});

async function selectAvatar(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  avatarError.value = '';
  if (file.size > 20 * 1024 * 1024) {
    avatarError.value = '请选择 20 MB 以内的图片。';
    return;
  }
  preparingAvatar.value = true;
  try {
    let image = await compressImage(file, 256, 0.85);
    if (image.base64.length > 80 * 1024) image = await compressImage(file, 192, 0.75);
    if (image.base64.length > 80 * 1024 || !image.dataUrl.startsWith('data:image/jpeg;base64,')) {
      throw new Error('Invalid avatar image');
    }
    avatarUpload.value = image;
  } catch {
    avatarError.value = '无法读取这张图片，请换一张。';
  } finally {
    preparingAvatar.value = false;
  }
}

function removeAvatar() {
  savedAvatar.value = '';
  savedAvatarIsUpload.value = false;
  avatarUpload.value = undefined;
  avatarError.value = '';
}

function goTo(next: Step) {
  direction.value = next === 'consent' && step.value === 'identity' ? 'backward' : 'forward';
  error.value = '';
  step.value = next;
}

function focusHeading() {
  const modal = dialog.value;
  if (!modal?.open) return;
  modal.scrollTop = 0;
  modal.querySelector<HTMLElement>('.notice-heading h2')?.focus({ preventScroll: true });
}

function deactivatePanel(panel: Element) {
  panel.setAttribute('inert', '');
}

watch([step, managedElsewhere], focusHeading, { flush: 'post' });

function handleCancel() {
  if (busy.value) return;
  if (!managedElsewhere.value && step.value === 'identity') goTo('consent');
  else if (props.edit || step.value === 'consent') closeNotice();
}

function closeNotice() {
  dialog.value?.close();
  emit('close');
}

function acknowledge() {
  localStorage.setItem(storageKey, '1');
  closeNotice();
}

function continueUsing() {
  if (localStorage.getItem(creditKey)) acknowledge();
  else goTo('consent');
}

function rememberDecision() {
  localStorage.setItem(creditKey, '1');
  acknowledge();
}

watch(accountKeys, async (keys) => {
  if (props.edit || busy.value || !dialog.value?.open || !keys.length) return;
  const profile = await loadTesterCredit(keys).catch(() => null);
  if (profile?.decided && keys === accountKeys.value && !busy.value) rememberDecision();
});

onMounted(async () => {
  const localChoice = localStorage.getItem(creditKey);
  if (!props.edit && localChoice && localStorage.getItem(storageKey)) return;

  const profile = await loadTesterCredit(accountKeys.value).catch(() => null);
  if (props.edit) {
    managedElsewhere.value = Boolean(profile?.decided && !profile.owned);
    name.value = profile?.name || '';
    savedAvatar.value = profile?.avatar || '';
    savedAvatarIsUpload.value = Boolean(profile?.uploadedAvatar);
  } else if (profile?.decided) {
    rememberDecision();
    return;
  }
  dialog.value?.showModal();
  await nextTick();
  focusHeading();
  if (!native)
    void getLatestReleaseInfo(APP_VERSION).then((release) => {
      testDownload.value = release?.assets[0]?.browser_download_url || '';
    });
});

async function finish(profile: CreditProfile | null) {
  if (busy.value || preparingAvatar.value) return;
  busy.value = true;
  error.value = '';
  try {
    const saved = await saveTesterCredit(accountKeys.value, profile);
    if (props.edit && !saved) {
      managedElsewhere.value = true;
      return;
    }
    rememberDecision();
  } catch {
    error.value = '暂时无法保存，请重试。';
  } finally {
    busy.value = false;
  }
}

function openFeedback(event: MouseEvent) {
  if (!native) return;
  event.preventDefault();
  openExternalUrl(feedbackUrl);
}
</script>

<style scoped>
.test-notice {
  --notice-ease: cubic-bezier(0.22, 0.8, 0.2, 1);
  position: fixed;
  inset: 0;
  width: min(28rem, calc(100% - 2rem));
  max-width: calc(100% - 2rem - env(safe-area-inset-left) - env(safe-area-inset-right));
  max-height: calc(100% - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  max-height: calc(100dvh - 2rem - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  margin: auto;
  padding: 0;
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--floating-line);
  border-radius: 28px;
  background: var(--floating-surface);
  color: var(--floating-text);
  box-shadow: 0 20px 72px #0003;
}
.test-notice[open] {
  animation: notice-in 280ms var(--notice-ease) both;
}
.test-notice::backdrop {
  background: #0007;
  animation: backdrop-in 200ms ease-out both;
}
.notice-inner {
  padding: clamp(18px, 5vw, 28px);
}
.notice-heading {
  --heading-leading: 1.25;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
  font-size: clamp(1.125rem, 4.5vw, 1.625rem);
  line-height: var(--heading-leading);
}
.stepper,
.stepper li {
  display: flex;
  flex: none;
  align-items: center;
  gap: 4px;
}
.stepper {
  min-height: calc(var(--heading-leading) * 1em);
  margin: 0 0 0 auto;
  padding: 0;
  list-style: none;
}
.step-label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.step-node {
  width: 8px;
  height: 8px;
  border: 1px solid var(--floating-muted);
  border-radius: 50%;
  transition:
    background-color 180ms ease,
    border-color 180ms ease,
    box-shadow 180ms ease;
}
.step-link {
  width: 9px;
  height: 1px;
  background: var(--floating-line);
  transition: background-color 180ms ease;
}
[aria-current='step'] .step-node,
.is-complete .step-node {
  border-color: var(--floating-primary);
  background: var(--floating-primary);
}
.is-complete .step-node {
  box-shadow: inset 0 0 0 1px var(--floating-surface);
}
.is-complete .step-link {
  background: var(--floating-muted);
}
.step-stage {
  --step-travel: 14px;
  position: relative;
  overflow: clip;
  overflow-clip-margin: 5px;
}
.step-stage.backward {
  --step-travel: -14px;
}
.step-panel {
  min-width: 0;
}
.notice-step-enter-active {
  transition:
    opacity 220ms ease-out,
    transform 250ms var(--notice-ease);
}
.notice-step-leave-active {
  position: absolute;
  inset: 0 0 auto;
  pointer-events: none;
  transition:
    opacity 140ms ease-in,
    transform 180ms var(--notice-ease);
}
.notice-step-enter-from {
  opacity: 0;
  transform: translateX(var(--step-travel));
}
.notice-step-leave-to {
  opacity: 0;
  transform: translateX(calc(-1 * var(--step-travel)));
}
h2 {
  min-width: 0;
  margin: 0;
  font-size: inherit;
  font-weight: 720;
  line-height: inherit;
  overflow-wrap: anywhere;
}
h2:focus {
  outline: none;
}
p {
  margin: 0;
  color: var(--floating-muted);
  font-size: 0.9375rem;
  line-height: 1.6;
}
.notice-links {
  display: grid;
  margin-top: 14px;
  border-block: 1px solid var(--floating-line);
}
.notice-links a {
  display: flex;
  min-height: 44px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--floating-text);
  font-size: 0.875rem;
  text-decoration: none;
}
.notice-links a + a {
  border-top: 1px solid var(--floating-line);
}
.notice-links a span {
  color: var(--floating-muted);
  transition: transform 160ms var(--notice-ease);
}
form,
.custom-profile {
  display: grid;
  gap: 12px;
}
form label {
  display: grid;
  gap: 5px;
  font-size: 0.8125rem;
  font-weight: 650;
}
input,
select {
  width: 100%;
  min-height: 44px;
  padding: 9px 12px;
  color: inherit;
  background: var(--floating-inset);
  border: 1px solid var(--floating-line);
  border-radius: 12px;
  font-size: 1rem;
  font-weight: 400;
}
.avatar-field {
  display: grid;
  gap: 5px;
  font-size: 0.8125rem;
  font-weight: 650;
}
.avatar-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.avatar-preview {
  display: grid;
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--floating-line);
  border-radius: 50%;
  background: var(--floating-inset);
  color: var(--floating-muted);
}
.avatar-preview img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.avatar-preview span {
  font-size: 1rem;
}
.avatar-row button {
  padding-inline: 0.75rem;
}
:global(.dark) .test-notice {
  color-scheme: dark;
}
footer,
.action-pair {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
footer {
  margin-top: 20px;
}
form footer {
  margin-top: 4px;
}
.consent-actions {
  flex-direction: column;
  align-items: stretch;
}
.action-pair > button {
  flex: 1;
}
button {
  min-height: 44px;
  padding: 0.55rem 1.1rem;
  border-radius: 999px;
  background: var(--floating-primary);
  color: var(--floating-on-primary);
  font-size: 0.875rem;
  font-weight: 650;
  transition:
    transform 160ms var(--notice-ease),
    opacity 160ms ease-out;
}
button:active:not(:disabled) {
  transform: scale(0.97);
}
button:disabled {
  opacity: 0.55;
}
.secondary {
  color: var(--floating-text);
  background: var(--floating-control);
}
.quiet {
  align-self: center;
  color: var(--floating-muted);
  background: transparent;
}
:is(button, a, input, select):focus-visible {
  outline: 2px solid var(--floating-primary);
  outline-offset: 2px;
}
.notice-error {
  margin-top: 8px;
  color: var(--floating-danger);
}
@media (hover: hover) {
  .notice-links a:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .notice-links a:hover span {
    transform: translateX(2px);
  }
}
@media (max-height: 520px) {
  .notice-inner {
    padding-block: 16px;
  }
}
@media (min-width: 540px) and (max-height: 520px) {
  .custom-profile {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  form {
    gap: 8px;
  }
}
@keyframes notice-in {
  from {
    opacity: 0;
    transform: translateY(8px) scale(0.985);
  }
}
@keyframes backdrop-in {
  from {
    opacity: 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .test-notice[open],
  .test-notice::backdrop {
    animation: none;
  }
  .notice-step-enter-active,
  .notice-step-leave-active,
  .step-node,
  .step-link,
  button,
  .notice-links a span {
    transition: none;
  }
  .notice-step-enter-from {
    opacity: 1;
    transform: none;
  }
  .notice-step-leave-active {
    visibility: hidden;
  }
  button:active:not(:disabled),
  .notice-links a:hover span {
    transform: none;
  }
}
</style>
