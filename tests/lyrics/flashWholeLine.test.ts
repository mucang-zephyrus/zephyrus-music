import { describe, expect, it } from 'vitest';

import { buildFlashTimeline } from '../../src/renderer/utils/flashLyrics';

// 分词器桩：按给定词表切分并带词性
const stubSegmenter =
  (words: [string, string][]) =>
  (text: string): { word: string; tag: string }[] => {
    const parts: { word: string; tag: string }[] = [];
    let rest = text;
    let offset = 0;
    for (const [word, tag] of words) {
      const at = rest.indexOf(word);
      if (at === -1) continue;
      if (at > 0) parts.push({ word: rest.slice(0, at), tag: 'x' });
      parts.push({ word, tag });
      rest = rest.slice(at + word.length);
      offset += at + word.length;
    }
    if (rest) parts.push({ word: rest, tag: 'x' });
    void offset;
    return parts;
  };

describe('flash timeline wordTimed flag', () => {
  it('marks word-timed lines when a valid word timeline exists', () => {
    const timeline = buildFlashTimeline(
      [
        {
          text: '悲伤的离开',
          begin: 10,
          end: 14,
          reliableEnd: true,
          words: [
            { text: '悲伤', begin: 10, end: 11.4 },
            { text: '的离开', begin: 11.4, end: 13.6 }
          ]
        }
      ],
      'k1',
      stubSegmenter([
        ['悲伤', 'a'],
        ['离开', 'v']
      ])
    );

    expect(timeline.lines).toHaveLength(1);
    expect(timeline.lines[0].wordTimed).toBe(true);
    // 逐字：特殊词（情绪词→blue）按词区间独立存在
    expect(timeline.lines[0].cues.length).toBeGreaterThan(1);
    expect(timeline.lines[0].cues[0].tone).toBe('blue');
    expect(timeline.lines[0].cues[0].begin).toBe(10);
    // 主行 cue 汇总也包含该词
    expect(timeline.mainCues.some((cue) => cue.tone === 'blue')).toBe(true);
  });

  it('degrades to a single untimed cue when no word timing exists', () => {
    const timeline = buildFlashTimeline(
      [{ text: '正文一句', begin: 5, end: 9, reliableEnd: true }],
      'k2'
    );

    expect(timeline.lines).toHaveLength(1);
    expect(timeline.lines[0].wordTimed).toBe(false);
    expect(timeline.lines[0].cues).toHaveLength(1);
    expect(timeline.lines[0].cues[0].text).toBe('正文一句');
    // 非逐字行没有词级相位动画依据：cue 仍可能被赋予 tone，但整行只有一个
    expect(timeline.lines[0].cues[0].begin).toBe(5);
  });

  it('keeps auxiliary lines flagged by their own timing', () => {
    const timeline = buildFlashTimeline(
      [
        { text: '主唱一行', begin: 10, end: 14, reliableEnd: true },
        {
          text: '和声一行',
          begin: 10,
          end: 13,
          background: true,
          words: [{ text: '和声一行', begin: 10, end: 12 }]
        }
      ],
      'k3'
    );

    const main = timeline.lines.find((line) => !line.auxiliary);
    const aux = timeline.lines.find((line) => line.auxiliary);
    expect(main?.wordTimed).toBe(false);
    expect(aux?.wordTimed).toBe(true);
  });
});
