import { webcrypto } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { previewConfiguration, restoreConfiguration } from '@/services/configBackup';
import type { PlatformAccount } from '@/store/modules/platformAccounts';
import { encryptBackup } from '@/utils/configBackupCrypto';

const fixture = vi.hoisted(() => ({
  store: {
    accounts: [] as PlatformAccount[],
    activeAccountId: null as string | null,
    accountCache: {}
  },
  verifyGateway: vi.fn(),
  verifyNetease: vi.fn(),
  hasVideo: vi.fn(),
  writeRules: vi.fn(),
  refreshSpotify: vi.fn(),
  fetch: vi.fn()
}));

vi.mock('@/store/modules/platformAccounts', () => ({
  usePlatformAccountsStore: () => fixture.store
}));
vi.mock('@/utils/appVersion', () => ({
  musicAccountStorageKey: (key: string) => key,
  platformAccountStorageKey: (kind: string, platform: string) => `platform-${kind}-${platform}`
}));
vi.mock('@/api/login', () => ({ getUserDetail: fixture.verifyNetease }));
vi.mock('@/api/platformQrApi', () => ({
  accountSessionGateway: () => 'https://device.invalid/gateway/',
  fetchPlatformAccountData: fixture.verifyGateway
}));
vi.mock('@/api/bilibili', () => ({ fetchBilibiliAccountData: vi.fn() }));
vi.mock('@/services/spotifyAuth', () => ({ refreshAccessToken: fixture.refreshSpotify }));
vi.mock('@/services/sectionVideoStorage', () => ({
  listSectionVideoRules: vi.fn(),
  mergeSectionVideoRules: fixture.writeRules,
  hasSectionVideoAsset: fixture.hasVideo
}));
vi.mock('@/utils/backgroundImageStore', () => ({ getStoredBackgroundImage: async () => '' }));
vi.mock('@/utils/importedStyleFont', () => ({ hasImportedStyleFont: async () => false }));

function account(
  platform: PlatformAccount['platform'],
  userId: string,
  cookie = ''
): PlatformAccount {
  return {
    accountId: `${platform}:${userId}`,
    platform,
    userId,
    cookie,
    loginMethod: platform === 'spotify' ? 'oauth' : 'cookie',
    nickname: userId,
    avatarUrl: '',
    vip: false,
    createdAt: 0,
    updatedAt: 0
  };
}

async function preview(payload: Record<string, unknown>) {
  const backup = await encryptBackup({
    general: {},
    player: {},
    auxiliary: {},
    images: {},
    accounts: [],
    rules: {},
    ...payload
  });
  return previewConfiguration(backup.content, backup.recoveryKey);
}

function restoredAccounts(): PlatformAccount[] {
  return JSON.parse(localStorage.getItem('platform-accounts-store') || '{}').accounts;
}

describe('restoring accounts and media references from an encrypted archive', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('crypto', webcrypto);
    vi.stubGlobal('fetch', fixture.fetch);
    fixture.store.accounts = [];
    fixture.store.activeAccountId = null;
    localStorage.clear();
  });

  it('keeps the existing account session and restores a new account on the same gateway', async () => {
    const existing = { ...account('qq', 'existing', 'device-session'), accountId: 'qq:device-id' };
    fixture.store.accounts = [existing];
    fixture.store.activeAccountId = existing.accountId;
    fixture.verifyGateway.mockResolvedValue({ userInfo: { userId: 'new' } });
    const incoming = account('qq', 'new', 'recoverable-session');
    const backup = await preview({
      accounts: [account('qq', 'existing', 'archived-session'), incoming],
      gateway: 'https://device.invalid/gateway/'
    });

    const result = await restoreConfiguration(backup);

    expect(result).toMatchObject({ restoredSessionCount: 1, relogin: [] });
    expect(fixture.verifyGateway).toHaveBeenCalledExactlyOnceWith('qq', incoming.cookie);
    expect(restoredAccounts()).toEqual([existing, incoming]);
    expect(localStorage.getItem('active-music-account')).toBe(existing.accountId);
  });

  it('reports expired and cross-gateway accounts while restoring settings and missing media references', async () => {
    fixture.verifyNetease.mockRejectedValue(new Error('Expired'));
    fixture.hasVideo.mockResolvedValue(false);
    const backup = await preview({
      accounts: [
        account('qq', 'qq-account', 'qq-session'),
        account('kugou', 'kg-account', 'kg-session'),
        account('netease', 'expired', 'old-session')
      ],
      gateway: 'https://other.invalid/gateway/',
      general: { homeBackgroundMode: 'image', autoTheme: true },
      player: {
        styleCustomConfig: {
          impact: {
            customFontFamily: 'MyFont',
            customFontAssetId: 'font-missing',
            customFontName: 'My Font'
          }
        }
      },
      rules: {
        'netease:42': {
          enabled: true,
          source: 'local',
          offset: 0,
          sections: ['outro:20:30'],
          assetId: 'missing-video',
          assetName: 'clip.mp4'
        }
      }
    });

    const result = await restoreConfiguration(backup);

    expect(result.relogin).toEqual(['qq · qq-account', 'kugou · kg-account', 'netease · expired']);
    expect(result.missing).toEqual([
      { kind: 'background', name: '' },
      { kind: 'font', name: 'My Font' },
      { kind: 'video', name: 'clip.mp4' }
    ]);
    expect(fixture.verifyGateway).not.toHaveBeenCalled();
    expect(fixture.verifyNetease).toHaveBeenCalledExactlyOnceWith('old-session');
    expect(restoredAccounts().every(({ cookie }) => !cookie)).toBe(true);
    expect(JSON.parse(localStorage.getItem('appSettings') || '{}')).toEqual({
      homeBackgroundMode: 'auto',
      autoTheme: true
    });
    expect(fixture.writeRules).toHaveBeenCalledExactlyOnceWith(backup.rules);
  });

  it('uses the Spotify refresh flow if a restored access token has been revoked', async () => {
    const initial = {
      accessToken: 'revoked',
      refreshToken: 'renewable',
      expiresAt: Date.now() + 3_600_000,
      tokenType: 'Bearer',
      scope: ''
    };
    const renewed = { ...initial, accessToken: 'renewed' };
    fixture.fetch
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ id: 'spotify-user' }));
    fixture.refreshSpotify.mockResolvedValue(renewed);
    const backup = await preview({
      accounts: [account('spotify', 'spotify-user')],
      spotify: { accountId: 'spotify:spotify-user', tokens: initial }
    });

    expect(await restoreConfiguration(backup)).toMatchObject({
      restoredSessionCount: 1,
      relogin: []
    });
    expect(fixture.refreshSpotify).toHaveBeenCalledExactlyOnceWith('renewable');
    expect(JSON.parse(localStorage.getItem('spotify-tokens') || '{}')).toEqual(renewed);
  });
});
