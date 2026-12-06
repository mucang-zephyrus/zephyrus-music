import { usePlatformAccountsStore } from '@/store/modules/platformAccounts';
import type { TrialPlatform } from '@/utils/trialPlayback';

export function hasNeteasePlaybackCredentials() {
  return /(?:^|;\s*)MUSIC_U\s*=\s*[^;\s]+/.test(localStorage.getItem('token') || '');
}

export function hasTrialPlatformCredentials(platform: TrialPlatform) {
  // Use the same credential source as the corresponding playback request.
  if (platform === 'netease') {
    return hasNeteasePlaybackCredentials();
  }
  const account = usePlatformAccountsStore().accountsForPlatform(platform)[0];
  return Boolean(account?.cookie.trim());
}
