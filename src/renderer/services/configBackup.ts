import { fetchBilibiliAccountData } from '@/api/bilibili';
import { getUserDetail } from '@/api/login';
import { accountSessionGateway, fetchPlatformAccountData } from '@/api/platformQrApi';
import { hasSectionVideoAsset,listSectionVideoRules, mergeSectionVideoRules } from '@/services/sectionVideoStorage';
import { refreshAccessToken } from '@/services/spotifyAuth';
import { type PlatformAccount,usePlatformAccountsStore } from '@/store/modules/platformAccounts';
import { musicAccountStorageKey, platformAccountStorageKey } from '@/utils/appVersion';
import { getStoredBackgroundImage } from '@/utils/backgroundImageStore';
import { decryptBackup, encryptBackup } from '@/utils/configBackupCrypto';
import {
  auxiliaryKeys, commitBackupChanges, type Fields,
mergeFields, object, sanitizeAccounts, sanitizeAuxiliary,
  sanitizeGeneral, sanitizePlayer, sanitizeRules, sanitizeSpotify} from '@/utils/configBackupSchema';
import { hasImportedStyleFont } from '@/utils/importedStyleFont';

const GENERAL = 'appSettings';
const PLAYER = 'music-full-config';
const ACCOUNTS = musicAccountStorageKey('platform-accounts-store');
const SPOTIFY = 'spotify-tokens';
const ACTIVE = musicAccountStorageKey('active-music-account');
const hasFields = (fields: Fields) => Object.keys(fields).length > 0;
const scoped = (account: PlatformAccount) => account.platform === 'qq' || account.platform === 'kugou';
const identity = (a: PlatformAccount) => a.userId ? `${a.platform}:${a.userId}` : a.accountId;
const label = (a: PlatformAccount) => `${a.platform} · ${a.nickname || a.userId || a.accountId}`;
function stored(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); }
  catch { return undefined; }
}
const imageTargets = (player: Fields) => [['player', player], ...Object.entries(object(player.styleCustomConfig))
  .map(([key, value]) => [key, object(value)])] as [string, Fields][];
async function fingerprint(value: unknown) {
  if (typeof value !== 'string' || !value) return '';
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
async function homeImage() {
  return await getStoredBackgroundImage().catch(() => '') || localStorage.getItem('home-background-image') || '';
}

export async function exportConfiguration() {
  const accounts = sanitizeAccounts(usePlatformAccountsStore().accounts);
  const rawGeneral = object(stored(GENERAL));
  const rawPlayer = object(stored(PLAYER));
  const general = sanitizeGeneral(rawGeneral);
  const player = sanitizePlayer(rawPlayer);
  const auxiliary = sanitizeAuxiliary(Object.fromEntries(auxiliaryKeys.map((key) => [key, stored(key)])));
  const images: Record<string, string> = {};
  if (general.homeBackgroundMode === 'image') images.home = await fingerprint(await homeImage());
  for (const [key, fields] of imageTargets(rawPlayer)) {
    if (fields.backgroundMode === 'image') images[key] = await fingerprint(fields.backgroundImage);
  }
  const spotifyAccount = accounts.find((account) => account.platform === 'spotify');
  return encryptBackup({
    general, player, auxiliary, images, accounts, gateway: accountSessionGateway(),
    activeAccountId: usePlatformAccountsStore().activeAccountId,
    spotify: spotifyAccount ? { accountId: spotifyAccount.accountId, tokens: sanitizeSpotify(stored(SPOTIFY)) } : undefined,
    rules: sanitizeRules(await listSectionVideoRules())
  });
}

export async function previewConfiguration(content: string, key: string) {
  const raw = object(await decryptBackup(content, key));
  if (!['general', 'player', 'auxiliary', 'images', 'accounts', 'rules'].every((field) => Object.hasOwn(raw, field)) ||
    !Array.isArray(raw.accounts) || ['general', 'player', 'auxiliary', 'images', 'rules'].some(
      (field) => object(raw[field]) !== raw[field]
    )) throw new Error('Invalid backup payload');
  return {
    general: sanitizeGeneral(raw.general), player: sanitizePlayer(raw.player), auxiliary: sanitizeAuxiliary(raw.auxiliary),
    images: object(raw.images), accounts: sanitizeAccounts(raw.accounts), rules: sanitizeRules(raw.rules),
    spotify: object(raw.spotify), activeAccountId: raw.activeAccountId, gateway: raw.gateway
  };
}
export type ConfigurationPreview = Awaited<ReturnType<typeof previewConfiguration>>;

async function restoreAssets(backup: ConfigurationPreview, current: Fields) {
  const missing: { kind: 'background' | 'font' | 'video'; name: string }[] = [];
  const general = structuredClone(backup.general);
  const player = structuredClone(backup.player);
  if (general.homeBackgroundMode === 'image' &&
    (!backup.images.home || backup.images.home !== await fingerprint(await homeImage()))) {
    general.homeBackgroundMode = 'auto';
    missing.push({ kind: 'background', name: '' });
  }
  const storedImages = new Map(imageTargets(current));
  for (const [style, fields] of imageTargets(player)) {
    const local = storedImages.get(style);
    if (fields.backgroundMode === 'image') {
      if (backup.images[style] && backup.images[style] === await fingerprint(local?.backgroundImage)) {
        fields.backgroundImage = local?.backgroundImage;
      } else {
        fields.useCustomBackground = false;
        missing.push({ kind: 'background', name: style === 'player' ? '' : style });
      }
    }
    if (!fields.customFontFamily) continue;
    const asset = fields.customFontAssetId;
    if (typeof asset === 'string' && asset && await hasImportedStyleFont(asset)) continue;
    if (!asset && local?.customFontFamily === fields.customFontFamily && local?.customFontData) continue;
    missing.push({ kind: 'font', name: String(fields.customFontName || style) });
    // Keep the imported font reference so the settings page can show which font to pick again.
    fields.customFontData = '';
  }
  const nativeFont = object(object(player.statusBarLyricConfig).font);
  if (nativeFont.source === 'imported' && (typeof nativeFont.id !== 'string' || !nativeFont.id ||
    !window.AndroidNative?.hasStatusBarLyricFont?.(nativeFont.id))) {
    missing.push({ kind: 'font', name: typeof nativeFont.id === 'string' ? nativeFont.id : '' });
    nativeFont.source = 'system';
    nativeFont.id = '';
  }
  for (const [key, rule] of Object.entries(backup.rules)) {
    if (rule.source === 'local' && rule.assetId && !await hasSectionVideoAsset(rule.assetId)) {
      missing.push({ kind: 'video', name: rule.assetName || key });
    }
  }
  return { missing, general, player };
}

async function verifyCookie(account: PlatformAccount) {
  if (account.platform === 'netease' && account.loginMethod === 'uid') return Boolean(account.userId);
  if (!account.cookie) return false;
  const result = await (async () => {
    switch (account.platform) {
      case 'netease': return (await getUserDetail(account.cookie)).data?.profile?.userId;
      case 'qq':
      case 'kugou': {
        const data = await fetchPlatformAccountData(account.platform, account.cookie);
        return data.profileError ? undefined : data.userInfo?.userId;
      }
      case 'bilibili': return (await fetchBilibiliAccountData(account.cookie))?.userInfo?.userId;
    }
  })().catch(() => undefined);
  return Boolean(result && (!account.userId || String(result) === account.userId));
}

async function restoreSpotify(backup: ConfigurationPreview, account: PlatformAccount) {
  if (backup.spotify.accountId !== account.accountId) return;
  let tokens = sanitizeSpotify(backup.spotify.tokens);
  if (!tokens) return;
  const fetchProfile = (token: string) => fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000)
  });
  const shouldRefresh = tokens.expiresAt <= Date.now() + 5 * 60_000;
  if (shouldRefresh) tokens = await refreshAccessToken(tokens.refreshToken);
  let response = await fetchProfile(tokens.accessToken);
  if (!shouldRefresh && response.status === 401) {
    tokens = await refreshAccessToken(tokens.refreshToken);
    response = await fetchProfile(tokens.accessToken);
  }
  if (response.ok && (await response.json()).id === account.userId) return tokens;
  return undefined;
}

export async function restoreConfiguration(backup: ConfigurationPreview) {
  const accountsStore = usePlatformAccountsStore();
  const current = object(stored(PLAYER));
  const { missing, general, player } = await restoreAssets(backup, current);
  const relogin: string[] = [];
  const changes = new Map<string, string>();
  const entries = [...new Map(backup.accounts.map((item) => [identity(item), item])).values()];
  const sameGateway = backup.gateway === accountSessionGateway();
  const verified = await Promise.all(entries.map(async (account) => {
    if (accountsStore.accounts.some((item) => identity(item) === identity(account) && item.cookie)) return {};
    if (account.platform === 'spotify') {
      if (sanitizeSpotify(stored(SPOTIFY))) return {};
      const tokens = await restoreSpotify(backup, account).catch(() => undefined);
      return { valid: Boolean(tokens), tokens };
    }
    return { valid: (!scoped(account) || sameGateway) && await verifyCookie(account) };
  }));
  // Snapshot current state after network requests so existing accounts and sessions still win.
  const existing = [...accountsStore.accounts];
  const merged = [...existing];
  const existingSpotify = sanitizeSpotify(stored(SPOTIFY));
  let spotifyRestored = false;
  let restoredSessionCount = 0;
  const eligible: PlatformAccount[] = [];
  entries.forEach((account, index) => {
    const match = existing.find((item) => identity(item) === identity(account));
    if (match?.cookie || (match && account.platform === 'netease' && match.loginMethod === 'uid') ||
      (match && account.platform === 'spotify' && existingSpotify)) return;
    const validation = verified[index];
    const valid = validation.valid && (account.platform !== 'spotify' || (!existingSpotify && !spotifyRestored));
    const restored = { ...account, accountId: match?.accountId || account.accountId, cookie: valid ? account.cookie : '' };
    if (valid) {
      eligible.push(restored);
      restoredSessionCount++;
      if (validation.tokens) {
        changes.set(SPOTIFY, JSON.stringify(validation.tokens));
        spotifyRestored = true;
      }
    } else relogin.push(label(account));
    const position = match ? merged.indexOf(match) : -1;
    if (position >= 0) merged[position] = restored;
    else if (!merged.some((item) => item.accountId === restored.accountId)) merged.push(restored);
  });
  const active = merged.find((a) => a.accountId === accountsStore.activeAccountId) ||
    eligible.find((a) => a.accountId === backup.activeAccountId) || eligible[0];
  if (entries.length) {
    changes.set(ACCOUNTS, JSON.stringify({ ...object(stored(ACCOUNTS)), accounts: merged,
      activeAccountId: active?.accountId || null, accountCache: accountsStore.accountCache }));
    if (active) {
      changes.set(ACTIVE, active.accountId);
      changes.set(musicAccountStorageKey('active-music-platform'), active.platform);
    }
    // Populate compatibility keys for newly recovered platforms without replacing another account's session.
    for (const a of [...(active ? [active] : []), ...eligible]) {
      if (!eligible.includes(a) || a.platform === 'spotify') continue;
      const cookieKey = platformAccountStorageKey('cookie', a.platform);
      if (changes.has(cookieKey) || localStorage.getItem(cookieKey)) continue;
      if (a.cookie) changes.set(cookieKey, a.cookie);
      changes.set(platformAccountStorageKey('user', a.platform), JSON.stringify(a));
      if (a.platform === 'netease' && !localStorage.getItem('token') && !changes.has('loginType')) {
        changes.set('user', JSON.stringify({ userId: Number(a.userId) || a.userId, nickname: a.nickname,
          avatarUrl: a.avatarUrl, vipType: a.vip ? 11 : 0 }));
        changes.set('loginType', a.loginMethod);
        if (a.cookie) changes.set('token', a.cookie);
      }
    }
  }
  for (const [key, patch] of [[GENERAL, general], [PLAYER, player]] as const) {
    if (hasFields(patch)) changes.set(key, JSON.stringify(mergeFields(object(stored(key)), patch)));
  }
  for (const [key, value] of Object.entries(backup.auxiliary)) {
    changes.set(key, JSON.stringify(key === 'eqSettings' ? mergeFields(object(stored(key)), object(value)) : value));
  }
  await commitBackupChanges(localStorage, changes, () =>
    hasFields(backup.rules) ? mergeSectionVideoRules(backup.rules) : Promise.resolve());
  return { missing, relogin, restoredSessionCount };
}
