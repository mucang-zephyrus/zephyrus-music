import { Converter } from 'opencc-js/t2cn';

import type { TtmlBackgroundLine, TtmlLyric } from '@/services/ttmlParser';
import type { ILyricText } from '@/types/music';

import {
  hasLyricTextProjection,
  type LyricTextDisplayConfig,
  projectLyricText,
  projectLyricTextParts
} from './lyricTextDisplay';

export const DEFAULT_LYRIC_CREDIT_KEYWORDS = [
  ...'作词 填词 词 作曲 曲 编曲 原词 原曲 原唱 演唱 歌手 制作人 制作 监制 出品人 出品 出品公司 发行 发行公司 发行人 录音 录音师 录音室 录音棚 器乐录音 乐器录音 人声录音 音频编辑 混音 混音师 混音室 母带 母带处理 母带工程师 和声 和声编写 和声设计 吉他 贝斯 鼓 鼓手 钢琴 键盘 弦乐 弦乐编写 管弦乐 配器 音乐总监 版权 版权提供 制作统筹'.split(
    ' '
  ),
  ...'Lyrics|Original Lyrics|Lyricist|Composer|Composition|Music|Arranger|Arrangement|Producer|Executive Producer|Vocals|Original Singer|Recording|Recorded by|Instrument Recording|Instrumental Recording|Vocal Recording|Recording Studio|Studio|Track Editing|Audio Editing|Mixing|Mixed by|Mastering|Mastered by|Backing Vocals|Guitar|Bass|Drums|Drummer|Piano|Keyboard|Strings|Publisher|Label'.split(
    '|'
  )
];

export interface LyricCreditConfig extends LyricTextDisplayConfig {
  hideIntroOutroCredits: boolean;
  lyricCreditKeywords: string[];
}

type CreditArtist = { name: string };
type CreditTrack = {
  name?: string;
  ar?: readonly CreditArtist[];
  artists?: readonly CreditArtist[];
  song?: { name?: string; artists?: readonly CreditArtist[] };
};

const toSimplified = Converter({ from: 'tw', to: 'cn' });
export const normalizeCreditKeyword = (text: string): string =>
  toSimplified(text.trim()).toLowerCase().replace(/\s+/gu, ' ');

/** Match complete role fields, never arbitrary prose containing a credit keyword. */
export function isLyricCredit(
  text: string,
  keywords: ReadonlySet<string> = defaultCreditKeywords
): boolean {
  const colon = text.search(/[:：]/u);
  return (
    colon >= 0 &&
    text
      .slice(0, colon)
      .split(/[/／&＆、+＋]/u)
      .every((field) => {
        const normalized = normalizeCreditKeyword(field);
        if (keywords.has(normalized)) return true;
        // A bilingual role still consists of two complete known labels.
        const bilingual =
          /^([\u3400-\u9fff]+)\s*([a-z][a-z ]*)$|^([a-z][a-z ]*?)\s*([\u3400-\u9fff]+)$/u.exec(
            normalized
          );
        return (
          !!bilingual &&
          keywords.has((bilingual[1] ?? bilingual[3]).trim()) &&
          keywords.has((bilingual[2] ?? bilingual[4]).trim())
        );
      })
  );
}
const defaultCreditKeywords = new Set(DEFAULT_LYRIC_CREDIT_KEYWORDS.map(normalizeCreditKeyword));

export function cleanCreditKeywords(words: readonly string[]): string[] {
  const seen = new Set<string>();
  return words
    .filter((word) => typeof word === 'string')
    .map((word) => word.trim())
    .filter((word) => {
      const key = normalizeCreditKeyword(word);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function normalizeCreditConfig(value: Partial<LyricCreditConfig> = {}): LyricCreditConfig {
  return {
    hideIntroOutroCredits: value.hideIntroOutroCredits === true,
    lyricPunctuationMode:
      value.lyricPunctuationMode === 'remove' || value.lyricPunctuationMode === 'space'
        ? value.lyricPunctuationMode
        : 'keep',
    removeLyricParentheticals: value.removeLyricParentheticals === true,
    lyricCreditKeywords: Array.isArray(value.lyricCreditKeywords)
      ? cleanCreditKeywords(value.lyricCreditKeywords)
      : [...DEFAULT_LYRIC_CREDIT_KEYWORDS]
  };
}

const normalizeArtistSeparators = (text: string) => text.replace(/\s*[/／]\s*/gu, '/');

function trackCreditMatcher(track?: CreditTrack | null) {
  const title = normalizeCreditKeyword(track?.name || track?.song?.name || '');
  const artists = [track?.ar, track?.artists, track?.song?.artists].find((list) => list?.length);
  const credit = normalizeArtistSeparators(
    normalizeCreditKeyword(
      artists
        ?.map(({ name }) => name)
        .filter(Boolean)
        .join('/') || ''
    )
  );
  return (text: string) => {
    if (!title || !credit) return false;
    const normalized = normalizeCreditKeyword(text);
    if (!normalized.startsWith(title)) return false;
    const rest = normalized.slice(title.length).trimStart();
    return rest.startsWith('-') && normalizeArtistSeparators(rest.slice(1).trimStart()) === credit;
  };
}

export function findCreditLines(
  lines: readonly { text: string }[],
  config: LyricCreditConfig,
  track?: CreditTrack | null
) {
  const hiddenIndices = new Set<number>();
  if (config.hideIntroOutroCredits && config.lyricCreditKeywords.length) {
    const keywords = new Set(config.lyricCreditKeywords.map(normalizeCreditKeyword));
    const isTrackCredit = trackCreditMatcher(track);
    for (const direction of [1, -1]) {
      for (
        let index = direction === 1 ? 0 : lines.length - 1;
        index >= 0 && index < lines.length;
        index += direction
      ) {
        const text = lines[index].text.trim();
        if (!text) continue;
        if (!isTrackCredit(text) && !isLyricCredit(text, keywords)) break;
        hiddenIndices.add(index);
      }
    }
  }
  const visibleToOriginal = lines
    .map((_, index) => index)
    .filter((index) => !hiddenIndices.has(index));
  const originalToVisible = lines.map(() => -1);
  visibleToOriginal.forEach((original, visible) => {
    originalToVisible[original] = visible;
  });
  return { hiddenIndices, visibleToOriginal, originalToVisible };
}

/** Empty display rows retain the original timeline and indexes. Never mutate source lyrics. */
export function projectCreditLyrics(
  lines: ILyricText[],
  config: LyricCreditConfig,
  track?: CreditTrack | null
): ILyricText[] {
  const { hiddenIndices } = findCreditLines(lines, config, track);
  const projectText = hasLyricTextProjection(config);
  if (!hiddenIndices.size && !projectText) return lines;
  return lines.map((line, index) => {
    if (hiddenIndices.has(index)) {
      return {
        ...line,
        text: '',
        trText: '',
        romaText: '',
        words: [],
        hasWordByWord: false,
        creditHidden: true
      };
    }
    if (!projectText) return line;
    const parts = line.words?.map((word) => `${word.text}${word.space ? ' ' : ''}`);
    const projected = parts && projectLyricTextParts(parts, config);
    const words =
      projected === parts
        ? line.words
        : line.words?.flatMap((word, i) => {
            const part = projected?.[i] || '';
            return part.trim() ? [{ ...word, text: part.trimEnd(), space: /\s$/u.test(part) }] : [];
          });
    return {
      ...line,
      text: projectLyricText(line.text, config),
      trText: projectLyricText(line.trText, config),
      romaText: line.romaText === undefined ? undefined : projectLyricText(line.romaText, config),
      words,
      hasWordByWord: words?.length ? line.hasWordByWord : false
    };
  });
}

export function projectCreditTtml(
  lyric: TtmlLyric | null,
  config: LyricCreditConfig,
  track?: CreditTrack | null
): TtmlLyric | null {
  if (!lyric) return null;
  const mains = lyric.lines.filter((line) => !line.isBackground);
  const { hiddenIndices } = findCreditLines(mains, config, track);
  const projectText = hasLyricTextProjection(config);
  if (!hiddenIndices.size && !projectText) return lyric;
  const hidden = new Set(mains.filter((_, index) => hiddenIndices.has(index)));
  function projectLine<T extends TtmlBackgroundLine>(line: T): T {
    if (!projectText) return line;
    const parts = line.words.map((word) => word.text);
    const projected = projectLyricTextParts(parts, config);
    return {
      ...line,
      text: projectLyricText(line.text, config),
      words:
        projected === parts
          ? line.words
          : line.words.flatMap((word, i) =>
              projected[i].trim() ? [{ ...word, text: projected[i] }] : []
            ),
      translations: line.translations.map((entry) => ({
        ...entry,
        text: projectLyricText(entry.text, config)
      })),
      romanizations: line.romanizations.map((entry) => ({
        ...entry,
        text: projectLyricText(entry.text, config)
      }))
    };
  }
  let hiddenParent = false;
  let originalIndex = 0;
  return {
    ...lyric,
    lines: lyric.lines.map((line) => {
      const creditOriginalIndex = originalIndex;
      originalIndex += 1 + line.background.length;
      if (!line.isBackground) hiddenParent = hidden.has(line);
      return hiddenParent
        ? {
            ...line,
            creditOriginalIndex,
            creditHidden: true,
            text: '',
            words: [],
            background: [],
            translations: [],
            romanizations: []
          }
        : {
            ...projectLine(line),
            creditOriginalIndex,
            background: line.background.map((background, index) => ({
              ...projectLine(background),
              creditOriginalIndex: creditOriginalIndex + index + 1
            }))
          };
    })
  };
}
