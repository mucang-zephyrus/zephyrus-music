export const LYRIC_PUNCTUATION_MODES = ['keep', 'remove', 'space'] as const;
export type LyricPunctuationMode = (typeof LYRIC_PUNCTUATION_MODES)[number];

export interface LyricTextDisplayConfig {
  lyricPunctuationMode: LyricPunctuationMode;
  removeLyricParentheticals: boolean;
}

const brackets = ['(（', ')）', '[［', ']］', '{｛', '}｝', '【', '】', '〔', '〕', '〖', '〗'];
const bracketType = new Map(brackets.flatMap((forms, type) => [...forms].map((c) => [c, type])));
const punctuation = /\p{P}/u;

export function hasLyricTextProjection(config: LyricTextDisplayConfig) {
  return config.removeLyricParentheticals || config.lyricPunctuationMode !== 'keep';
}

/** Use one text stream so a bracketed phrase or punctuation run can span timed words. */
export function projectLyricTextParts(parts: string[], config: LyricTextDisplayConfig): string[] {
  const text = parts.join('');
  const removed = new Int32Array(text.length + 1);
  let changed = config.lyricPunctuationMode !== 'keep' && punctuation.test(text);
  if (config.removeLyricParentheticals) {
    const stack: { type: number; index: number }[] = [];
    for (let index = 0; index < text.length; index += 1) {
      const type = bracketType.get(text[index]);
      if (type === undefined) continue;
      if (type % 2 === 0) {
        stack.push({ type, index });
      } else if (stack.at(-1)?.type === type - 1) {
        removed[stack.pop()!.index] += 1;
        removed[index + 1] -= 1;
        changed = true;
      }
    }
  }
  if (!changed) return parts;

  const result = parts.map(() => '');
  let offset = 0;
  let depth = 0;
  let space = false;
  let previousPart = -1;
  parts.forEach((part, index) => {
    for (const char of part) {
      depth += removed[offset];
      offset += char.length;
      if (depth > 0) continue;
      const isPunctuation = config.lyricPunctuationMode !== 'keep' && punctuation.test(char);
      if (isPunctuation && config.lyricPunctuationMode === 'remove') continue;
      if (char === '\r' || char === '\n') {
        result[previousPart < 0 ? index : previousPart] += char;
        previousPart = -1;
        space = false;
      } else if (isPunctuation || /\s/u.test(char)) {
        space = true;
      } else {
        if (space && previousPart >= 0) result[previousPart] += ' ';
        result[index] += char;
        previousPart = index;
        space = false;
      }
    }
  });
  return result;
}

export function projectLyricText(text: string, config: LyricTextDisplayConfig): string {
  return projectLyricTextParts([text], config)[0];
}
