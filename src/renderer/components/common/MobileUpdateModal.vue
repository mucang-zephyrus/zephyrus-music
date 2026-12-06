<template>
  <Teleport to="body">
    <Transition name="update-modal">
      <div v-if="cardVisible" class="update-backdrop" @click.self="handleBackdropDismiss">
        <section
          class="update-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-card-title"
        >
          <!-- 与「游离」同源的 Mesh drift 背景 + 压暗层保证可读性 -->
          <shader-mesh-drift class="card-shader" />
          <div class="card-shade" aria-hidden="true" />
          <header class="card-brand stag" style="--stag-delay: 0ms">Zephyrus</header>

          <!-- 阶段一：居中标题 -->
          <div v-if="stage === 'splash'" class="card-splash">
            <p class="splash-kicker stag" style="--stag-delay: 140ms">
              {{
                scenario === 'welcome' ? t('comp.update.welcomeTitle') : t('comp.update.brandNew')
              }}
            </p>
            <p class="splash-version stag" style="--stag-delay: 300ms">v{{ displayedVersion }}</p>
          </div>

          <!-- 阶段二：更新点列表 -->
          <div v-else class="card-body">
            <div id="update-card-title" class="body-head stag" style="--stag-delay: 80ms">
              <p class="head-kicker">
                {{ scenario === 'welcome' ? t('comp.update.whatsNew') : t('comp.update.brandNew') }}
              </p>
              <p class="head-version">v{{ displayedVersion }}</p>
            </div>
            <div class="card-divider head-divider stag" style="--stag-delay: 180ms" />

            <div v-if="!showTesters" class="card-list">
              <template v-if="changelogItems.length">
                <div
                  v-for="(item, index) in changelogItems"
                  :key="item.title + index"
                  class="changelog-item stag"
                  :style="{ '--stag-delay': `${260 + index * 110}ms` }"
                >
                  <span class="item-icon"><i :class="item.icon" /></span>
                  <div class="item-copy">
                    <p class="item-title">{{ item.title }}</p>
                    <p v-if="item.desc" class="item-desc">{{ item.desc }}</p>
                  </div>
                </div>
              </template>
              <!-- 发布说明无结构化条目时退回整段说明；两者皆无时给空态文案 -->
              <template v-else>
                <div
                  v-if="parsedReleaseNotes.trim()"
                  class="changelog-fallback stag"
                  style="--stag-delay: 260ms"
                  v-html="parsedReleaseNotes"
                />
                <p v-else class="changelog-empty stag" style="--stag-delay: 260ms">
                  {{ t('comp.update.noNotes') }}
                </p>
              </template>
              <button
                v-if="testers.length"
                type="button"
                class="testers-link stag"
                style="--stag-delay: 560ms"
                @click="showTesters = true"
              >
                {{ t('comp.update.viewTesters') }}
              </button>
            </div>
            <div v-else class="card-list testers-view stag" style="--stag-delay: 60ms">
              <tester-credits :testers="testers" :expanded="true" />
              <button type="button" class="testers-back" @click="showTesters = false">
                返回更新公告
              </button>
            </div>

            <div class="card-divider footer-divider stag" style="--stag-delay: 660ms" />
            <div class="card-footer stag" style="--stag-delay: 760ms">
              <div v-if="downloadState === 'downloading'" class="download-block">
                <div class="download-meta">
                  <span>{{ t('comp.update.downloading') }}</span>
                  <span>{{ downloadProgressText }}</span>
                </div>
                <div class="download-track">
                  <div
                    class="download-fill"
                    :style="{ width: `${Math.round(downloadProgress * 100)}%` }"
                  />
                </div>
                <p v-if="downloadSpeedText" class="download-speed">{{ downloadSpeedText }}</p>
              </div>
              <p v-else-if="downloadState === 'error'" class="download-error">
                {{ t('comp.update.downloadFailed') }}：{{ downloadError }}
              </p>
              <div class="footer-buttons">
                <button
                  v-if="scenario === 'update'"
                  type="button"
                  class="btn-ghost"
                  :disabled="downloadState === 'downloading'"
                  @click="handleLater"
                >
                  {{ t('comp.update.noThanks') }}
                </button>
                <button
                  v-if="scenario === 'welcome'"
                  type="button"
                  class="btn-pill"
                  @click="finishWelcome"
                >
                  {{ t('comp.update.done') }}
                </button>
                <button v-else type="button" class="btn-pill" @click="handlePrimaryAction">
                  <i
                    :class="
                      downloadState === 'ready' ? 'ri-check-double-line' : 'ri-download-2-line'
                    "
                  />
                  {{ primaryLabel }}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { useMessage } from 'naive-ui';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import { fetchTesterCredits, type TesterCredit } from '@/api/testerCredits';
import TesterCredits from '@/components/common/TesterCredits.vue';
import ShaderMeshDrift from '@/components/lyric/ShaderMeshDrift.vue';
import { closeUpdateModal, openUpdateModal, updateModalState } from '@/composables/useUpdateModal';
import {
  getApkDownloadState,
  installApkFromCache,
  isAndroidNative,
  startApkDownload
} from '@/services/androidNative';
import { APP_VERSION, IS_TEST_BUILD } from '@/utils/appVersion';
import { parseChangelog, resolveWelcomeNotes } from '@/utils/changelog';
import { renderReleaseNotes } from '@/utils/releaseNotes';
import { checkUpdate, type UpdateResult } from '@/utils/update';

const { t } = useI18n();
const message = useMessage();

const REMIND_LATER_KEY = 'update_remind_later_timestamp';
const APK_READY_KEY = 'apk_update_ready';
const LAST_SEEN_VERSION_KEY = 'app-last-seen-version';
const SERVER_DOWNLOAD_URL = 'https://mucang.xyz/zephyrus/apks/zephyrus-player-latest.apk';
/** 阶段一（居中标题）停留时长 */
const SPLASH_MS = 1600;

// ==================== 场景与阶段 ====================
// update=发现新版本（composable 驱动）；welcome=版本变化后的更新完成欢迎
const welcomeActive = ref(false);
const scenario = computed<'update' | 'welcome'>(() => (welcomeActive.value ? 'welcome' : 'update'));
const stage = ref<'splash' | 'list'>('splash');
let stageTimer = 0;

const cardVisible = computed(() => updateModalState.value.show || welcomeActive.value);
const updateInfo = computed<UpdateResult | null>(() => updateModalState.value.info);
const displayedVersion = computed(
  () =>
    (scenario.value === 'welcome' ? APP_VERSION : updateInfo.value?.latestVersion) || APP_VERSION
);

function startStageFlow() {
  window.clearTimeout(stageTimer);
  stage.value = 'splash';
  stageTimer = window.setTimeout(() => {
    stage.value = 'list';
  }, SPLASH_MS);
}

watch(cardVisible, (visible) => {
  window.clearTimeout(stageTimer);
  if (visible) {
    startStageFlow();
  } else {
    stage.value = 'splash';
    showTesters.value = false;
  }
});

function finishWelcome() {
  welcomeActive.value = false;
}

function handleBackdropDismiss() {
  if (scenario.value === 'welcome') finishWelcome();
  else handleLater();
}

// ==================== 结构化更新点解析 ====================
// 解析规则在 utils/changelog：`- 标题 | 说明 | ri-图标名`（说明与图标可省略）

const changelogItems = computed(() => {
  if (scenario.value === 'update') {
    return parseChangelog(updateInfo.value?.releaseInfo?.body || '');
  }
  // 欢迎卡时应用已是最新版、检查更新不会给出 body：读构建期注入的当前版本说明
  return parseChangelog(
    resolveWelcomeNotes(
      typeof __RELEASE_NOTES__ === 'string' ? __RELEASE_NOTES__ : '',
      updateInfo.value?.releaseInfo?.body
    )
  );
});

const parsedReleaseNotes = computed(() =>
  renderReleaseNotes(
    scenario.value === 'update'
      ? updateInfo.value?.releaseInfo?.body || ''
      : resolveWelcomeNotes(
          typeof __RELEASE_NOTES__ === 'string' ? __RELEASE_NOTES__ : '',
          updateInfo.value?.releaseInfo?.body
        )
  )
);

const hasChangelog = computed(
  () => changelogItems.value.length > 0 || parsedReleaseNotes.value.trim().length > 0
);

// ==================== 下载（自原实现平移） ====================
const downloadState = ref<'idle' | 'downloading' | 'ready' | 'error'>('idle');
const downloadProgress = ref(0);
const downloadError = ref('');
const downloadSpeed = ref(0);
const downloadElapsed = ref(0);
const downloadMode = ref<'foreground' | 'background'>('foreground');

const totalSize = computed(() => Number(updateInfo.value?.releaseInfo?.assets?.[0]?.size) || 0);
const downloadProgressText = computed(() => {
  if (totalSize.value > 0 && downloadProgress.value > 0) {
    const doneMB = ((totalSize.value * downloadProgress.value) / 1024 / 1024).toFixed(1);
    const totalMB = (totalSize.value / 1024 / 1024).toFixed(1);
    return `${Math.round(downloadProgress.value * 100)}% (${doneMB}/${totalMB} MB)`;
  }
  return `${Math.round(downloadProgress.value * 100)}%`;
});
const downloadSpeedText = computed(() => {
  if (downloadSpeed.value > 0) {
    return `速度 ${downloadSpeed.value.toFixed(1)} MB/s · 已用 ${Math.round(downloadElapsed.value)}s`;
  }
  return '';
});

const primaryLabel = computed(() =>
  downloadState.value === 'downloading'
    ? t('comp.update.backgroundDownload')
    : downloadState.value === 'ready'
      ? t('comp.update.installNow')
      : t('comp.update.nowUpdate')
);

const testers = ref<TesterCredit[]>([]);
const showTesters = ref(false);
watch(
  [cardVisible, () => updateInfo.value?.latestVersion],
  async ([visible, version], _, onCleanup) => {
    showTesters.value = false;
    testers.value = [];
    if (!visible || scenario.value !== 'update' || !version || IS_TEST_BUILD) return;
    let current = true;
    onCleanup(() => {
      current = false;
    });
    const list = await fetchTesterCredits(String(version));
    if (current) testers.value = list;
  }
);

const shouldShowReminder = (): boolean => {
  const savedTime = parseInt(localStorage.getItem(REMIND_LATER_KEY) || '', 10);
  return !savedTime || Date.now() - savedTime >= 24 * 60 * 60 * 1000;
};

const handleLater = () => {
  localStorage.setItem(REMIND_LATER_KEY, Date.now().toString());
  // 下载中点击“稍后安装”：转为后台下载，完成后仍可安装
  if (downloadState.value === 'downloading') {
    downloadMode.value = 'background';
  } else {
    clearDownloadTimer();
  }
  closeUpdateModal();
};

let downloadTimer: number | null = null;
let downloadStartedAt = 0;

const clearDownloadTimer = () => {
  if (downloadTimer) {
    window.clearInterval(downloadTimer);
    downloadTimer = null;
  }
};

const installDownloadedApk = () => {
  installApkFromCache('zephyrus-update.apk');
  closeUpdateModal();
};

/**
 * 启动原生下载并轮询进度；前台模式完成后自动安装，后台模式完成后记录就绪
 */
const startDownload = (url: string) => {
  downloadState.value = 'downloading';
  downloadProgress.value = 0;
  downloadError.value = '';
  downloadSpeed.value = 0;
  downloadElapsed.value = 0;
  downloadStartedAt = Date.now();
  startApkDownload(url, totalSize.value);

  clearDownloadTimer();
  downloadTimer = window.setInterval(() => {
    const state = getApkDownloadState();
    if (!state) return;

    const expected = state.expected || totalSize.value;
    if (state.error) {
      clearDownloadTimer();
      if (downloadMode.value === 'background') {
        message.error(state.message || t('comp.update.downloadFailed'));
      } else {
        downloadState.value = 'error';
        downloadError.value = state.message || t('comp.update.downloadFailed');
      }
      return;
    }
    if (state.done) {
      clearDownloadTimer();
      downloadProgress.value = 1;
      if (downloadMode.value === 'background') {
        localStorage.setItem(APK_READY_KEY, updateInfo.value?.latestVersion || '1');
        message.success(t('comp.update.backgroundDone'));
      } else {
        downloadState.value = 'ready';
        installDownloadedApk();
      }
      return;
    }

    downloadProgress.value = expected > 0 ? Math.min(1, state.bytes / expected) : 0;
    const elapsed = (Date.now() - downloadStartedAt) / 1000;
    downloadElapsed.value = elapsed;
    if (elapsed > 0) downloadSpeed.value = state.bytes / 1024 / 1024 / elapsed;
  }, 400);
};

const getDownloadUrl = () =>
  updateInfo.value?.releaseInfo?.assets?.[0]?.browser_download_url || SERVER_DOWNLOAD_URL;

/**
 * 主按钮：未下载时「立即更新」（前台下载并显示进度）；
 * 下载中变为「后台下载」，点击后转入后台（关闭卡片，下载继续）；
 * 下载就绪后变为「立即安装」，点击唤起安装器。
 */
const handlePrimaryAction = () => {
  localStorage.removeItem(REMIND_LATER_KEY);
  if (!isAndroidNative()) {
    window.open(getDownloadUrl(), '_blank');
    closeUpdateModal();
    return;
  }
  // 下载已完成：直接安装
  if (downloadState.value === 'ready') {
    localStorage.removeItem(APK_READY_KEY);
    installDownloadedApk();
    return;
  }
  // 下载中：切换为后台下载
  if (downloadState.value === 'downloading') {
    downloadMode.value = 'background';
    closeUpdateModal();
    message.success(t('comp.update.backgroundStart'));
    return;
  }
  // 首次点击：前台下载，按钮随即变为「后台下载」
  downloadMode.value = 'foreground';
  startDownload(getDownloadUrl());
};

const checkForUpdates = async () => {
  if (!shouldShowReminder()) return;
  try {
    const result = await checkUpdate(APP_VERSION);
    if (result?.hasUpdate) {
      downloadState.value = 'idle';
      downloadProgress.value = 0;
      // 后台下载已完成且版本一致：直接进入“立即安装”
      if (localStorage.getItem(APK_READY_KEY) === result.latestVersion) {
        downloadState.value = 'ready';
      }
      openUpdateModal(result);
    }
  } catch (error) {
    console.error('检查更新失败:', error);
  }
};

/** 版本变化检测：覆盖安装/刷新后首启，播放「您已更新至」欢迎卡（测试站网页刷新不弹） */
function detectVersionChange() {
  const seen = localStorage.getItem(LAST_SEEN_VERSION_KEY);
  localStorage.setItem(LAST_SEEN_VERSION_KEY, APP_VERSION);
  if (!seen || seen === APP_VERSION) return;
  if (updateModalState.value.show) return;
  // 测试版网页每次部署都换版本号，欢迎卡只在 Android（含测试 APK）或正式版展示
  if (IS_TEST_BUILD && !isAndroidNative()) return;
  welcomeActive.value = true;
}

onMounted(() => {
  detectVersionChange();
  setTimeout(() => {
    checkForUpdates();
  }, 2000);
});

onUnmounted(() => {
  clearDownloadTimer();
  window.clearTimeout(stageTimer);
});
</script>

<style scoped>
.update-backdrop {
  position: fixed;
  inset: 0;
  z-index: 999999;
  display: grid;
  place-items: center;
  padding: max(16px, var(--safe-area-inset-top, 0px)) max(16px, var(--safe-area-inset-right, 0px))
    max(16px, var(--safe-area-inset-bottom, 0px)) max(16px, var(--safe-area-inset-left, 0px));
  background: rgb(0 0 0 / 55%);
}

/* 居中圆角卡片：Mesh drift 同源背景 */
.update-card {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(100%, 380px);
  height: min(86vh, 620px);
  overflow: hidden;
  color: #f4f3f7;
  background: #101018;
  border-radius: 26px;
  box-shadow: 0 24px 64px rgb(0 0 0 / 45%);
  isolation: isolate;
}

.card-shader {
  z-index: 0;
}

.card-shade {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: linear-gradient(180deg, rgb(10 10 16 / 10%) 0%, rgb(10 10 16 / 42%) 100%);
  pointer-events: none;
}

.card-brand {
  position: absolute;
  top: 18px;
  left: 20px;
  z-index: 2;
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: rgb(255 255 255 / 88%);
}

/* 自上而下依次出现 */
.stag {
  animation: update-card-stag 0.55s cubic-bezier(0.22, 1, 0.36, 1) both;
  animation-delay: var(--stag-delay, 0ms);
}

@keyframes update-card-stag {
  0% {
    opacity: 0;
    transform: translateY(14px);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
  }
}

.card-splash {
  position: relative;
  z-index: 2;
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px;
  text-align: center;
}

.splash-kicker {
  font-size: 17px;
  font-weight: 650;
  color: rgb(255 255 255 / 92%);
}

.splash-version {
  font-size: 44px;
  font-weight: 800;
  line-height: 1.05;
  letter-spacing: 0.01em;
}

.card-body {
  position: relative;
  z-index: 2;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding: 52px 22px 20px;
}

.body-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.head-kicker {
  font-size: 13px;
  font-weight: 650;
  color: rgb(255 255 255 / 78%);
}

.head-version {
  font-size: 34px;
  font-weight: 800;
  line-height: 1.08;
}

.card-divider {
  height: 1px;
  margin: 14px 0;
  background: rgb(255 255 255 / 22%);
}

.footer-divider {
  margin-top: auto;
}

.card-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}

.changelog-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.item-icon {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 38px;
  height: 38px;
  font-size: 17px;
  color: #17171e;
  background: #fff;
  border-radius: 50%;
}

.item-copy {
  min-width: 0;
  padding-top: 2px;
}

.item-title {
  font-size: 14px;
  font-weight: 700;
}

.item-desc {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.45;
  color: rgb(255 255 255 / 62%);
}

.changelog-empty {
  padding: 18px 0;
  font-size: 13px;
  color: rgb(255 255 255 / 55%);
  text-align: center;
}

.changelog-fallback {
  overflow-y: auto;
  max-height: 100%;
  padding: 14px;
  font-size: 12.5px;
  line-height: 1.6;
  color: rgb(255 255 255 / 86%);
  background: rgb(255 255 255 / 8%);
  border-radius: 14px;
}

.changelog-fallback :deep(a) {
  color: #fff;
}

.testers-link {
  align-self: flex-start;
  padding: 0;
  font-size: 12px;
  color: rgb(255 255 255 / 60%);
  background: none;
  border: none;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.testers-view {
  overflow: auto;
}

.testers-back {
  align-self: flex-start;
  margin-top: 10px;
  font-size: 12px;
  color: rgb(255 255 255 / 60%);
  background: none;
  border: none;
  cursor: pointer;
}

.card-footer {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 14px;
}

.download-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.download-meta {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: rgb(255 255 255 / 70%);
}

.download-track {
  height: 6px;
  overflow: hidden;
  background: rgb(255 255 255 / 16%);
  border-radius: 999px;
}

.download-fill {
  height: 100%;
  background: #fff;
  border-radius: 999px;
  transition: width 0.2s ease;
}

.download-speed {
  font-size: 11px;
  color: rgb(255 255 255 / 55%);
}

.download-error {
  font-size: 11.5px;
  color: #ffb3b3;
}

.footer-buttons {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 14px;
}

.btn-ghost {
  padding: 8px 4px;
  font-size: 13px;
  color: rgb(255 255 255 / 62%);
  background: none;
  border: none;
  cursor: pointer;
}

.btn-ghost:disabled {
  opacity: 0.4;
  cursor: default;
}

.btn-pill {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  justify-content: center;
  padding: 10px 22px;
  font-size: 14px;
  font-weight: 700;
  color: #17171e;
  background: #fff;
  border: none;
  border-radius: 999px;
  cursor: pointer;
  transition: transform 140ms cubic-bezier(0.34, 1.56, 0.64, 1);
}

.btn-pill:active {
  transform: scale(0.96);
}

@media (prefers-reduced-motion: reduce) {
  .stag {
    animation: none;
  }

  .btn-pill {
    transition: none;
  }
}

.update-modal-enter-active,
.update-modal-leave-active {
  transition: opacity 0.3s ease;
}

.update-modal-enter-active .update-card,
.update-modal-leave-active .update-card {
  transition:
    transform 0.3s cubic-bezier(0.22, 1, 0.36, 1),
    opacity 0.3s ease;
}

.update-modal-enter-from,
.update-modal-leave-to {
  opacity: 0;
}

.update-modal-enter-from .update-card {
  transform: translateY(18px) scale(0.97);
}

.update-modal-leave-to .update-card {
  transform: scale(0.97);
}
</style>
