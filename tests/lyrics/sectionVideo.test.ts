import { describe, expect, it } from 'vitest';

import { buildLyricHoverTimeline, type HoverLyricLine } from '@/utils/lyricHoverPreview';
import {
  activeVideoSection,
  buildVideoSections,
  effectiveSectionVideoRule,
  resolveSectionVideoClock,
  sectionId,
  type SectionVideoRule
} from '@/utils/sectionVideo';
import { subtitleLinesToLyric } from '@/utils/subtitleParser';
import { parseTimedLyrics } from '@/utils/timedLyrics';

const voice = (
  begin: number,
  end: number,
  extra: Partial<HoverLyricLine> = {}
): HoverLyricLine => ({
  begin,
  end,
  reliableEnd: true,
  text: 'voice',
  key: String(begin),
  words: [],
  translations: [],
  romanizations: [],
  background: false,
  duet: false,
  ...extra
});
const timeline = (text: string) => {
  const lyric = parseTimedLyrics(text);
  return buildLyricHoverTimeline(null, lyric.lrcArray, lyric.lrcTimeArray);
};
const ids = (sections: ReturnType<typeof buildVideoSections>) => sections.map(sectionId);

describe('section video defaults', () => {
  it('enables song MV and follows only current climaxes as markers arrive or change', () => {
    const before = buildVideoSections(30, [voice(2, 5), voice(15, 20)], []);
    expect(effectiveSectionVideoRule('netease', before)).toEqual({
      enabled: true,
      source: 'mv',
      offset: 0,
      sections: [],
      followClimax: true
    });
    const marked = buildVideoSections(30, [voice(2, 5), voice(15, 20)], [{ start: 10, end: 15 }]);
    expect(effectiveSectionVideoRule('netease', marked).sections).toEqual(['climax:10:15']);
    expect(effectiveSectionVideoRule('local', marked).source).toBe('local');
    const changed = buildVideoSections(
      30,
      [],
      [
        { start: 11, end: 14 },
        { start: 23, end: 26 }
      ]
    );
    const saved: SectionVideoRule = {
      enabled: true,
      source: 'mv',
      offset: 1,
      sections: [],
      followClimax: true
    };
    expect(effectiveSectionVideoRule('netease', changed, saved)).toEqual({
      ...saved,
      sections: ['climax:11:14', 'climax:23:26']
    });
    expect(saved.sections).toEqual([]);
  });

  it('keeps older per-song choices, including an explicitly empty selection', () => {
    const marked = buildVideoSections(30, [], [{ start: 10, end: 15 }]);
    const saved: SectionVideoRule = {
      enabled: false,
      source: 'local',
      offset: 0,
      sections: [],
      assetId: 'saved'
    };
    expect(effectiveSectionVideoRule('netease', marked, saved)).toEqual(saved);
    const enabled = { ...saved, enabled: true, source: 'mv' as const };
    expect(effectiveSectionVideoRule('netease', marked, enabled)).toEqual(enabled);
  });
});

describe('section video timeline', () => {
  it('cuts the union of selected types, using the latest harmony and duet ends', () => {
    const rows = [
      voice(2, 5),
      voice(4, 7, { background: true }),
      voice(6, 9, { duet: true }),
      voice(16, 20)
    ];
    const sections = buildVideoSections(30, rows, [
      { start: 7, end: 11 },
      { start: 18, end: 24 }
    ]);
    const selections = ids(sections);
    expect(selections).toEqual([
      'other:0:7',
      'climax:7:11',
      'interlude:9:16',
      'other:16:18',
      'climax:18:24',
      'outro:20:30'
    ]);
    expect(activeVideoSection(sections, selections, 9)?.kind).toBe('climax');
    expect(activeVideoSection(sections, selections, 11)?.kind).toBe('interlude');
    expect(activeVideoSection(sections, selections, 16)?.kind).toBe('other');
    expect(activeVideoSection(sections, selections, 23)?.kind).toBe('climax');
    expect(activeVideoSection(sections, selections, 24)?.kind).toBe('outro');
    expect(activeVideoSection(sections, selections, 30)).toBeUndefined();
  });

  it('skips gaps below seven seconds and invalidates saved boundaries after a lyric change', () => {
    const marks = [{ start: 3, end: 5 }];
    const original = buildVideoSections(30, [voice(5, 9), voice(16, 20)], marks);
    const updated = buildVideoSections(30, [voice(5, 10), voice(16, 21)], marks);
    expect(ids(updated)).toEqual(['other:0:3', 'climax:3:5', 'other:5:21', 'outro:21:30']);
    expect(activeVideoSection(updated, ids(original), 15)).toBeUndefined();
    expect(activeVideoSection(updated, ids(original), 23)).toBeUndefined();
    expect(activeVideoSection(updated, ids(original), 4)?.kind).toBe('climax');
  });

  it('does not use inferred LRC tails, including enhanced LRC without a final marker', () => {
    for (const rows of [
      timeline('[00:01.00]First\n[00:20.00]Last'),
      timeline('[00:01.00]<00:01.00>First<00:02.00> word')
    ]) {
      expect(rows.every((row) => !row.reliableEnd)).toBe(true);
      expect(ids(buildVideoSections(30, rows, []))).toEqual(['other:0:30']);
    }
    expect(
      ids(buildVideoSections(30, timeline('[00:01.00]<00:01.00>First<00:03.00>'), []))
    ).toEqual(['other:0:3', 'outro:3:30']);
  });

  it('recognizes explicit lyric ends and applies the lyric offset to those boundaries', () => {
    const lyric = subtitleLinesToLyric([
      { from: 3, to: 5, content: 'first' },
      { from: 13, to: 17, content: 'last' }
    ]);
    const rows = buildLyricHoverTimeline(null, lyric.lrcArray, lyric.lrcTimeArray);
    expect(ids(buildVideoSections(22, rows, [], 1))).toEqual([
      'other:0:4',
      'interlude:4:12',
      'other:12:16',
      'outro:16:22'
    ]);
    expect(ids(buildVideoSections(12, timeline('[1000,2000](1000,1500,0)Voice'), []))).toEqual([
      'other:0:3',
      'outro:3:12'
    ]);
  });

  it('follows song time for an MV and restarts local clips for adjacent selections', () => {
    const first = { kind: 'climax' as const, start: 10, end: 15 };
    const next = { kind: 'interlude' as const, start: 15, end: 26 };
    const local = { source: 'local' as const, offset: 0 };
    expect(resolveSectionVideoClock(first, local, 13, 2, true)).toEqual({
      time: 1.999,
      playing: false
    });
    expect(resolveSectionVideoClock(next, local, 15, 2, true)).toEqual({ time: 0, playing: true });
    expect(resolveSectionVideoClock(next, local, 16, 2, false)).toEqual({
      time: 1,
      playing: false
    });
    expect(resolveSectionVideoClock(first, { source: 'mv', offset: -2 }, 12, 40, true)).toEqual({
      time: 10,
      playing: true
    });
    expect(
      resolveSectionVideoClock(first, { source: 'mv', offset: 32 }, 12, 40, true)
    ).toBeUndefined();
  });
});
