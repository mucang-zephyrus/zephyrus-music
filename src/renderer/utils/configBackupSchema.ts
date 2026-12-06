import defaults from '@/config/defaultSettings.json';
import { createPlayerStyleConfig } from '@/config/playerStyleConfig';
import type { SpotifyTokens } from '@/services/spotifyAuth';
import type { PlatformAccount } from '@/store/modules/platformAccounts';
import { DEFAULT_LYRIC_CONFIG } from '@/types/lyric';
import { MOBILE_PLAYER_STYLE_KEYS } from '@/types/playerStyle';

import type { SectionVideoRule } from './sectionVideo';

export type Fields = Record<string, unknown>;
export const object = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
const text = (value: unknown, max = 4096): value is string => typeof value === 'string' && value.length <= max;
const number = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const stringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 2000 && value.every((item) => text(item));

const enums: Record<string, readonly string[]> = {
  playerStyle: [...MOBILE_PLAYER_STYLE_KEYS, 'classic'],
  manualTheme: ['light', 'dark'], theme: ['default', 'light', 'dark'],
  homeBackgroundMode: ['auto', 'solid', 'cover', 'image'], backgroundMode: ['solid', 'gradient', 'image', 'css'],
  mode: ['original', 'custom'], lyricAlignment: ['left', 'center', 'right'],
  lyricPunctuationMode: ['keep', 'remove', 'space'],
  lyricTranslationEngine: ['none', 'opencc'], translationEngine: ['none', 'opencc'],
  shareDefaultVideoRatio: ['16:9', '9:16', '3:4', '4:3'], shareDefaultVideoQuality: ['720p', '1080p'],
  widthMode: ['fit', 'fixed'], source: ['theme', 'custom', 'system', 'builtin', 'imported'],
  language: ['system', 'zh-CN', 'zh-Hant', 'en-US', 'ja-JP', 'ko-KR'],
  lyricSwipeDirection: ['left', 'right'], animationIntensity: ['soft', 'normal', 'power'],
  mobileLayout: ['default', 'ios', 'android'], shareDefaultPosterLayout: ['torn-paper', 'immersive'],
  dotShape: ['dot', 'grid'], dotClimax: ['auto', 'ripple', 'checker', 'radial'],
  cloudBackground: ['grid', 'mesh', 'cover', 'liquid', 'ether']
};

const ranges: Record<string, readonly [number, number]> = {
  animationSpeed: [0.1, 3], homeBackgroundBlur: [0, 40], homeBackgroundBrightness: [50, 150],
  fontSize: [8, 96], fontWeight: [100, 1000], lineHeight: [0.5, 5],
  scrollFontSize: [0, 96], scrollFontWeight: [100, 900], sizeSp: [9, 28], weight: [100, 900],
  impactDistress: [0, 100], impactLyricSaturation: [0, 200], impactLayoutSaturation: [0, 200],
  mixTransitionLevel: [0, 3], mixCrossfadeDuration: [2, 15]
};

// Walk only the application's known setting fields. Unknown and ill-typed values are ignored.
function pick(value: unknown, sample: Fields): Fields {
  const input = object(value);
  const result: Fields = {};
  for (const [key, expected] of Object.entries(sample)) {
    if (!Object.hasOwn(input, key)) continue;
    const field = input[key];
    if (Array.isArray(expected)) {
      if (stringList(field)) result[key] = field;
    } else if (expected && typeof expected === 'object') {
      const nested = pick(field, object(expected));
      if (Object.keys(nested).length) result[key] = nested;
    } else if (typeof expected === 'boolean' && typeof field === 'boolean') result[key] = field;
    else if (typeof expected === 'number' && number(field)) {
      const [min, max] = ranges[key] ?? [-1e6, 1e6];
      if (field >= min && field <= max && (key !== 'mixTransitionLevel' || Number.isInteger(field))) result[key] = field;
    }
    else if (typeof expected === 'string' && text(field) && (!enums[key] || enums[key].includes(field))) {
      result[key] = field;
    }
  }
  return result;
}

const {
  author: _author, authorUrl: _authorUrl, downloadPath: _downloadPath,
  lxMusicScripts: _lxMusicScripts, activeLxMusicApiId: _activeLxMusicApiId,
  customApiPlugin: _customApiPlugin, customApiPluginName: _customApiPluginName,
  platformCookies: _platformCookies, ...generalFields
} = defaults;
export const sanitizeGeneral = (value: unknown) => pick(value, generalFields);
const styleFields = Object.assign({}, ...MOBILE_PLAYER_STYLE_KEYS.map(createPlayerStyleConfig), {
  builtinFontId: '', customFontFamily: '', customFontAssetId: '', customFontName: '',
  effectCrt: false, effectLyricColor: false, effectWordDrop: false, effectKeyword: false, effectStaggered: false
});
export function sanitizePlayer(value: unknown) {
  const source = object(value);
  const player = pick(source, {
    ...DEFAULT_LYRIC_CONFIG,
    customCss: '',
    statusBarLyricConfig: {
      ...DEFAULT_LYRIC_CONFIG.statusBarLyricConfig,
      font: { ...DEFAULT_LYRIC_CONFIG.statusBarLyricConfig.font, id: '' }
    }
  });
  const styles = object(source.styleCustomConfig);
  const custom = Object.fromEntries(MOBILE_PLAYER_STYLE_KEYS.flatMap((key) => {
    const fields = pick(styles[key], styleFields);
    return Object.keys(fields).length ? [[key, fields]] : [];
  }));
  if (Object.keys(custom).length) player.styleCustomConfig = custom;
  return player;
}

const auxiliaryFields = {
  eqBypass: false, smartMixEnabled: false, gaplessPlayback: false,
  mixTransitionLevel: 1, mixCrossfadeDuration: 8, mixBpmPreAnalysis: false, adaptiveTransitions: true,
  lyricSourceOrder: [], 'lyric-smart-merge-disabled-v1': []
};
export const auxiliaryKeys = [...Object.keys(auxiliaryFields), 'eqSettings'];
export function sanitizeAuxiliary(value: unknown) {
  const result = pick(value, auxiliaryFields);
  const eq = object(value).eqSettings;
  if (eq && typeof eq === 'object' && !Array.isArray(eq)) {
    result.eqSettings = Object.fromEntries(Object.entries(eq).filter(([frequency, gain]) =>
      /^\d{2,5}$/.test(frequency) && number(gain) && Math.abs(gain) <= 24));
  }
  return result;
}

export function sanitizeRules(value: unknown): Record<string, SectionVideoRule> {
  const entries: [string, SectionVideoRule][] = [];
  for (const [key, raw] of Object.entries(object(value)).slice(0, 10000)) {
    const rule = object(raw);
    if (!/^[\w-]+:.+$/.test(key) || key.length > 512 || typeof rule.enabled !== 'boolean' ||
      (rule.source !== 'mv' && rule.source !== 'local') || !number(rule.offset) || Math.abs(rule.offset) > 600 ||
      !stringList(rule.sections)) continue;
    const sections = rule.sections.filter((id) => {
      if (!/^(climax|interlude|outro|other):\d+(?:\.\d{1,3})?:\d+(?:\.\d{1,3})?$/.test(id)) return false;
      const [, start, end] = id.split(':');
      return Number(end) > Number(start);
    });
    entries.push([key, {
      enabled: rule.enabled, source: rule.source, offset: rule.offset, sections: [...new Set(sections)],
      ...(rule.followClimax === true ? { followClimax: true } : {}),
      ...(text(rule.assetId, 150) && rule.assetId ? { assetId: rule.assetId } : {}),
      ...(text(rule.assetName, 512) ? { assetName: rule.assetName } : {})
    }]);
  }
  return Object.fromEntries(entries);
}

export function sanitizeAccounts(value: unknown): PlatformAccount[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).flatMap((raw) => {
    const { accountId, platform, userId, nickname, avatarUrl, vip, vipLabel, cookie, loginMethod, createdAt, updatedAt } = object(raw);
    if (!text(platform) || !['netease', 'qq', 'kugou', 'spotify', 'bilibili'].includes(platform) ||
      !text(accountId, 256) || !accountId.startsWith(`${platform}:`) || !text(userId, 256) ||
      !text(loginMethod) || !['qr', 'cookie', 'uid', 'oauth'].includes(loginMethod)) return [];
    const avatar = text(avatarUrl) && /^https?:\/\//i.test(avatarUrl) ? avatarUrl : '';
    return [{
      accountId, platform: platform as PlatformAccount['platform'], userId,
      nickname: text(nickname, 256) ? nickname : '', avatarUrl: avatar, vip: vip === true,
      vipLabel: text(vipLabel, 128) ? vipLabel : undefined,
      cookie: text(cookie, 65536) && !/[\r\n\0]/.test(cookie) ? cookie : '',
      loginMethod: loginMethod as PlatformAccount['loginMethod'],
      createdAt: number(createdAt) ? createdAt : 0, updatedAt: number(updatedAt) ? updatedAt : 0
    }];
  });
}

export function sanitizeSpotify(value: unknown): SpotifyTokens | undefined {
  const { accessToken, refreshToken, expiresAt, tokenType, scope } = object(value);
  if (text(accessToken) && accessToken && text(refreshToken) && refreshToken && number(expiresAt) && text(tokenType) && text(scope)) {
    return { accessToken, refreshToken, expiresAt, tokenType, scope };
  }
  return undefined;
}

export function mergeFields(current: Fields, patch: Fields): Fields {
  const next = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    next[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? mergeFields(object(current[key]), object(value))
      : value;
  }
  return next;
}

export async function commitBackupChanges(storage: Storage, changes: Map<string, string>, writeRules: () => Promise<void>) {
  const previous = new Map([...changes.keys()].map((key) => [key, storage.getItem(key)]));
  const written: string[] = [];
  try {
    for (const [key, value] of changes) {
      storage.setItem(key, value);
      written.push(key);
    }
    // IndexedDB commits the entire rule batch or rolls it back on abort.
    await writeRules();
  } catch (error) {
    // Remove new values first so rollback also works after a quota failure.
    for (const key of written) storage.removeItem(key);
    for (const key of written) {
      const value = previous.get(key);
      if (value != null) storage.setItem(key, value);
    }
    throw error;
  }
}
