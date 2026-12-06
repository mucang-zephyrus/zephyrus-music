import { describe, expect, it } from 'vitest';

import { resolvePlayerStyleConfig } from '@/config/playerStyleConfig';
import type { TtmlLine, TtmlLyric } from '@/services/ttmlParser';
import type { ILyricText } from '@/types/music';
import {
  normalizeCreditConfig,
  projectCreditLyrics,
  projectCreditTtml
} from '@/utils/lyricCredits';
import { projectLyricText } from '@/utils/lyricTextDisplay';

describe('general lyric text display', () => {
  it('defaults to leaving the source untouched', () => {
    const config = normalizeCreditConfig();
    const lines: ILyricText[] = [{ text: 'Hi, (there)!', trText: '' }];
    expect(config.lyricPunctuationMode).toBe('keep');
    expect(config.removeLyricParentheticals).toBe(false);
    expect(projectCreditLyrics(lines, config)).toBe(lines);
  });

  it.each([
    ['keep', '你好，world?!\n再见… 👋'],
    ['remove', '你好world\n再见 👋'],
    ['space', '你好 world\n再见 👋']
  ] as const)('handles full- and half-width punctuation in %s mode', (mode, expected) => {
    expect(
      projectLyricText(
        '你好，world?!\n再见… 👋',
        normalizeCreditConfig({
          lyricPunctuationMode: mode
        })
      )
    ).toBe(expected);
  });

  it('removes nested and mixed-width brackets before punctuation, but preserves unmatched text', () => {
    const config = normalizeCreditConfig({ removeLyricParentheticals: true });
    expect(projectLyricText('一（和声 [嵌套]）二【重复】三 (没闭合 [伴唱]\n四', config)).toBe(
      '一二三 (没闭合\n四'
    );
    expect(
      projectLyricText('A（删除 [nested]）— B (再删）！', {
        ...config,
        lyricPunctuationMode: 'space'
      })
    ).toBe('A B');
  });

  it('processes provider words across boundaries without changing surviving timings or source', () => {
    const config = normalizeCreditConfig({
      lyricPunctuationMode: 'space',
      removeLyricParentheticals: true
    });
    const source: ILyricText = {
      text: 'Hello，（合唱）world!',
      trText: '你，好！',
      romaText: 'ni,hao!',
      startTime: 500,
      duration: 2500,
      hasWordByWord: true,
      words: ['Hello', '，', '（合', '唱）', 'world!'].map((text, i) => ({
        text,
        startTime: 500 + i * 500,
        duration: 500
      }))
    };
    const blank: ILyricText = { text: '（…）', trText: '', startTime: 3000 };
    const result = projectCreditLyrics([source, blank], config);
    expect(result[0]).toMatchObject({
      text: 'Hello world',
      trText: '你 好',
      romaText: 'ni hao',
      startTime: 500,
      duration: 2500,
      hasWordByWord: true,
      words: [
        { text: 'Hello', startTime: 500, duration: 500, space: true },
        { text: 'world', startTime: 2500, duration: 500, space: false }
      ]
    });
    expect(result[1]).toMatchObject({ text: '', startTime: 3000 });
    expect(source.words?.[2].text).toBe('（合');
    expect(
      projectCreditLyrics([{ text: '作词：合唱', trText: '' }, source], {
        ...config,
        hideIntroOutroCredits: true
      })[0].creditHidden
    ).toBe(true);
  });

  it('processes TTML translations, romanizations and backing vocals on the display copy', () => {
    const line: TtmlLine = {
      text: '言[重复]语。',
      begin: 0,
      end: 4,
      isBackground: false,
      words: ['言', '[重', '复]', '语。'].map((text, i) => ({ text, begin: i, end: i + 1 })),
      translations: [{ text: 'Say, (again) it!', role: 'translation' }],
      romanizations: [{ text: 'yan,yu', role: 'roman' }],
      background: [
        {
          text: 'Ah—ha!',
          begin: 2,
          end: 4,
          words: [
            { text: 'Ah', begin: 2, end: 3 },
            { text: '—', begin: 3, end: 3.2 },
            { text: 'ha!', begin: 3.2, end: 4 }
          ],
          translations: [],
          romanizations: []
        }
      ]
    };
    const source: TtmlLyric = {
      duration: 8,
      lines: [line, { ...line, begin: 4, end: 8, background: [] }],
      timingMode: 'word',
      parts: [],
      meta: {},
      agents: []
    };
    const config = normalizeCreditConfig({
      lyricPunctuationMode: 'space',
      removeLyricParentheticals: true
    });
    const result = projectCreditTtml(source, config)!;
    expect(result.lines[0]).toMatchObject({
      text: '言语',
      begin: 0,
      end: 4,
      creditOriginalIndex: 0,
      words: [
        { text: '言', begin: 0, end: 1 },
        { text: '语', begin: 3, end: 4 }
      ],
      translations: [{ text: 'Say it' }],
      romanizations: [{ text: 'yan yu' }],
      background: [
        {
          text: 'Ah ha',
          creditOriginalIndex: 1,
          words: [
            { text: 'Ah ', begin: 2, end: 3 },
            { text: 'ha', begin: 3.2, end: 4 }
          ]
        }
      ]
    });
    expect(result.lines[1].creditOriginalIndex).toBe(2);
    expect(source.lines[0].background[0].words[1].text).toBe('—');
  });
});

describe('player style font selection', () => {
  it.each(['smoke', 'starChart'] as const)(
    'uses the imported font instead of the %s builtin default',
    (style) => {
      expect(
        resolvePlayerStyleConfig(style, {
          mode: 'custom',
          customFontFamily: 'Imported',
          customFontAssetId: 'Imported'
        })
      ).toMatchObject({ builtinFontId: '', customFontAssetId: 'Imported' });
      expect(
        resolvePlayerStyleConfig(style, {
          mode: 'custom',
          customFontFamily: 'Legacy',
          customFontData: 'data:font/woff2;base64,abc'
        })
      ).toMatchObject({ builtinFontId: '', customFontFamily: 'Legacy' });
      expect(resolvePlayerStyleConfig(style, { mode: 'custom' }).builtinFontId).toBeTruthy();
    }
  );
});
