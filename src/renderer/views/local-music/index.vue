<template>
  <div
    class="local-music-page"
    :class="{ 'is-embedded': embedded, 'drop-target': dropActive }"
    @dragover.prevent="onDragOver"
    @dragleave.self="dropActive = false"
    @drop.prevent="onDrop"
  >
    <!-- ==================== 移动端（Capacitor） ==================== -->
    <div
      v-if="isMobileNative"
      ref="scrollRef"
      class="lm-scroll"
      :class="{ 'is-embedded': embedded }"
    >
      <glow-tabs
        v-if="localMusicStore.musicList.length > 0"
        v-model="activeTab"
        :tabs="tabs.map((tab) => ({ key: tab.key, label: tab.label }))"
        :page-path="embedded ? '/list' : '/local-music'"
        full-width
        class="tab-bar-glow"
      />

      <!-- 网页版:本地文件导入(免扫描) -->
      <div v-if="isWebBrowser" class="web-import-bar">
        <button class="web-import-btn" @click="audioFileInput?.click()">
          <i class="ri-upload-2-line" />
          导入音乐文件
        </button>
        <button
          v-if="webFileIds.length > 0"
          class="web-import-btn web-import-btn--ghost"
          :disabled="reparseBusy"
          @click="reparseWebFiles"
        >
          <i :class="reparseBusy ? 'ri-loader-4-line animate-spin' : 'ri-refresh-line'" />
          {{
            reparseBusy ? `重新解析中 ${reparseProgress}/${webFileIds.length}` : '重新解析元数据'
          }}
        </button>
        <input
          ref="audioFileInput"
          type="file"
          accept="audio/*"
          multiple
          hidden
          @change="onAudioFilePick"
        />
      </div>

      <!-- Scanning progress -->
      <div v-if="localMusicStore.scanning" class="scan-progress">
        <n-spin size="small" />
        <span>{{ t('localMusic.scanning') }} ({{ localMusicStore.scanProgress }})</span>
      </div>

      <!-- Empty state -->
      <div
        v-if="!localMusicStore.scanning && localMusicStore.musicList.length === 0"
        class="empty-state"
      >
        <i class="ri-folder-music-fill empty-icon" />
        <p class="empty-text">{{ t('localMusic.emptyState') }}</p>
        <button
          class="empty-action"
          @click="isWebBrowser ? audioFileInput?.click() : handleAddFolder()"
        >
          <i :class="isWebBrowser ? 'ri-upload-2-line' : 'ri-folder-add-line'" />
          {{ isWebBrowser ? '导入音乐文件' : t('localMusic.scanFolder') }}
        </button>
      </div>

      <!-- Content -->
      <div v-else-if="localMusicStore.musicList.length" class="content-area">
        <!-- Songs tab -->
        <template v-if="activeTab === 'songs'">
          <div v-if="displayedSongResults.length === 0" class="no-results">
            <i class="ri-search-line" />
            <p>{{ t('localMusic.search') }}</p>
          </div>
          <div v-else ref="songListEl" class="song-list">
            <div class="window-spacer" :style="{ height: `${listWindow.padTop}px` }" />
            <song-item
              v-for="(item, index) in visibleSongResults"
              :key="item.id"
              :item="item"
              :index="listWindow.start + index"
              :data-local-row="item.id"
              @play="handlePlaySong"
            />
            <div class="window-spacer" :style="{ height: `${listWindow.padBottom}px` }" />
            <div class="bottom-spacer" />
          </div>
        </template>

        <!-- Artists tab -->
        <template v-else-if="activeTab === 'artists'">
          <div class="artist-grid">
            <button
              v-for="artist in artistList"
              :key="artist.name"
              class="artist-card"
              @click="enterDetailView('artist', artist.name)"
            >
              <div class="artist-avatar">{{ artist.name.charAt(0).toUpperCase() }}</div>
              <p class="artist-name">{{ artist.name }}</p>
              <p class="artist-count">{{ artist.count }} {{ t('localMusic.tabSongs') }}</p>
            </button>
          </div>
          <div class="bottom-spacer" />
        </template>

        <!-- Albums tab -->
        <template v-else-if="activeTab === 'albums'">
          <div class="album-grid">
            <button
              v-for="album in albumList"
              :key="album.name"
              class="album-card"
              @click="enterDetailView('album', album.name)"
            >
              <div class="album-cover">
                <img
                  v-if="album.cover"
                  :src="album.cover"
                  :alt="album.name"
                  loading="lazy"
                  decoding="async"
                />
                <i v-else class="ri-disc-line" />
              </div>
              <p class="album-name">{{ album.name }}</p>
              <p class="album-artist">{{ album.artist }}</p>
            </button>
          </div>
          <div class="bottom-spacer" />
        </template>
      </div>
    </div>

    <div v-else class="flex h-full flex-col items-center justify-center px-8 text-center">
      <div
        class="mb-6 flex h-24 w-24 items-center justify-center rounded-3xl bg-[var(--accent-color)]/10"
      >
        <i class="ri-folder-music-fill text-5xl text-[var(--accent-color)] opacity-60" />
      </div>
      <p class="max-w-xs text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
        {{ t('localMusic.desktopOnly') }}
      </p>
    </div>

    <!-- Folder manager（底部玻璃 sheet） -->
    <Teleport to="body">
      <Transition name="folder-sheet">
        <div
          v-if="showFolderManager"
          class="folder-sheet-overlay"
          @click.self="showFolderManager = false"
        >
          <div class="folder-sheet">
            <div class="folder-sheet-grabber"></div>
            <header class="folder-sheet-header">
              <h3>{{ t('localMusic.removeFolder') }}</h3>
              <button class="folder-sheet-close" @click="showFolderManager = false">
                <i class="ri-close-line" />
              </button>
            </header>
            <div class="folder-sheet-body">
              <div class="space-y-3 py-2">
                <div
                  v-for="folder in localMusicStore.folderPaths"
                  :key="folder"
                  class="folder-item"
                >
                  <div class="flex items-center gap-3 min-w-0 flex-1">
                    <i class="ri-folder-line text-lg text-[var(--accent-color)] flex-shrink-0" />
                    <span class="text-sm text-white/80 truncate">{{ folder }}</span>
                  </div>
                  <button
                    class="w-9 h-9 rounded-full flex items-center justify-center text-white/45 active:text-red-500 active:bg-red-500/10 transition-all flex-shrink-0 ml-2"
                    @click="handleRemoveFolder(folder)"
                  >
                    <i class="ri-delete-bin-line" />
                  </button>
                </div>

                <div v-if="localMusicStore.folderPaths.length === 0" class="text-center py-8">
                  <i class="ri-folder-line text-4xl text-white/15" />
                  <p class="text-sm text-white/40 mt-2">{{ t('localMusic.emptyState') }}</p>
                </div>
              </div>
            </div>
            <div class="folder-sheet-footer">
              <button class="folder-sheet-add" @click="handleAddFolder">
                <i class="ri-folder-add-line" />
                {{ t('localMusic.scanFolder') }}
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { useWindowSize } from '@vueuse/core';
import { createDiscreteApi } from 'naive-ui';
import {
  computed,
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch
} from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import GlowTabs from '@/components/common/GlowTabs.vue';
import SongItem from '@/components/common/SongItem.vue';
import {
  registerMobileTopbarAction,
  registerMobileTopbarPresentation,
  unregisterMobileTopbarAction,
  unregisterMobileTopbarPresentation
} from '@/composables/useMobileTopbarMenu';
import { pickLocalAudioFolder } from '@/services/localMusicNative';
import { useLocalMusicStore } from '@/store/modules/localMusic';
import { usePlayerStore } from '@/store/modules/player';
import type { LocalMusicEntry } from '@/types/localMusic';
import type { SongResult } from '@/types/music';
import { computeListWindow } from '@/utils/listWindow';
import type { SortKey } from '@/utils/localMusicUtils';
import { filterByKeyword, sortMusicList, toSongResult } from '@/utils/localMusicUtils';

const route = useRoute();
const router = useRouter();

// ==================== Stores ====================
const { t } = useI18n();
const { message } = createDiscreteApi(['message']);
const localMusicStore = useLocalMusicStore();
const playerStore = usePlayerStore();

// ==================== Platform detection ====================
const isMobileNative = true;
// ==================== 网页版:本地音频文件导入 + 拖拽 ====================
const isWebBrowser = typeof window !== 'undefined' && !(window as any).AndroidNative;
const dropActive = ref(false);
const audioFileInput = ref<HTMLInputElement | null>(null);
const webFileIds = computed(() =>
  localMusicStore.musicList.filter((entry) => entry.fileUrl).map((entry) => entry.id)
);
const AUDIO_EXT_RE = /\.(mp3|flac|wav|ogg|m4a|aac|opus|wma|ape)$/i;
const reparseBusy = ref(false);
const reparseProgress = ref(0);
async function reparseWebFiles() {
  if (reparseBusy.value) return;
  const ids = [...webFileIds.value];
  reparseBusy.value = true;
  reparseProgress.value = 0;
  try {
    for (const id of ids) {
      await localMusicStore.reparseWebFile(id);
      reparseProgress.value++;
    }
    message.success(`已重新解析 ${ids.length} 个文件`);
  } catch (error) {
    console.error('重新解析元数据失败', error);
    message.error('重新解析中断，已导入的歌曲仍保留');
  } finally {
    reparseBusy.value = false;
  }
}

const onDragOver = (e: DragEvent) => {
  if (!isWebBrowser) return;
  dropActive.value = true;
  e.dataTransfer && (e.dataTransfer.dropEffect = 'copy');
};

const onDrop = async (e: DragEvent) => {
  dropActive.value = false;
  if (!isWebBrowser) return;
  await importFiles([...(e.dataTransfer?.files || [])]);
};

const onAudioFilePick = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files || [])];
  input.value = '';
  await importFiles(files);
};

async function importFiles(files: File[]) {
  const imported: SongResult[] = [];
  const failed: string[] = [];
  for (const file of files.filter((file) => AUDIO_EXT_RE.test(file.name))) {
    try {
      imported.push(toSongResult(await localMusicStore.saveWebFile(file)));
    } catch (error) {
      console.error('保存本地音频失败', file.name, error);
      failed.push(file.name);
    }
  }
  if (failed.length)
    message.error(`${failed.length} 个文件未能保存（${failed[0]}），请检查浏览器可用空间后重试`);
  if (imported.length) {
    message.success(`已导入 ${imported.length} 个音频文件`);
    playerStore.setPlayList(imported);
    void playerStore.setPlay(imported[0]);
  }
}
const { embedded } = withDefaults(defineProps<{ embedded?: boolean }>(), {
  embedded: false
});

// ==================== State ====================
const searchKeyword = ref('');
const showFolderManager = ref(false);
const activeTab = ref<'songs' | 'artists' | 'albums'>('songs');
const sortKey = ref<SortKey>('default');
const detailView = ref(false);
const detailType = ref<'artist' | 'album' | null>(null);
const detailName = ref('');

// Mobile scroll compact state
const scrollRef = ref<HTMLElement | null>(null);
const isCompact = ref(false);

// ==================== Computed ====================
type TabKey = 'songs' | 'artists' | 'albums';

const tabs = computed<{ key: TabKey; label: string }[]>(() => [
  { key: 'songs', label: t('localMusic.tabSongs') },
  { key: 'artists', label: t('localMusic.tabArtists') },
  { key: 'albums', label: t('localMusic.tabAlbums') }
]);

watch(
  () => route.query.localTab,
  (tab) => {
    if (tab === 'songs' || tab === 'artists' || tab === 'albums') activeTab.value = tab;
  },
  { immediate: true }
);

watch(activeTab, (tab) => {
  if (route.path !== '/list' || route.query.localTab === tab) return;
  void router.replace({ query: { ...route.query, source: 'local', localTab: tab } });
});

const topbarActionPrefix = `local-music-${getCurrentInstance()?.uid ?? 'view'}`;
const syncTopbarActions = () => {
  if (!isMobileNative) return;
  registerMobileTopbarPresentation({
    routePath: '/local-music/*',
    title: t('localMusic.title') || '本地音乐',
    subtitle: `${localMusicStore.musicList.length} 首`
  });
  if (isWebBrowser) {
    // 网页版:扫描/文件夹管理不可用,顶栏只保留导入入口
    registerMobileTopbarAction({
      id: `${topbarActionPrefix}-import`,
      routePath: route.path,
      label: '导入音乐文件',
      icon: 'ri-upload-2-line',
      run: () => audioFileInput.value?.click()
    });
    return;
  }
  registerMobileTopbarAction({
    id: `${topbarActionPrefix}-scan`,
    routePath: route.path,
    label: t('localMusic.scanFolder'),
    icon: 'ri-folder-add-line',
    run: () => void handleAddFolder()
  });
  registerMobileTopbarAction({
    id: `${topbarActionPrefix}-folders`,
    routePath: route.path,
    label: '管理文件夹',
    icon: 'ri-folder-settings-line',
    run: () => {
      showFolderManager.value = true;
    }
  });
  registerMobileTopbarAction({
    id: `${topbarActionPrefix}-refresh`,
    routePath: route.path,
    label: t('localMusic.rescan'),
    icon: 'ri-refresh-line',
    run: () => void handleScan()
  });
};

const filteredList = computed<LocalMusicEntry[]>(() => {
  let list = localMusicStore.musicList;
  if (detailView.value && detailType.value) {
    if (detailType.value === 'artist') {
      list = list.filter((e) => e.artist === detailName.value);
    } else if (detailType.value === 'album') {
      list = list.filter((e) => e.album === detailName.value);
    }
  }
  list = filterByKeyword(list, searchKeyword.value);
  list = sortMusicList(list, sortKey.value);
  return list;
});

const displayedList = computed<LocalMusicEntry[]>(() => filteredList.value);

const displayedSongResults = computed(() => displayedList.value.map(toSongResult));

// ==================== 窗口化渲染 ====================
// 千首级曲库整表渲染会拖慢扫描期间的 250ms 节流刷新与首开，只渲染视口附近行。
// 行高按真实渲染量测（有无专辑名行不同），未量测行用估算值兜底。
const songListEl = ref<HTMLElement | null>(null);
const listScrollTop = ref(0);
// 窗口化的视口高度取实际滚动容器（嵌入模式下是外层 /list 的 pager，而非本页 .lm-scroll）
const listViewportHeight = ref(0);
const viewport = useWindowSize();
const rowHeights = reactive(new Map<string, number>());

const listWindow = computed(() =>
  computeListWindow(
    displayedList.value.map((entry) => rowHeights.get(entry.id)),
    listScrollTop.value,
    listViewportHeight.value || viewport.height.value,
    6
  )
);

const visibleSongResults = computed(() =>
  displayedSongResults.value.slice(listWindow.value.start, listWindow.value.end)
);

let rowObserver: ResizeObserver | null = null;
const observedRows = new Set<Element>();

function measureRow(entry: ResizeObserverEntry) {
  const id = (entry.target as HTMLElement).dataset.localRow;
  if (!id) return;
  const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.target.getBoundingClientRect().height;
  if (height > 0) rowHeights.set(id, height);
}

function syncRowObservation() {
  if (!rowObserver || !songListEl.value) return;
  const seen = new Set<Element>();
  for (const child of Array.from(songListEl.value.children)) {
    if (child.classList.contains('window-spacer') || child.classList.contains('bottom-spacer')) {
      continue;
    }
    seen.add(child);
    if (!observedRows.has(child)) {
      observedRows.add(child);
      rowObserver.observe(child);
    }
  }
  for (const el of Array.from(observedRows)) {
    if (!seen.has(el)) {
      observedRows.delete(el);
      rowObserver.unobserve(el);
    }
  }
}

watch(listWindow, syncRowObservation, { flush: 'post' });

const artistList = computed<{ name: string; count: number }[]>(() => {
  const map = new Map<string, number>();
  const keyword = searchKeyword.value.trim().toLowerCase();
  for (const entry of localMusicStore.musicList) {
    if (keyword && !entry.artist.toLowerCase().includes(keyword)) continue;
    const name = entry.artist || t('localMusic.unknownArtist');
    map.set(name, (map.get(name) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
});

const albumList = computed<{ name: string; artist: string; cover: string | null; count: number }[]>(
  () => {
    const map = new Map<string, { artist: string; cover: string | null; count: number }>();
    const keyword = searchKeyword.value.trim().toLowerCase();
    for (const entry of localMusicStore.musicList) {
      if (
        keyword &&
        !entry.album.toLowerCase().includes(keyword) &&
        !entry.artist.toLowerCase().includes(keyword)
      )
        continue;
      const name = entry.album || t('localMusic.unknownAlbum');
      const existing = map.get(name);
      if (existing) {
        existing.count++;
        if (!existing.cover && entry.cover) existing.cover = entry.cover;
      } else {
        map.set(name, { artist: entry.artist, cover: entry.cover, count: 1 });
      }
    }
    return Array.from(map.entries())
      .map(([name, info]) => ({ name, ...info }))
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }
);

// ==================== Mobile scroll handler ====================
// 嵌入（/list）模式下 .lm-scroll 不滚动，真正滚动的是外层 pager：
// 自动探测最近的可滚动祖先并绑定监听，独立路由时探测到的就是 .lm-scroll 自身
const listScrollEl = ref<HTMLElement | null>(null);

function findScrollSource(): HTMLElement | null {
  let el: HTMLElement | null = scrollRef.value;
  while (el) {
    const overflowY = getComputedStyle(el).overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll') &&
      el.scrollHeight > el.clientHeight + 10
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return scrollRef.value;
}

function onListScroll() {
  const el = listScrollEl.value;
  if (!el) return;
  listScrollTop.value = el.scrollTop;
  isCompact.value = listScrollTop.value > 10;
}

function bindScrollSource() {
  const next = findScrollSource();
  if (next !== listScrollEl.value) {
    if (listScrollEl.value) listScrollEl.value.removeEventListener('scroll', onListScroll);
    listScrollEl.value = next;
    next?.addEventListener('scroll', onListScroll, { passive: true });
  }
  if (next) {
    listViewportHeight.value = next.clientHeight;
    listScrollTop.value = next.scrollTop;
    isCompact.value = listScrollTop.value > 10;
  }
}

watch(
  [() => localMusicStore.musicList.length, viewport.width, activeTab],
  () => void nextTick(bindScrollSource),
  { flush: 'post' }
);

// ==================== Watchers ====================
watch(activeTab, () => {
  detailView.value = false;
  detailType.value = null;
  detailName.value = '';
});

// ==================== Methods ====================
function enterDetailView(type: 'artist' | 'album', name: string): void {
  detailType.value = type;
  detailName.value = name;
  detailView.value = true;
  sortKey.value = type === 'album' ? 'album' : 'default';
}

// ==================== Folder picker ====================
async function handleAddFolder(): Promise<void> {
  if (localMusicStore.scanning || isWebBrowser) return;
  try {
    const treeUri = await pickLocalAudioFolder();
    if (!treeUri) return;
    localMusicStore.addFolder(treeUri);
    if (await localMusicStore.scanFolders([treeUri])) message.success(t('localMusic.scanComplete'));
  } catch (error) {
    console.error('选择本地音乐文件夹失败:', error);
    message.error('无法打开文件夹选择器');
  }
}

async function handleRemoveFolder(folder: string): Promise<void> {
  try {
    await localMusicStore.removeFolder(folder);
  } catch (error) {
    console.error('移除本地音乐文件夹失败:', error);
    message.error('移除文件夹失败，请重试');
  }
}

async function handleScan(): Promise<void> {
  if (localMusicStore.folderPaths.length === 0) {
    await handleAddFolder();
    return;
  }
  if (await localMusicStore.scanFolders()) {
    message.success(t('localMusic.scanComplete'));
  }
}

async function handlePlaySong(song: SongResult): Promise<void> {
  playerStore.setPlayList(displayedSongResults.value);
  await playerStore.setPlay(song);
}

// ==================== Lifecycle ====================
onMounted(async () => {
  if (!isMobileNative) return;
  syncTopbarActions();
  // 行高量测：观察当前渲染的行，配合 watch(listWindow) 随窗口换行重挂
  rowObserver = new ResizeObserver((entries) => {
    for (const entry of entries) measureRow(entry);
  });
  syncRowObservation();
  // 布局稳定后再绑定滚动容器（嵌入模式的 pager 需要内容撑开才可探测）
  void nextTick(bindScrollSource);
  setTimeout(bindScrollSource, 600);
  try {
    await localMusicStore.restoreLibrary();
    syncTopbarActions();
  } catch (error) {
    console.error('加载本地曲库失败:', error);
    message.error('无法加载本地曲库，请重试');
  }
});

onBeforeUnmount(() => {
  rowObserver?.disconnect();
  rowObserver = null;
  observedRows.clear();
  if (listScrollEl.value) listScrollEl.value.removeEventListener('scroll', onListScroll);
  listScrollEl.value = null;
  unregisterMobileTopbarAction(`${topbarActionPrefix}-scan`);
  unregisterMobileTopbarAction(`${topbarActionPrefix}-folders`);
  unregisterMobileTopbarAction(`${topbarActionPrefix}-refresh`);
  unregisterMobileTopbarPresentation('/local-music/*');
});
</script>

<style lang="scss" scoped>
$spring: cubic-bezier(0.34, 1.56, 0.64, 1);
$smooth: cubic-bezier(0.32, 0.72, 0, 1);

.local-music-page {
  height: 100%;
  width: 100%;

  &.is-embedded {
    height: auto;
    min-height: calc(100dvh - var(--safe-area-inset-top, 0px) - 116px);
  }
}

/* ==================== 移动端样式 ==================== */
.lm-scroll {
  height: 100%;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
  &::-webkit-scrollbar {
    display: none;
  }

  &.is-embedded {
    height: auto;
    min-height: inherit;
    overflow: visible;
    -webkit-overflow-scrolling: auto;
  }
}

/* Hero Card — sticky morphing floating card */
.hero-card {
  position: fixed;
  top: calc(var(--safe-area-inset-top, 0px) + 52px);
  left: 16px;
  right: 16px;
  z-index: 50;
  border-radius: 22px;
  overflow: hidden;
  transition:
    border-radius 0.4s $spring,
    box-shadow 0.4s $spring,
    top 0.4s $spring;

  &.compact {
    border-radius: 18px;
    box-shadow: 0 2px 20px rgba(0, 0, 0, 0.08);
    top: var(--mobile-topbar-inset);
  }
}

.hero-bg {
  position: absolute;
  inset: 0;
  background: var(--cover-surface, var(--m-surface, var(--d-surface, #fff)));
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  opacity: 1;
  transition: opacity 0.4s $spring;
}

.hero-top {
  position: relative;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 20px 20px 12px;
  transition:
    padding 0.4s $spring,
    gap 0.4s $spring;

  .hero-card.compact & {
    padding: 10px 16px 8px;
    gap: 10px;
  }
}

.cover-wrap {
  flex-shrink: 0;
  display: flex;
  justify-content: center;

  .hero-card.compact & {
    justify-content: flex-start;
  }
}

.cover-icon {
  font-size: 48px;
  color: var(--accent-color, #888);
  opacity: 0.8;
  transition: font-size 0.4s $spring;

  .hero-card.compact & {
    font-size: 28px;
  }
}

.hero-info {
  flex: 1;
  min-width: 0;
}

.hero-title {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--cover-text-primary, var(--m-text-primary, var(--text-color, #000)));
  margin: 0;
  transition: font-size 0.4s $spring;

  .hero-card.compact & {
    font-size: 17px;
    font-weight: 600;
  }
}

.hero-meta {
  font-size: 13px;
  color: var(--cover-text-muted, var(--m-text-muted, #9a9590));
  margin-top: 2px;
  transition: opacity 0.3s ease;

  .hero-card.compact & {
    font-size: 11px;
  }
}

.hero-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.action-btn {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: var(--cover-surface-alt, rgba(128, 128, 128, 0.08));
  color: var(--cover-text-secondary, var(--m-text-secondary, #6b6560));
  font-size: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition:
    background 0.2s ease,
    transform 0.2s $spring;

  &:active {
    transform: scale(0.88);
  }

  &:disabled {
    opacity: 0.4;
  }
}

/* Tab bar — glow tabs */
.tab-bar-glow {
  margin: 4px 4px 8px;
  transition: margin 0.4s $spring;

  .hero-card.compact & {
    margin: 0 16px 6px;
  }
}

/* Scan progress */
.scan-progress {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 16px;
  padding: 16px;
  border-radius: 16px;
  background: rgba(var(--accent-color-rgb, 136, 136, 136), 0.08);
  border: 1px solid rgba(var(--accent-color-rgb, 136, 136, 136), 0.15);
  font-size: 14px;
  color: var(--cover-text-primary, var(--m-text-primary, #000));
}

/* Empty state */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: calc(100dvh - var(--safe-area-inset-top, 0px) - 220px);
  padding: 48px 20px 120px;
  gap: 16px;
}

.empty-icon {
  font-size: 56px;
  color: var(--cover-text-muted, var(--m-text-muted, #9a9590));
  opacity: 0.3;
}

.empty-text {
  font-size: 14px;
  color: var(--cover-text-muted, var(--m-text-muted, #9a9590));
  text-align: center;
}

.empty-action {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 24px;
  border-radius: 9999px;
  border: none;
  background: var(--accent-color, #888);
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: transform 0.2s $spring;

  &:active {
    transform: scale(0.95);
  }
}

/* Content area */
.content-area {
  padding: 0 16px;
  margin-top: 0;
}

.no-results {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80px 20px;
  gap: 12px;
  color: var(--cover-text-muted, var(--m-text-muted, #9a9590));

  i {
    font-size: 40px;
    opacity: 0.3;
  }
  p {
    font-size: 14px;
  }
}

/* Song list */
.song-list {
  display: flex;
  flex-direction: column;
}

/* 窗口化渲染的上下占位块（高度由脚本按未渲染行的累计高度写入） */
.window-spacer {
  flex: 0 0 auto;
}

/* Artist grid */
.artist-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.artist-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 20px 12px;
  border: none;
  border-radius: 16px;
  background: transparent;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.2s ease;

  &:active {
    background: var(--cover-surface-alt, rgba(128, 128, 128, 0.06));
  }
}

.artist-avatar {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  font-weight: 700;
  color: var(--accent-color, #888);
  background: linear-gradient(
    135deg,
    rgba(var(--accent-color-rgb, 136, 136, 136), 0.2),
    rgba(var(--accent-color-rgb, 136, 136, 136), 0.05)
  );
}

.artist-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--cover-text-primary, var(--m-text-primary, #000));
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  width: 100%;
}

.artist-count {
  font-size: 11px;
  color: var(--cover-text-muted, var(--m-text-muted, #9a9590));
}

/* Album grid */
.album-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.album-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: none;
  border-radius: 16px;
  background: transparent;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.2s ease;

  &:active {
    background: var(--cover-surface-alt, rgba(128, 128, 128, 0.06));
  }
}

.album-cover {
  position: relative;
  aspect-ratio: 1;
  border-radius: 12px;
  overflow: hidden;
  background: var(--cover-surface-alt, rgba(128, 128, 128, 0.08));

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  i {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    font-size: 28px;
    color: var(--accent-color, #888);
    opacity: 0.4;
  }
}

.album-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--cover-text-primary, var(--m-text-primary, #000));
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.album-artist {
  font-size: 11px;
  color: var(--cover-text-muted, var(--m-text-muted, #9a9590));
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Bottom spacer for safe area + nav bar */
.bottom-spacer {
  height: calc(var(--mobile-dock-content-inset, 144px) + var(--safe-area-inset-bottom, 0px) + 12px);
}

.local-music-page.is-embedded .bottom-spacer {
  height: 0;
}

/* ==================== Desktop styles (shared) ==================== */
.song-virtual-list {
  @apply w-full;
}

.song-virtual-list :deep(.n-virtual-list__scroll) {
  scrollbar-width: thin;
}

.song-virtual-list :deep(.n-virtual-list__scroll)::-webkit-scrollbar {
  width: 6px;
}

.song-virtual-list :deep(.n-virtual-list__scroll)::-webkit-scrollbar-thumb {
  @apply bg-neutral-300 dark:bg-neutral-700 rounded-full;
}

.song-virtual-list :deep(.n-virtual-list__scroll)::-webkit-scrollbar-track {
  @apply bg-transparent;
}

/* Animation */
.animate-spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .hero-card,
  .hero-top,
  .cover-icon,
  .hero-title,
  .hero-meta,
  .tab-bar-glow {
    transition: none;
  }
}

/* ===== 文件夹管理：底部实色 sheet（毛玻璃已下线） ===== */
.folder-sheet-overlay {
  position: fixed;
  inset: 0;
  z-index: 100100;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.folder-sheet {
  width: 100%;
  max-width: 520px;
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  padding: 10px 20px calc(16px + var(--safe-area-inset-bottom, 0px));
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-bottom: none;
  border-radius: 24px 24px 0 0;
  background: #1c1c20;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow:
    0 -16px 48px rgba(0, 0, 0, 0.5),
    inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.folder-sheet-grabber {
  width: 40px;
  height: 4px;
  margin: 0 auto 12px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.22);
}

.folder-sheet-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;

  h3 {
    margin: 0;
    color: #f5f5f7;
    font-size: 17px;
    font-weight: 700;
  }
}

.folder-sheet-close {
  display: grid;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.6);
  font-size: 18px;
  place-items: center;
}

.folder-sheet-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}

.folder-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.05);
}

.folder-sheet-footer {
  padding-top: 14px;
}

.folder-sheet-add {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 14px 0;
  border: none;
  border-radius: 999px;
  color: #1a1a1c;
  background: var(--accent-color, #d4a056);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: transform 0.15s ease;

  &:active {
    transform: scale(0.98);
  }
}

.folder-sheet-enter-active,
.folder-sheet-leave-active {
  transition: opacity 0.3s ease;

  .folder-sheet {
    transition: transform 0.38s cubic-bezier(0.22, 1, 0.36, 1);
  }
}

.folder-sheet-enter-from,
.folder-sheet-leave-to {
  opacity: 0;

  .folder-sheet {
    transform: translateY(100%);
  }
}

.local-music-page.drop-target::after {
  content: '';
  position: fixed;
  inset: 0;
  z-index: 999;
  border: 3px dashed var(--accent-color, #888);
  border-radius: 18px;
  background: color-mix(in srgb, var(--accent-color, #888) 8%, transparent);
  pointer-events: none;
}

/* ── 网页版导入入口 ── */
.web-import-bar {
  display: flex;
  padding: 0 16px 12px;
}

.web-import-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 18px;
  border: 1px solid rgba(var(--accent-color-rgb, 136, 136, 136), 0.35);
  border-radius: 9999px;
  background: rgba(var(--accent-color-rgb, 136, 136, 136), 0.1);
  color: var(--m-text-primary, #2c2c2c);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition:
    transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1),
    background 0.2s ease;
}

.web-import-btn--ghost {
  background: transparent;
}

.web-import-btn--ghost:disabled {
  opacity: 0.6;
  cursor: default;
}

.web-import-btn:active {
  transform: scale(0.96);
}

.web-import-btn i {
  color: var(--accent-color, #888);
}
</style>
