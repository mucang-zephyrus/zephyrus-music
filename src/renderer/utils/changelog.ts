/**
 * 发布说明结构化条目（持久契约）：`- 标题 | 说明 | ri-图标名`，说明与图标可省略。
 * 更新卡的「更新提示」读更新清单 body，「更新完成欢迎」读构建期注入的当前版本说明，
 * 两者共用同一解析规则（否则卡片退化为整段文字或空列表）。
 */
export interface ChangelogItem {
  title: string;
  desc: string;
  icon: string;
}

const CHANGELOG_LIMIT = 5;
const DEFAULT_ICON = 'ri-music-2-line';

export function parseChangelog(body: string): ChangelogItem[] {
  const items: ChangelogItem[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!/^\*\s|^- /.test(line)) continue;
    const text = line.replace(/^[-*]\s*/, '').trim();
    if (!text || text.startsWith('<!--')) continue;
    const parts = text.split(/\s*[|｜]\s*/);
    const title = parts[0]?.trim();
    if (!title) continue;
    const icon = parts[2]?.trim();
    items.push({
      title,
      desc: parts[1]?.trim() || '',
      icon: icon && /^ri-[a-z0-9-]+$/i.test(icon) ? icon : DEFAULT_ICON
    });
    if (items.length >= CHANGELOG_LIMIT) break;
  }
  return items;
}

/**
 * 欢迎卡（更新完成）时应用已是最新版，更新检查不会给出 body；
 * 说明取构建期注入的当前版本发布说明，缺失时回退更新清单 body。
 */
export function resolveWelcomeNotes(injectedNotes: string, remoteBody?: string): string {
  return injectedNotes.trim() || remoteBody || '';
}
