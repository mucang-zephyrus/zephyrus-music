import type { HoverLyricLine } from './lyricHoverPreview';

export type VideoSectionKind = 'climax' | 'interlude' | 'outro' | 'other';
export interface VideoSection {
  kind: VideoSectionKind;
  start: number;
  end: number;
}
export interface SectionVideoRule {
  enabled: boolean;
  source: 'mv' | 'local';
  offset: number;
  sections: string[];
  followClimax?: true;
  assetId?: string;
  assetName?: string;
}

const priority: VideoSectionKind[] = ['climax', 'interlude', 'outro', 'other'];
export const sectionId = ({ kind, start, end }: VideoSection) => `${kind}:${start}:${end}`;

export function effectiveSectionVideoRule(
  platform: string,
  sections: VideoSection[],
  saved?: SectionVideoRule
): SectionVideoRule {
  const rule: SectionVideoRule = saved ?? {
    enabled: true,
    source: platform === 'netease' ? 'mv' : 'local',
    offset: 0,
    sections: [],
    followClimax: true
  };
  if (!rule.followClimax) return rule;
  return {
    ...rule,
    sections: sections.filter((section) => section.kind === 'climax').map(sectionId)
  };
}

export function buildVideoSections(
  duration: number,
  lyrics: readonly HoverLyricLine[],
  climaxes: readonly { start: number; end: number }[],
  lyricOffset = 0
): VideoSection[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const clamp = (value: number) => Math.round(Math.min(Math.max(value, 0), duration) * 1000) / 1000;
  const sections: VideoSection[] = [];
  const add = (kind: VideoSectionKind, start: number, end: number) => {
    if (Number.isFinite(start) && Number.isFinite(end) && clamp(end) > clamp(start)) {
      sections.push({ kind, start: clamp(start), end: clamp(end) });
    }
  };
  climaxes.forEach(({ start, end }) => add('climax', start, end));

  // An LRC start still represents a voice. Its display range cannot establish silence.
  let occupiedUntil = 0;
  let reliableBoundary = false;
  let hasVoice = false;
  for (const line of lyrics) {
    const begin = line.begin - lyricOffset;
    if (!Number.isFinite(begin) || begin >= duration) continue;
    if (hasVoice && reliableBoundary && begin - occupiedUntil >= 7)
      add('interlude', occupiedUntil, begin);
    const reliable = Boolean(
      line.reliableEnd && Number.isFinite(line.end) && line.end > line.begin
    );
    const end = reliable ? line.end - lyricOffset : Math.max(begin, line.end - lyricOffset);
    if (end > occupiedUntil || (end === occupiedUntil && !reliable)) {
      occupiedUntil = end;
      reliableBoundary = reliable;
    }
    hasVoice = true;
  }
  if (hasVoice && reliableBoundary && occupiedUntil < duration)
    add('outro', occupiedUntil, duration);

  sections.sort((a, b) => a.start - b.start || priority.indexOf(a.kind) - priority.indexOf(b.kind));
  let cursor = 0;
  for (const interval of [...sections]) {
    add('other', cursor, interval.start);
    cursor = Math.max(cursor, interval.end);
  }
  add('other', cursor, duration);
  return [...new Map(sections.map((section) => [sectionId(section), section])).values()].sort(
    (a, b) => a.start - b.start || priority.indexOf(a.kind) - priority.indexOf(b.kind)
  );
}

export function activeVideoSection(sections: VideoSection[], selected: string[], time: number) {
  return priority
    .map((kind) =>
      sections.find(
        (section) =>
          section.kind === kind &&
          time >= section.start &&
          time < section.end &&
          selected.includes(sectionId(section))
      )
    )
    .find(Boolean);
}

export function resolveSectionVideoClock(
  section: VideoSection,
  rule: Pick<SectionVideoRule, 'source' | 'offset'>,
  trackTime: number,
  videoDuration: number,
  trackPlaying: boolean
) {
  if (!Number.isFinite(videoDuration) || videoDuration <= 0) return undefined;
  const target = rule.source === 'local' ? trackTime - section.start : trackTime + rule.offset;
  if (rule.source === 'mv' && (target < 0 || target >= videoDuration)) return undefined;
  const lastFrame = Math.max(0, videoDuration - 0.001);
  return {
    time: Math.min(Math.max(0, target), lastFrame),
    playing: trackPlaying && target < lastFrame
  };
}
