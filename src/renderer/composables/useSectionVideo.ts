import { computed, ref, watch } from 'vue';

import { getMusicDetail } from '@/api/music';
import { getMvUrl } from '@/api/mv';
import {
  allTime,
  correctionTime,
  hoverTimeline,
  nowTime,
  projectedLyricSongKey
} from '@/hooks/MusicHook';
import { isLocalSong } from '@/hooks/useLocalMusic';
import { lyricSongKey } from '@/services/lyricMergePolicy';
import { readSectionVideoRule, writeSectionVideoRule } from '@/services/sectionVideoStorage';
import { useCommunityDataStore } from '@/store/modules/communityData';
import { usePlayerStore } from '@/store/modules/player';
import type { SongResult } from '@/types/music';
import {
  buildVideoSections,
  effectiveSectionVideoRule,
  type SectionVideoRule
} from '@/utils/sectionVideo';

export function sectionVideoPlatform(song?: SongResult) {
  if (!song?.id) return '';
  return isLocalSong(song) ? 'local' : song.platform || song.source || 'netease';
}

function readMvId(value: unknown) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value)))
    return undefined;
  const id = Number(value);
  return Number.isSafeInteger(id) && id >= 0 ? id : undefined;
}

// Share pending requests and successful results between the player and the settings panel.
const mvLookups = new Map<number, Promise<number>>();
export async function getSectionMvId(song: SongResult): Promise<number> {
  const metadata = [song.mv, song.mvid, song.song?.mv, song.song?.mvid].map(readMvId);
  const known = metadata.find((id) => id !== undefined && id > 0);
  if (known !== undefined) return known;
  if (metadata.includes(0)) return 0;

  const id = Number(song.platformId || song.id);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid NetEase song ID');
  let lookup = mvLookups.get(id);
  if (!lookup) {
    lookup = getMusicDetail([id])
      .then(({ data }) => {
        const detail = data.songs?.[0];
        const mvId = readMvId(detail?.mv) ?? readMvId(detail?.mvid);
        if (data.code !== 200 || Number(detail?.id) !== id || mvId === undefined) {
          throw new Error('Invalid song detail response');
        }
        return mvId;
      })
      .catch((error) => {
        if (mvLookups.get(id) === lookup) mvLookups.delete(id);
        throw error;
      });
    mvLookups.set(id, lookup);
    const oldest = mvLookups.keys().next().value;
    if (mvLookups.size > 128 && oldest !== undefined) mvLookups.delete(oldest);
  }
  return lookup;
}

export async function resolveSectionMv(mvId: number, resolution?: number, signal?: AbortSignal) {
  const response = await getMvUrl(mvId, resolution, signal);
  const rawUrl = response.data.data?.url;
  if (!rawUrl) return '';
  const url = new URL(rawUrl);
  if (url.protocol === 'http:') url.protocol = 'https:';
  return url.protocol === 'https:' ? url.href : '';
}

export function useSectionVideo() {
  const player = usePlayerStore();
  const community = useCommunityDataStore();
  const song = computed(() => player.currentSong);
  const platform = computed(() => sectionVideoPlatform(song.value));
  const key = computed(() =>
    platform.value ? `${platform.value}:${song.value.platformId || song.value.id}` : ''
  );
  const savedRule = ref<SectionVideoRule>();
  const ready = ref(false);
  let readVersion = 0;
  async function reload() {
    const current = key.value;
    const version = ++readVersion;
    const next = current ? await readSectionVideoRule(current).catch(() => undefined) : undefined;
    if (version === readVersion) {
      savedRule.value = next;
      ready.value = true;
    }
  }
  watch(
    key,
    (_key, _old, cleanup) => {
      savedRule.value = undefined;
      ready.value = false;
      void reload();
      const onUpdate = (event: Event) => {
        const changed = (event as CustomEvent<string>).detail;
        if (!changed || changed === key.value) void reload();
      };
      window.addEventListener('section-video-settings-updated', onUpdate);
      cleanup(() => {
        readVersion++;
        window.removeEventListener('section-video-settings-updated', onUpdate);
      });
    },
    { immediate: true, flush: 'sync' }
  );
  const lyricsReady = computed(() => projectedLyricSongKey.value === lyricSongKey(song.value));
  const sections = computed(() => {
    if (!key.value) return [];
    const available = buildVideoSections(
      song.value.dt ? song.value.dt / 1000 : allTime.value,
      lyricsReady.value ? hoverTimeline.value : [],
      community.currentSongId === String(song.value.id) ? community.climaxSegments : [],
      correctionTime.value
    );
    return lyricsReady.value ? available : available.filter((section) => section.kind === 'climax');
  });
  const rule = computed(() =>
    ready.value && key.value
      ? effectiveSectionVideoRule(platform.value, sections.value, savedRule.value)
      : undefined
  );

  async function update(changes: Partial<SectionVideoRule>, asset?: File) {
    const track = key.value;
    const current = rule.value;
    if (!track || !current) return;
    const next = { ...current, ...changes };
    const selected = new Set(next.sections);
    const sectionsChanged =
      selected.size !== current.sections.length || current.sections.some((id) => !selected.has(id));
    if (
      !asset &&
      !sectionsChanged &&
      next.enabled === current.enabled &&
      next.source === current.source &&
      next.offset === current.offset &&
      next.assetId === current.assetId &&
      next.assetName === current.assetName
    )
      return;
    if (sectionsChanged) delete next.followClimax;
    if (next.followClimax) next.sections = [];
    await writeSectionVideoRule(track, next, asset);
    if (track === key.value) await reload();
  }
  return { song, key, platform, rule, ready, lyricsReady, sections, update, nowTime, player };
}
