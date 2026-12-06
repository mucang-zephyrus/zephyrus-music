import type { ILyric } from '@/types/music';

function timeTag(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor(ms / 1000) % 60;
  const millis = ms % 1000;
  return `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}]`;
}

const singleLine = (text: string) => text.replace(/[\r\n]+/g, ' ').trim();

/** Standard LYRICS holds the richest timed version. Custom tags retain the LRC and translation. */
export function buildDownloadLyricTags(lyric?: ILyric | null): Record<string, string> {
  const lrc: string[] = [];
  const yrc: string[] = [];
  const translation: string[] = [];
  let hasWords = false;

  lyric?.lrcArray.forEach((line, index) => {
    if (line.creditHidden) return;
    const text = singleLine(line.text);
    const start = Math.round(line.startTime ?? (lyric.lrcTimeArray[index] ?? NaN) * 1000);
    if (!text || !Number.isFinite(start) || start < 0) return;
    const timedLine = `${timeTag(start)}${text}`;
    lrc.push(timedLine);
    const translated = singleLine(line.trText || '');
    if (translated) translation.push(`${timeTag(start)}${translated}`);

    const words = (line.hasWordByWord === false ? [] : (line.words ?? [])).filter(
      (word) =>
        Number.isFinite(word.startTime) &&
        word.startTime >= start &&
        Number.isFinite(word.duration) &&
        word.duration >= 0 &&
        singleLine(word.text)
    );
    if (!words.length) {
      yrc.push(timedLine);
      return;
    }
    hasWords = true;
    const end = Math.max(
      start + 1,
      start + (Number.isFinite(line.duration) ? line.duration! : 0),
      ...words.map((word) => Math.round(word.startTime) + Math.max(1, Math.round(word.duration)))
    );
    const content = words
      .map(
        (word, i) =>
          `(${Math.round(word.startTime)},${Math.round(word.duration)},0)${singleLine(word.text)}${word.space && i < words.length - 1 ? ' ' : ''}`
      )
      .join('');
    yrc.push(`[${start},${Math.round(end - start)}]${content}`);
  });

  if (!lrc.length) return {};
  return {
    LYRICS: (hasWords ? yrc : lrc).join('\n'),
    ...(hasWords ? { LYRICS_LRC: lrc.join('\n') } : {}),
    ...(translation.length ? { LYRICS_TRANSLATION: translation.join('\n') } : {})
  };
}
