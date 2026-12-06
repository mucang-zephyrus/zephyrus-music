import { Capacitor } from '@capacitor/core';
import { cloneDeep } from 'lodash';
import { useMessage } from 'naive-ui';
import type { Picture } from 'taglib-wasm';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { fetchLyricText, withLyricCacheTimeout } from '@/api/lyricResource';
import { getMusicLrc } from '@/api/music';
import { getServerSongMetadata } from '@/api/serverSongs';
import { getSongUrl, loadBestLyric } from '@/hooks/usePlayerHooks';
import { useLyricSourceStore } from '@/store/modules/lyricSource';
import type { ILyric, SongResult } from '@/types/music';
import { getImgUrl } from '@/utils';
import { coverSampleUrl } from '@/utils/coverSample';
import { buildDownloadLyricTags } from '@/utils/downloadLyricTags';
import { parseTtmlToILyric } from '@/utils/localMusicUtils';
import { resolveServerSongId } from '@/utils/serverSongIdentity';
import { parseTimedLyrics } from '@/utils/timedLyrics';

export const mobileDownloadProgress = ref<Record<string, number>>({});

function songArtists(song: SongResult): string[] {
  return (
    [song.ar, song.artists, song.song?.artists]
      .find((artists) => artists?.length)
      ?.map((artist: { name: string }) => artist.name) ?? []
  );
}

function songFilename(song: SongResult): string {
  const artists = songArtists(song).join(',');
  const name = artists ? `${song.name} - ${artists}` : song.name;
  return name.replace(/[<>:"/\\|?*]/g, '_').trim() || String(song.id);
}

function triggerBrowserDownload(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.target = '_blank';
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

async function fetchCover(song: SongResult): Promise<Picture | undefined> {
  const url = getImgUrl(
    song.picUrl || song.al?.picUrl || song.album?.picUrl || song.song?.album?.picUrl,
    '500y500'
  );
  if (!url || /(?:^|\/)default_cover\.png(?:[?#]|$)/.test(url)) return;
  for (const source of new Set([coverSampleUrl(url), url])) {
    if (!source) continue;
    const response = await fetch(source, { signal: AbortSignal.timeout(6000) }).catch(
      () => undefined
    );
    if (!response?.ok) continue;
    const blob = await response.blob();
    if (!/^image\/(?:jpeg|png)$/.test(blob.type) || blob.size > 8 * 1024 * 1024) continue;
    return {
      type: 'FrontCover',
      mimeType: blob.type,
      data: new Uint8Array(await blob.arrayBuffer())
    };
  }
  return undefined;
}

async function loadDownloadLyric(song: SongResult, embedded?: string): Promise<ILyric | undefined> {
  if (embedded) {
    const lyric = parseTtmlToILyric(embedded) ?? parseTimedLyrics(embedded);
    if (lyric.lrcArray.length) return lyric;
  }

  const lyricSources = useLyricSourceStore();
  const override = lyricSources.getSongOverride(song.id);
  if ((override ?? lyricSources.effectiveOrder()[0]) === 'ttml') {
    try {
      const [{ getAmllLyricForSong }, { ttmlToTimedLines }] = await Promise.all([
        import('@/api/amllLyrics'),
        import('@/services/ttmlParser')
      ]);
      const ttml = await getAmllLyricForSong(song);
      if (ttml?.lines.length) {
        const lrcArray = ttmlToTimedLines(ttml);
        if (lrcArray.length) {
          return {
            lrcArray,
            lrcTimeArray: lrcArray.map((line) => (line.startTime ?? 0) / 1000),
            hasWordByWord: lrcArray.some((line) => line.hasWordByWord),
            format: 'ttml'
          };
        }
      }
    } catch (error) {
      console.warn('Could not load TTML lyrics for download:', error);
    }
  }

  return loadBestLyric(song).catch((error) => {
    console.warn('Could not load lyrics for download:', error);
    return song.lyric;
  });
}

async function fetchAudio(url: string, onProgress?: (progress: number) => void): Promise<Blob> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const total = Number(response.headers.get('content-length') || 0);
  if (!onProgress || !total || !response.body) return response.blob();

  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as Uint8Array<ArrayBuffer>);
    loaded += value.length;
    onProgress(Math.min(99, Math.round((loaded / total) * 100)));
  }
  return new Blob(chunks, { type: response.headers.get('content-type') || '' });
}

async function saveNativeFile(blob: Blob, filename: string) {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  try {
    await Filesystem.writeFile({
      path: `Download/${filename}`,
      data,
      directory: Directory.ExternalStorage,
      recursive: true
    });
    return `Download/${filename}`;
  } catch {
    await Filesystem.writeFile({ path: filename, data, directory: Directory.Documents });
    return `Documents/${filename}`;
  }
}

export const useDownload = () => {
  const { t } = useI18n();
  const message = useMessage();
  const isDownloading = ref(false);

  const saveMusic = async (song: SongResult) => {
    let url: string | undefined;
    let type: string | undefined;
    const serverId = resolveServerSongId(song);
    const serverDetail = serverId
      ? getServerSongMetadata(serverId).catch(() => undefined)
      : undefined;
    if (serverId) {
      url = song.playMusicUrl || (await serverDetail)?.audioUrl;
    } else {
      const audio = await getSongUrl(song.id, cloneDeep(song), true);
      if (typeof audio === 'string') {
        url = audio;
      } else {
        url = audio?.url;
        type = audio?.type;
      }
    }
    if (!url) throw new Error(t('songItem.message.getUrlFailed'));

    const knownExt = /^(flac|mp3|m4a|aac|ogg|opus|wav|webm)$/i;
    const urlExt = /\.(flac|mp3|m4a|aac|ogg|opus|wav|webm)(?:[?#]|$)/i.exec(url)?.[1];
    const ext = (urlExt || (type && knownExt.test(type) ? type : 'mp3')).toLowerCase();
    const name = songFilename(song);
    const progressKey = `${name}.${ext}`;
    const native = Capacitor.isNativePlatform();
    if (native) {
      if (progressKey in mobileDownloadProgress.value) {
        throw new Error(t('songItem.message.downloading'));
      }
      mobileDownloadProgress.value[progressKey] = 0;
    }

    try {
      const [audio, detail, cover, lyric] = await Promise.all([
        fetchAudio(
          url,
          native
            ? (progress) => {
                mobileDownloadProgress.value[progressKey] = progress;
              }
            : undefined
        ),
        serverDetail,
        fetchCover(song).catch(() => undefined),
        // A slow lyric source should not prevent the audio file from being saved.
        withLyricCacheTimeout(
          Promise.resolve(serverDetail).then(async (detail) => {
            const lyricUrl = detail?.lyricsUrl || song.lyricsUrl;
            const text = lyricUrl ? await fetchLyricText(lyricUrl, 5000, false) : null;
            return loadDownloadLyric(song, text ?? undefined);
          }),
          song.lyric,
          8000
        )
      ]);
      const tags = {
        TITLE: detail?.name || song.name,
        ARTIST: (detail?.artists.length ? detail.artists : songArtists(song)).join(', '),
        ALBUM: detail?.album || song.al?.name || song.album?.name || song.song?.album?.name || '',
        ALBUMARTIST: detail?.albumArtist || '',
        COMPOSER: detail?.composer || '',
        GENRE: detail?.genre || '',
        DATE: detail?.year || '',
        TRACKNUMBER: detail?.track || '',
        ...buildDownloadLyricTags(lyric)
      };
      let file = { blob: audio, ext, tagged: false };
      try {
        const { writeDownloadAudioTags } = await import('@/services/downloadAudioTags');
        file = await writeDownloadAudioTags(audio, ext, tags, cover);
      } catch (error) {
        console.warn('Could not write download tags:', error);
      }

      const filename = `${name}.${file.ext}`;
      if (native) return { path: await saveNativeFile(file.blob, filename), tagged: file.tagged };
      const objectUrl = URL.createObjectURL(file.blob);
      triggerBrowserDownload(objectUrl, filename);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
      return { tagged: file.tagged };
    } finally {
      if (native) delete mobileDownloadProgress.value[progressKey];
    }
  };

  const downloadMusic = async (song: SongResult) => {
    if (isDownloading.value) return;
    isDownloading.value = true;
    try {
      const saved = await saveMusic(song);
      if (!saved.tagged) message.warning(t('download.audioTagsUnavailable', { count: 1 }));
      message.success(
        saved.path
          ? `${t('favorite.downloadSuccess')} · ${saved.path}`
          : t('download.browserDownloadStarted')
      );
    } catch (error) {
      console.error('Download error:', error);
      message.error(t('songItem.message.downloadFailed'));
    } finally {
      isDownloading.value = false;
    }
  };

  const batchDownloadMusic = async (songs: SongResult[]) => {
    if (isDownloading.value) return;
    if (!songs.length) {
      message.warning(t('favorite.selectSongsFirst'));
      return;
    }
    isDownloading.value = true;
    try {
      let failed = 0;
      let untagged = 0;
      for (const song of songs) {
        try {
          if (!(await saveMusic(song)).tagged) untagged++;
        } catch (error) {
          failed++;
          console.error('Download error:', song.name, error);
        }
      }
      if (untagged) message.warning(t('download.audioTagsUnavailable', { count: untagged }));
      if (failed) {
        message.error(`${t('favorite.downloadFailed')} (${failed}/${songs.length})`);
      } else {
        message.success(
          t(
            Capacitor.isNativePlatform()
              ? 'favorite.downloadSuccess'
              : 'download.browserDownloadStarted'
          )
        );
      }
    } finally {
      isDownloading.value = false;
    }
  };

  const downloadLyric = async (song: SongResult) => {
    try {
      const { data } = await getMusicLrc(song.id as number);
      const original = data?.lrc?.lyric;
      if (!original) {
        message.warning(t('songItem.message.noLyric'));
        return;
      }
      const translation = data.tlyric?.lyric;
      const text = translation ? mergeLrcWithTranslation(original, translation) : original;
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const filename = `${songFilename(song)}.lrc`;
      if (Capacitor.isNativePlatform()) {
        await saveNativeFile(blob, filename);
      } else {
        const url = URL.createObjectURL(blob);
        triggerBrowserDownload(url, filename);
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
      message.success(t('songItem.message.lyricDownloaded'));
    } catch (error) {
      console.error('Download lyric error:', error);
      message.error(t('songItem.message.lyricDownloadFailed'));
    }
  };

  return {
    isDownloading,
    downloadMusic,
    downloadLyric,
    batchDownloadMusic,
    mobileDownloadProgress
  };
};

/**
 * 将原文歌词和翻译歌词合并为一个 LRC 字符串
 */
function mergeLrcWithTranslation(originalText: string, translationText: string): string {
  const originalMap = parseLrcText(originalText);
  const translationMap = parseLrcText(translationText);

  const mergedLines: string[] = [];

  for (const [timeTag, content] of originalMap.entries()) {
    mergedLines.push(`${timeTag}${content}`);
    const translated = translationMap.get(timeTag);
    if (translated) {
      mergedLines.push(`${timeTag}${translated}`);
    }
  }

  // 按时间排序
  mergedLines.sort((a, b) => {
    const ta = a.match(/\[\d{2}:\d{2}(\.\d{1,3})?\]/)?.[0] || '';
    const tb = b.match(/\[\d{2}:\d{2}(\.\d{1,3})?\]/)?.[0] || '';
    return ta.localeCompare(tb);
  });

  return mergedLines.join('\n');
}

/**
 * 解析 LRC 文本为 Map<timeTag, content>
 */
function parseLrcText(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split('\n')) {
    const tags = line.match(/\[\d{2}:\d{2}(\.\d{1,3})?\]/g);
    if (!tags) continue;
    const content = line.replace(/\[\d{2}:\d{2}(\.\d{1,3})?\]/g, '').trim();
    if (!content) continue;
    for (const tag of tags) {
      map.set(tag, content);
    }
  }
  return map;
}
