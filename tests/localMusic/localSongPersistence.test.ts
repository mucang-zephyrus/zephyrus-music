import { describe, expect, it } from 'vitest';

import type { LocalMusicEntry } from '../../src/renderer/types/localMusic';
import type { SongResult } from '../../src/renderer/types/music';
import { toSongResult } from '../../src/renderer/utils/localMusicUtils';
import {
  applyEntryToSong,
  isLocalSongResult,
  needsLocalHydration,
  slimLocalSong
} from '../../src/renderer/utils/localSongStorage';

function makeEntry(overrides: Partial<LocalMusicEntry> = {}): LocalMusicEntry {
  return {
    filePath: '/storage/music/.demo',
    title: 'Demo Song',
    artist: 'Demo Artist',
    album: 'Demo Album',
    duration: 180_000,
    cover: 'data:image/jpeg;base64,AAAA',
    lyrics: '[00:01.000]第一句\n[00:02.000]第二句',
    fileSize: 1024,
    modifiedTime: 1,
    diskNumber: 0,
    trackNumber: 1,
    year: 2026,
    id: 'abc123',
    ...overrides
  };
}

describe('toSongResult lazy lyric', () => {
  it('does not parse until lyric is first read, then solidifies', () => {
    const entry = makeEntry();
    const song = toSongResult(entry);

    // getter 存在且未触发解析（读取前不是数据属性）
    const before = Object.getOwnPropertyDescriptor(song, 'lyric');
    expect(typeof before?.get).toBe('function');

    // 首次读取触发解析并固化为普通属性
    expect(song.lyric?.lrcArray.map((line) => line.text)).toEqual(['第一句', '第二句']);
    const after = Object.getOwnPropertyDescriptor(song, 'lyric');
    expect(after?.value).toBeDefined();

    // 固化后重复读取同一对象
    expect(song.lyric).toBe(song.lyric);
  });

  it('reuses the parse result across SongResult instances of the same entry', () => {
    const entry = makeEntry();
    const first = toSongResult(entry);
    const second = toSongResult(entry);

    expect(second.lyric).toBe(first.lyric);
  });

  it('caches an empty result for entries without lyrics', () => {
    const entry = makeEntry({ lyrics: null });
    const song = toSongResult(entry);

    expect(song.lyric).toBeUndefined();
    // 第二次读取走缓存，结果一致
    expect(toSongResult(entry).lyric).toBeUndefined();
  });
});

describe('slimLocalSong', () => {
  it('strips cover and lyric from local songs but keeps playback fields', () => {
    const song = toSongResult(makeEntry());
    const slim = slimLocalSong(song);

    expect(slim.picUrl).toBe('');
    expect(slim.al?.picUrl).toBe('');
    expect(slim.lyric).toBeUndefined();
    expect(slim.id).toBe(song.id);
    expect(slim.name).toBe(song.name);
    expect(slim.playMusicUrl).toBe(song.playMusicUrl);
    expect(slim.al?.name).toBe('Demo Album');
    expect(slim.ar?.[0]?.name).toBe('Demo Artist');
    expect(slim.dt).toBe(song.dt);
    // 非枚举私有字段也随展开保留
    expect(slim.expiredAt).toBe(song.expiredAt);
  });

  it('leaves online songs untouched', () => {
    const online = {
      id: 12345,
      name: 'Online',
      picUrl: 'https://example.com/cover.jpg',
      platform: 'netease',
      playMusicUrl: 'https://example.com/audio.mp3'
    } as unknown as SongResult;

    expect(slimLocalSong(online)).toBe(online);
  });

  it('round-trips through JSON at a fraction of the original size', () => {
    const bigCover = `data:image/jpeg;base64,${'A'.repeat(400_000)}`;
    const song = toSongResult(makeEntry({ cover: bigCover }));
    const slimJson = JSON.stringify(slimLocalSong(song));

    expect(slimJson.length).toBeLessThan(2000);
    expect(JSON.parse(slimJson).playMusicUrl).toBe(song.playMusicUrl);
  });
});

describe('local hydration', () => {
  it('detects slimmed songs needing hydration', () => {
    const full = toSongResult(makeEntry());
    const slim = slimLocalSong(full);

    expect(needsLocalHydration(slim)).toBe(true);
    expect(needsLocalHydration(full)).toBe(false);
    expect(isLocalSongResult(slim)).toBe(true);
  });

  it('restores cover and lyric from the library entry', () => {
    const full = toSongResult(makeEntry());
    const slim = slimLocalSong(full);
    const restored = applyEntryToSong(slim, makeEntry());

    expect(restored.picUrl).toBe(full.picUrl);
    expect(restored.al?.picUrl).toBe(full.al?.picUrl);
    expect(restored.lyric?.lrcArray.map((line) => line.text)).toEqual(
      full.lyric?.lrcArray.map((line) => line.text)
    );
    expect(restored.playMusicUrl).toBe(slim.playMusicUrl);
  });

  it('never regresses a song that already has cover and lyric', () => {
    const full = toSongResult(makeEntry());
    const entry = makeEntry({ cover: 'data:image/jpeg;base64,BBBB' });

    expect(applyEntryToSong(full, entry).picUrl).toBe(full.picUrl);
    expect(applyEntryToSong(full, entry).lyric).toBe(full.lyric);
  });

  it('treats missing entries as unhydrated but harmless', () => {
    const slim = slimLocalSong(toSongResult(makeEntry()));

    // 查不到条目时 hydrate 返回原对象（store 路径），这里验证判定本身不误伤在线歌
    expect(needsLocalHydration(slim)).toBe(true);
    const online = { id: 1, name: 'x' } as SongResult;
    expect(needsLocalHydration(online)).toBe(false);
  });
});
