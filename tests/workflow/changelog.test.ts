import { describe, expect, it } from 'vitest';

import { parseChangelog, resolveWelcomeNotes } from '@/utils/changelog';

describe('parseChangelog', () => {
  it('parses title, description and remix icon from structured lines', () => {
    const body = [
      '# Zephyrus Music v1.4.3',
      '',
      '- 游离歌词样式 | 双星聚合又离散 | ri-ghost-smile-line',
      '- AI 歌词翻译 | 无现成翻译自动 AI 翻译 | ri-translate-2'
    ].join('\n');
    expect(parseChangelog(body)).toEqual([
      { title: '游离歌词样式', desc: '双星聚合又离散', icon: 'ri-ghost-smile-line' },
      { title: 'AI 歌词翻译', desc: '无现成翻译自动 AI 翻译', icon: 'ri-translate-2' }
    ]);
  });

  it('defaults the icon when missing or invalid and allows a bare title', () => {
    const items = parseChangelog(
      '- 纯标题\n- 缺图标 | 只有说明\n- 坏图标 | 说明 | not-an-icon\n* 星号 | 也支持'
    );
    expect(items.map((item) => item.icon)).toEqual([
      'ri-music-2-line',
      'ri-music-2-line',
      'ri-music-2-line',
      'ri-music-2-line'
    ]);
    expect(items[2]).toEqual({ title: '坏图标', desc: '说明', icon: 'ri-music-2-line' });
  });

  it('skips headings, comments and blank lines, and caps the list', () => {
    const body = [
      '## 要点',
      '<!-- 构建占位 -->',
      '- 一',
      '- 二',
      '- 三',
      '- 四',
      '- 五',
      '- 六'
    ].join('\n');
    const items = parseChangelog(body);
    expect(items).toHaveLength(5);
    expect(items.map((item) => item.title)).toEqual(['一', '二', '三', '四', '五']);
  });

  it('returns nothing without bullet lines', () => {
    expect(parseChangelog('')).toEqual([]);
    expect(parseChangelog('## 只有标题\n普通段落文本')).toEqual([]);
  });
});

describe('resolveWelcomeNotes', () => {
  it('prefers the notes injected at build time', () => {
    expect(resolveWelcomeNotes('  - 注入条目 ', '- 清单条目')).toBe('- 注入条目');
  });

  it('falls back to the remote manifest body without injected notes', () => {
    expect(resolveWelcomeNotes('', '- 清单条目')).toBe('- 清单条目');
    expect(resolveWelcomeNotes('   ', '- 清单条目')).toBe('- 清单条目');
    expect(resolveWelcomeNotes('', undefined)).toBe('');
  });
});
