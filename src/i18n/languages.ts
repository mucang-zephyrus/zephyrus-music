// 语言配置文件 - 集中管理语言相关的配置

// 语言显示名称映射
export const LANGUAGE_DISPLAY_NAMES: Record<string, string> = {
  'zh-CN': '简体中文',
  'zh-Hant': '繁體中文',
  'en-US': 'English',
  'ja-JP': '日本語',
  'ko-KR': '한국어'
};

// 默认语言
export const DEFAULT_LANGUAGE = 'zh-CN';

// 回退语言
export const FALLBACK_LANGUAGE = 'en-US';

export const SYSTEM_LANGUAGE = 'system';

export function resolveInterfaceLanguage(preference: string, systemLanguages: readonly string[]) {
  if (Object.prototype.hasOwnProperty.call(LANGUAGE_DISPLAY_NAMES, preference)) return preference;
  for (const tag of systemLanguages) {
    const [language, ...subtags] = tag.toLowerCase().split('-');
    if (language === 'zh') {
      if (subtags.includes('hans')) return 'zh-CN';
      if (subtags.some((part) => ['hant', 'tw', 'hk', 'mo'].includes(part))) return 'zh-Hant';
      return 'zh-CN';
    }
    if (language === 'en') return 'en-US';
    if (language === 'ja') return 'ja-JP';
    if (language === 'ko') return 'ko-KR';
  }
  return FALLBACK_LANGUAGE;
}

// 语言排序优先级（用于在UI中的显示顺序）
export const LANGUAGE_PRIORITY: Record<string, number> = {
  'zh-CN': 1,
  'zh-Hant': 2,
  'en-US': 3,
  'ja-JP': 4,
  'ko-KR': 5
};
