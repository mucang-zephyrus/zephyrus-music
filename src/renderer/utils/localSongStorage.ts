// 本地歌曲落盘瘦身与回填工具
//
// 本地条目的封面是整段 base64（大封面 FLAC 常见数百 KB～1MB），解析歌词也不小。
// 播放历史 / 持久化队列 / 会话快照把这些整包写进 localStorage：听多了必然超配额，
// 之后所有播放历史静默停止保存、会话快照失效导致重启恢复错歌。
// 约定：内存中的播放对象保持完整（界面照常显示封面），仅在写盘瞬间瘦身，
// 重新读取时按需从本地曲库回填（见 useLocalMusic.hydrateLocalSong）。

import type { LocalMusicEntry } from '@/types/localMusic';
import type { ILyric, SongResult } from '@/types/music';
import { parseLrcToILyric, parseTtmlToILyric } from '@/utils/localMusicUtils';

/** 与 useLocalMusic.isLocalSong 同口径：本地歌曲（含网页导入与 Android local://） */
export function isLocalSongResult(song: SongResult): boolean {
  if (!song) return false;
  if (song.platform && song.platform !== 'netease') return false;
  return song.playMusicUrl?.startsWith('local://') || typeof song.id === 'string';
}

/** 解析条目内嵌歌词（TTML 优先，其余按 LRC/YRC），无可解析内容时返回 undefined */
export function parseEntryLyric(entry: Pick<LocalMusicEntry, 'lyrics'>): ILyric | undefined {
  if (!entry.lyrics) return undefined;
  return parseTtmlToILyric(entry.lyrics) ?? parseLrcToILyric(entry.lyrics) ?? undefined;
}

/**
 * 本地歌曲写盘瘦身：剔除 base64 封面与已解析歌词，保留恢复播放所需的最小字段
 * （id/名称/歌手/专辑名/播放地址/时长/取色）。非本地歌曲原样返回。
 */
export function slimLocalSong(song: SongResult): SongResult {
  if (!isLocalSongResult(song)) return song;
  const { lyric: _lyric, picUrl: _picUrl, ...rest } = song as SongResult & Record<string, unknown>;
  const al = song.al;
  return {
    ...rest,
    picUrl: '',
    al: al ? { ...al, picUrl: '' } : al
  } as SongResult;
}

/** 是否需要回填：本地歌曲缺封面或缺歌词（即 slim 落盘后未经回填的状态） */
export function needsLocalHydration(song: SongResult): boolean {
  return isLocalSongResult(song) && (!song.picUrl || !song.lyric);
}

/** 把库内条目的封面/歌词回填到瘦身歌曲对象（仅内存，不改持久化行为） */
export function applyEntryToSong(song: SongResult, entry: LocalMusicEntry): SongResult {
  const lyric = song.lyric ?? parseEntryLyric(entry);
  return {
    ...song,
    picUrl: song.picUrl || entry.cover || '',
    al: song.al ? { ...song.al, picUrl: song.al.picUrl || entry.cover || '' } : song.al,
    lyric: lyric ?? undefined
  };
}
