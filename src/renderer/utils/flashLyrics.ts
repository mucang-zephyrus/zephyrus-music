import type { HoverLyricLine } from './lyricHoverPreview';
import { buildVideoSections } from './sectionVideo';
import {
  type CloudInput,
  type CloudSegmenter,
  mapCloudTiming,
  segmentCloudText
} from './wordCloud';

type Tone = 'ink' | 'red' | 'cyan' | 'blue';
type Effect = 'none' | 'type' | 'register' | 'form';
interface Cue {
  key: string;
  text: string;
  begin: number;
  end: number;
  tag: string;
  tone: Tone;
  effect: Effect;
}
interface Line {
  input: CloudInput;
  index: number;
  auxiliary: boolean;
  cues: Cue[];
  /** 有词级时间轴（逐字）：false 时整行退化为单 Cue，无词级时间可依 */
  wordTimed: boolean;
  voiceEnd: number;
  displayEnd: number;
  reliable: boolean;
}

const emotion = new Set([
  '悲伤',
  '悲傷',
  '悲しみ',
  '绝望',
  '絕望',
  '孤独',
  '孤獨',
  '슬픔',
  'grief',
  'sorrow',
  'despair'
]);
const lexical = /[\p{L}\p{N}\p{S}]/u;
const voiceOrder = (a: Line, b: Line) =>
  Number(b.input.primary === true) - Number(a.input.primary === true) ||
  b.input.begin - a.input.begin;

function hash(text: string) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return (value ^ (value >>> 15)) >>> 0;
}

function cue(
  index: number,
  offset: number,
  text: string,
  begin: number,
  end: number,
  tag = 'x'
): Cue {
  return { key: `${index}:${offset}`, text, begin, end, tag, tone: 'ink', effect: 'none' };
}

function wordCues(input: CloudInput, index: number, segment?: CloudSegmenter) {
  const slices = mapCloudTiming(input);
  if (!slices?.length || slices.some((slice, i) => i > 0 && slice.begin < slices[i - 1].begin)) {
    return null;
  }
  const parts = segmentCloudText(input.text, segment).filter((part) => lexical.test(part.text));
  if (!parts.length) return null;
  const groups: { offset: number; to: number; begin: number; end: number; tag: string }[] = [];
  let sliceIndex = 0;
  let previousSlice: (typeof slices)[number] | undefined;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const to = parts[i + 1]?.offset ?? input.text.length;
    const wordEnd = part.offset + part.text.length;
    while (sliceIndex < slices.length && slices[sliceIndex].offset < part.offset) sliceIndex++;
    const first = slices[sliceIndex];
    let end = -Infinity;
    while (sliceIndex < slices.length && slices[sliceIndex].offset < wordEnd) {
      end = Math.max(end, slices[sliceIndex++].end);
    }
    if (!first || !Number.isFinite(end)) return null;
    const previous = groups.at(-1);
    // Separate tokens in the same original timestamp pair cannot be shown separately.
    if (previous && previousSlice?.begin === first.begin && previousSlice.end === first.end) {
      previous.to = to;
      previous.end = Math.max(previous.end, end);
      if (!/^[nva]/.test(previous.tag)) previous.tag = part.tag;
    } else if (previous && previous.begin === first.begin) {
      // Differently timed cues with the same start have no unambiguous word order.
      return null;
    } else {
      groups.push({
        offset: i === 0 ? 0 : part.offset,
        to,
        begin: first.begin,
        end,
        tag: part.tag
      });
    }
    previousSlice = slices[sliceIndex - 1];
  }
  return groups.map(({ offset, to, begin, end, tag }) =>
    cue(index, offset, input.text.slice(offset, to).trim(), begin, end, tag)
  );
}

export function buildFlashTimeline(
  inputs: readonly CloudInput[],
  songKey: string,
  segment?: CloudSegmenter
) {
  const sorted = inputs
    .map((input, index) => ({ input, index }))
    .filter(({ input }) => Number.isFinite(input.begin) && input.begin >= 0)
    .sort((a, b) => a.input.begin - b.input.begin);
  const mainExists = sorted.some(
    ({ input }) => input.text.trim() && !input.background && (!input.duet || input.primary)
  );
  const isAux = (input: CloudInput) =>
    Boolean(input.background || (mainExists && input.duet && !input.primary));
  const nextMainStarts = new Map<number, number>();
  let nextStart = Infinity;
  let groupStart = Infinity;
  for (const { input, index } of [...sorted].reverse()) {
    if (isAux(input)) continue;
    if (input.begin !== groupStart) {
      nextStart = groupStart;
      groupStart = input.begin;
    }
    nextMainStarts.set(index, nextStart);
  }
  const lines: Line[] = [];
  for (const { input, index } of sorted) {
    if (!input.text.trim()) continue;
    const auxiliary = isAux(input);
    const timed = wordCues(input, index, segment);
    const explicit =
      input.reliableEnd && Number.isFinite(input.end) && input.end! > input.begin
        ? input.end!
        : undefined;
    // A display-text mismatch does not necessarily invalidate the singing boundary.
    const validWords = input.words?.filter((word) => word.text.trim());
    const wordEnd =
      validWords?.length &&
      validWords.every(
        ({ begin, end }) =>
          Number.isFinite(begin) && Number.isFinite(end) && begin >= 0 && end > begin
      )
        ? Math.max(...validWords.map((word) => word.end))
        : 0;
    const confirmed =
      input.reliableEnd === false && input.end === undefined ? 0 : Math.max(explicit ?? 0, wordEnd);
    const reliable = confirmed > input.begin;
    const next = nextMainStarts.get(index) ?? Infinity;
    const voiceEnd = reliable ? confirmed : next;
    const displayEnd =
      auxiliary && !reliable
        ? input.begin
        : timed
          ? wordEnd
          : Math.min(next, reliable ? voiceEnd : (input.end ?? Infinity));
    lines.push({
      input,
      index,
      auxiliary,
      voiceEnd,
      displayEnd,
      reliable,
      wordTimed: Boolean(timed),
      cues: timed ?? [cue(index, 0, input.text, input.begin, displayEnd)]
    });
  }
  const mainCues = lines
    .filter((line) => !line.auxiliary)
    .flatMap((line) => line.cues)
    .sort((a, b) => a.begin - b.begin);
  let whiteSinceRed = 4;
  for (const word of mainCues) {
    const selection = hash(`${songKey}:${word.key}:${word.begin}`);
    const semantic = word.text.toLowerCase().replace(/^\p{P}+|\p{P}+$/gu, '');
    if (emotion.has(semantic)) word.tone = 'blue';
    else if (/^[ad]/.test(word.tag) && selection % 2 === 0) word.tone = 'cyan';
    else if (
      /^[nv]/.test(word.tag) &&
      whiteSinceRed >= 4 &&
      (whiteSinceRed >= 5 || selection % 2 === 0)
    ) {
      word.tone = 'red';
      whiteSinceRed = 0;
    } else if (word.tone === 'ink') whiteSinceRed++;
    if ((word.tone === 'blue' || word.tone === 'red') && word.end - word.begin >= 0.8) {
      word.effect = (['type', 'register', 'form', 'none'] as const)[selection % 4];
    }
  }
  const voices: HoverLyricLine[] = lines.map((line) => ({
    key: `${line.index}`,
    text: line.input.text,
    words: [],
    translations: [],
    romanizations: [],
    begin: line.input.begin,
    end: line.voiceEnd,
    reliableEnd: line.reliable,
    background: line.auxiliary,
    duet: Boolean(line.input.duet)
  }));
  return { lines, mainCues, voices, firstVoice: lines[0]?.input.begin ?? Infinity };
}

export function buildFlashArrangement(
  timeline: ReturnType<typeof buildFlashTimeline>,
  duration: number,
  climaxes: readonly { start: number; end: number }[],
  correction: number
) {
  const sections = buildVideoSections(duration, timeline.voices, climaxes, correction);
  const interludes = sections
    .filter(({ kind }) => kind === 'interlude')
    .map(({ start, end }) => ({
      start,
      end: Math.min(start + 1.5, end),
      text: [...timeline.lines]
        .reverse()
        .find((line) => !line.auxiliary && line.voiceEnd - correction <= start + 0.001)?.input.text
    }));
  const previews = sections
    .filter(({ kind }) => kind === 'climax')
    .flatMap(({ start, end }) => {
      const word = timeline.mainCues.find(
        (item) =>
          item.begin - correction >= start &&
          item.begin - correction < end &&
          (item.tone === 'red' || item.tone === 'blue')
      );
      if (!word) return [];
      let from = Math.max(0, Math.min(0.7, timeline.firstVoice - correction), start - 1.4);
      for (const voice of timeline.voices) {
        if (voice.begin - correction >= start) break;
        from = Math.max(from, voice.end - correction);
      }
      return start - from >= 0.6 ? [{ start: from, end: start, text: word.text }] : [];
    });
  return {
    interludes,
    previews,
    climaxes: sections.filter(({ kind }) => kind === 'climax'),
    outro: sections.find(({ kind }) => kind === 'outro')
  };
}

function activeCue(line: Line, time: number) {
  let low = 0;
  let high = line.cues.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (line.cues[mid].begin <= time) low = mid + 1;
    else high = mid;
  }
  const word = line.cues[low - 1];
  return word && time < word.end ? word : undefined;
}

export function resolveFlashFrame(
  timeline: ReturnType<typeof buildFlashTimeline>,
  arrangement: ReturnType<typeof buildFlashArrangement>,
  lyricTime: number,
  songTime: number
) {
  const current = timeline.lines.filter(
    (line) => line.input.begin <= lyricTime && lyricTime < line.displayEnd
  );
  const main = current.filter((line) => !line.auxiliary).sort(voiceOrder);
  const primary = main
    .map((line) => ({ line, word: activeCue(line, lyricTime) }))
    .find(({ word }) => word);
  const auxiliary = current
    .filter((line) => line.auxiliary || (primary && line !== primary.line && line.reliable))
    .map((line) => activeCue(line, lyricTime))
    .filter((word): word is Cue => Boolean(word))
    .slice(0, 3);
  const singing = Boolean(primary || auxiliary.length);
  const outro = arrangement.outro;
  const title =
    !timeline.lines.length ||
    (!singing &&
      Boolean(outro && songTime >= Math.max(outro.start, outro.end - 2) && songTime <= outro.end));
  const isWithin = ({ start, end }: { start: number; end: number }) =>
    songTime >= start && songTime < end;
  const preview = !singing && arrangement.previews.find(isWithin);
  const wall = singing
    ? (primary?.word?.tone === 'red' || primary?.word?.tone === 'blue') &&
      arrangement.climaxes.some(isWithin)
      ? { kind: 'stamp' as const, text: primary.word.text }
      : undefined
    : preview
      ? { kind: 'preview' as const, text: preview.text }
      : { kind: 'interlude' as const, text: arrangement.interludes.find(isWithin)?.text };
  return { primary, auxiliary, title, wall };
}

/** Cycles through all five plates without repeating at a scene boundary. */
export function flashTextureFrame(songKey: string, time: number) {
  const scene = Math.floor(Math.max(0, time) / 0.75 + 1e-6);
  return {
    plate: (hash(songKey) + scene * 3) % 5,
    crop: Math.floor(Math.max(0, time - scene * 0.75) / 0.15 + 1e-6) % 5
  };
}
