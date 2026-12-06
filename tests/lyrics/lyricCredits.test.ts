import { describe, expect, it } from 'vitest';
import { computed, nextTick, ref } from 'vue';

import { type TtmlLine, type TtmlLyric, ttmlToTimedLines } from '@/services/ttmlParser';
import type { ILyricText } from '@/types/music';
import { providerLyricsToAmll, ttmlLyricsToAmll } from '@/utils/amllLyricAdapter';
import {
  cleanCreditKeywords,
  DEFAULT_LYRIC_CREDIT_KEYWORDS,
  findCreditLines,
  normalizeCreditConfig,
  projectCreditLyrics,
  projectCreditTtml
} from '@/utils/lyricCredits';

const enabled = normalizeCreditConfig({ hideIntroOutroCredits: true });
const track = { name: '星空-樂章', ar: [{ name: 'The Band' }, { name: '樂隊' }] };
const rows = (...texts: string[]): ILyricText[] =>
  texts.map((text, i) => ({
    text,
    trText: `tr${i}`,
    romaText: `ro${i}`,
    startTime: i * 3000,
    duration: 2500,
    words: [{ text, startTime: i * 3000, duration: 2500 }]
  }));
const hidden = (texts: string[], config = enabled) =>
  [...findCreditLines(rows(...texts), config).hiddenIndices].sort((a, b) => a - b);

describe('intro/outro credit recognition', () => {
  it.each([
    '编曲: 人',
    '編曲：人',
    '錄音师 : 人',
    '制作：人',
    '製作:人',
    'lYrIcS ： Someone',
    '鼓手：示例 Drums: Example',
    '音频编辑：示例 Track Editing: Example',
    '器乐录音：示例 / 录音棚：示例 Instrument Recording: Example / Studio: Example',
    '人声錄音：示例 Vocal Recording: Example',
    'Instrument Recording: Example / Recording Studio: Example',
    '编曲 Arrangement: Example',
    'Vocal Recording人声录音: Example',
    ' 原词 / 作曲／編曲&混音＆母帶、錄音+Producer＋Vocals : 人'
  ])('matches complete equivalent fields: %s', (credit) => {
    expect(hidden([credit, '正文', credit])).toEqual([0, 2]);
  });
  it('normalizes traditional custom keywords and deduplicates without changing spelling', () => {
    const words = cleanCreditKeywords([' 編曲 ', '编曲', 'MUSIC', 'music', '', '  ', '製作統籌']);
    expect(words).toEqual(['編曲', 'MUSIC', '製作統籌']);
    expect(
      hidden(['编曲：甲', '正文', '制作统筹:乙'], { ...enabled, lyricCreditKeywords: words })
    ).toEqual([0, 2]);
  });
  it.each(['星空-乐章 - the band / 乐队', '星空-樂章-The Band/樂隊'])(
    'treats the exact song and artist credit as an intro/outro marker: %s',
    (credit) => {
      const source = rows(
        '作曲:甲',
        credit,
        '星空-乐章-另一位歌手',
        credit,
        '正文',
        credit,
        '制作:乙'
      );
      const display = projectCreditLyrics(source, enabled, track);
      expect(display.map((line) => line.text)).toEqual([
        '',
        '',
        '星空-乐章-另一位歌手',
        credit,
        '正文',
        '',
        ''
      ]);
      expect(display[1]).toMatchObject({ creditHidden: true, startTime: 3000 });
      expect(projectCreditLyrics(source, normalizeCreditConfig(), track)).toBe(source);
      expect(projectCreditLyrics(source, { ...enabled, lyricCreditKeywords: [] }, track)).toBe(
        source
      );
    }
  );
  it('requires the complete title and artist, including fallback provider metadata', () => {
    const source = rows('歌名-歌手', '歌名 - 歌手唱了起来', '另一首 - 歌手');
    const metadata = { ar: [], song: { name: '歌名', artists: [{ name: '歌手' }] } };
    expect(projectCreditLyrics(source, enabled, metadata).map((line) => line.text)).toEqual([
      '',
      '歌名 - 歌手唱了起来',
      '另一首 - 歌手'
    ]);
    expect(projectCreditLyrics(source, enabled)).toBe(source);
  });
  it('preserves blank boundaries, titles, continuation lines, mid-song credits and unknown compound fields', () => {
    expect(
      hidden(['作词:甲', '', '标题', '作曲:乙', '正文', '混音：丙', '正文2', '', '录音:丁'])
    ).toEqual([0, 8]);
    for (const text of [
      '原作词：甲',
      '作词人名',
      '某某作曲:甲',
      '作曲/未知:甲',
      '编曲 Unknown: Example',
      '作词/:甲',
      '作.*:甲'
    ]) {
      expect(hidden([text, '正文', text])).toEqual([]);
    }
    expect(hidden(['标题', '作曲:甲', '姓名'])).toEqual([]);
  });
  it('defaults off, preserves deliberate empty keywords, and handles all credits', () => {
    expect(normalizeCreditConfig().hideIntroOutroCredits).toBe(false);
    expect(normalizeCreditConfig().lyricCreditKeywords).toEqual(DEFAULT_LYRIC_CREDIT_KEYWORDS);
    expect(hidden(['作曲:甲'], normalizeCreditConfig())).toEqual([]);
    expect(hidden(['作曲:甲'], { ...enabled, lyricCreditKeywords: [] })).toEqual([]);
    const projection = projectCreditLyrics(rows('作曲:甲', '', '编曲:乙'), enabled);
    expect(projection.some((line) => line.text.trim())).toBe(false);
  });
  it('retains raw data, seek indexes, word timing, and the original ending boundary', () => {
    const source = rows('作曲:甲', '正文', '制作:乙');
    const before = JSON.stringify(source);
    const display = projectCreditLyrics(source, enabled);
    expect(display.map((line) => line.text)).toEqual(['', '正文', '']);
    expect(display[0]).toMatchObject({ words: [], trText: '', romaText: '', startTime: 0 });
    expect(display[1]).toBe(source[1]);
    expect(JSON.stringify(source)).toBe(before);
    const map = findCreditLines(source, enabled);
    expect(map.visibleToOriginal).toEqual([1]);
    expect(map.originalToVisible).toEqual([-1, 0, -1]);
    const amll = providerLyricsToAmll(display);
    expect(amll.map((line) => line.startTime)).toEqual([0, 3000, 6000]);
    // 有词级时间的行以词尾为可靠结束边界（5500），不再拉伸到下一行起点；
    // 无可靠结尾的行由 __zephyrusInferredEnd 标记，增量重载按可推断结尾处理
    expect(amll[1].endTime).toBe(5500);
    expect(amll[1].__zephyrusInferredEnd).toBe(false);
    expect(amll[2].words.map((word) => word.word).join('')).toBe('');
  });
  it('recomputes without modifying playback state when settings or async sources change', async () => {
    const source = ref(rows('作词:甲', '正文', '制作:乙'));
    const config = ref(normalizeCreditConfig());
    const position = ref(4500);
    const display = computed(() => projectCreditLyrics(source.value, config.value));
    config.value = enabled;
    await nextTick();
    expect(display.value[0].text).toBe('');
    source.value = rows('新歌标题', '编曲:甲', '正文');
    expect(display.value[1].text).toBe('编曲:甲');
    source.value = [];
    expect(display.value).toEqual([]);
    expect(position.value).toBe(4500);
  });
});

describe('TTML credit groups', () => {
  const line = (text: string, begin: number): TtmlLine => ({
    text,
    begin,
    end: begin + 2,
    words: [{ text, begin, end: begin + 2 }],
    translations: [{ text: 'translation', lang: 'en' }],
    romanizations: [{ text: 'roman', lang: 'en' }],
    background: [
      {
        text: 'backing',
        begin,
        end: begin + 3,
        words: [{ text: 'backing', begin, end: begin + 3 }],
        translations: [],
        romanizations: []
      }
    ]
  });
  it('hides main, nested backing, translations, romanization, and standalone attached backgrounds', () => {
    const lyric = {
      lines: [
        line('編曲：甲', 0),
        { ...line('backing', 1), isBackground: true },
        line('正文', 4),
        line('星空-乐章-The Band / 乐队', 8)
      ],
      duration: 12,
      timingMode: 'word',
      agents: [],
      parts: [],
      meta: {}
    } as TtmlLyric;
    const before = JSON.stringify(lyric);
    const projected = projectCreditTtml(lyric, enabled, track)!;
    expect(projected.lines[0]).toMatchObject({
      text: '',
      words: [],
      background: [],
      translations: [],
      romanizations: [],
      begin: 0,
      end: 2
    });
    expect(projected.lines[1].text).toBe('');
    expect(projected.lines[2]).toMatchObject({ text: lyric.lines[2].text, creditOriginalIndex: 4 });
    expect(projected.lines[3]).toMatchObject({ text: '', creditHidden: true, begin: 8, end: 10 });
    expect(ttmlToTimedLines(projected).map((row) => row.startTime)).toEqual([0, 4000, 8000]);
    expect(
      ttmlLyricsToAmll(projected).some((row) =>
        row.words.some((word) => word.word.includes('編曲'))
      )
    ).toBe(false);
    expect(JSON.stringify(lyric)).toBe(before);
    expect(projectCreditTtml(null, enabled)).toBeNull();
  });
});

describe('shared persisted credit configuration', () => {
  it('merges only feature fields and synchronizes events, including empty lists and defaults', async () => {
    localStorage.setItem(
      'music-full-config',
      JSON.stringify({ playerStyle: 'smoke', showTranslation: false })
    );
    const { lyricCreditConfig, mergeStoredLyricConfig, saveLyricCreditConfig } =
      await import('@/services/lyricCreditConfig');
    saveLyricCreditConfig({ hideIntroOutroCredits: true, lyricCreditKeywords: [] });
    expect(lyricCreditConfig.value).toEqual({
      hideIntroOutroCredits: true,
      lyricCreditKeywords: [],
      lyricPunctuationMode: 'keep',
      removeLyricParentheticals: false
    });
    expect(JSON.parse(localStorage.getItem('music-full-config')!)).toMatchObject({
      playerStyle: 'smoke',
      showTranslation: false
    });
    saveLyricCreditConfig({ lyricCreditKeywords: [...DEFAULT_LYRIC_CREDIT_KEYWORDS] });
    expect(lyricCreditConfig.value.hideIntroOutroCredits).toBe(true);
    saveLyricCreditConfig({ lyricPunctuationMode: 'space', removeLyricParentheticals: true });
    expect(
      mergeStoredLyricConfig({ lyricPunctuationMode: 'keep', removeLyricParentheticals: false })
    ).toMatchObject({ lyricPunctuationMode: 'space', removeLyricParentheticals: true });
    localStorage.setItem(
      'music-full-config',
      JSON.stringify({ hideIntroOutroCredits: false, lyricCreditKeywords: ['編曲'] })
    );
    window.dispatchEvent(new CustomEvent('music-full-config-updated'));
    expect(lyricCreditConfig.value.hideIntroOutroCredits).toBe(false);
    window.dispatchEvent(new StorageEvent('storage', { key: 'music-full-config' }));
    expect(lyricCreditConfig.value.lyricCreditKeywords).toEqual(['編曲']);
  });
});
