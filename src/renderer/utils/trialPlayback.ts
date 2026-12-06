export type TrialPlatform = 'netease' | 'qq' | 'kugou';

export function isTrialPlatform(value: unknown): value is TrialPlatform {
  return value === 'netease' || value === 'qq' || value === 'kugou';
}

export interface TrialPlaybackSource {
  url: string;
  platform: TrialPlatform;
  evidence: 'platform-preview' | 'check-duration';
  requestedAnonymously: boolean;
}

export function shouldRefreshTrialSource(
  source: TrialPlaybackSource | undefined,
  currentUrl: string | null | undefined,
  hasCredentials: (platform: TrialPlatform) => boolean
) {
  return Boolean(
    source?.requestedAnonymously && source.url === currentUrl && hasCredentials(source.platform)
  );
}

export function isThirtySecondTrial(
  source: TrialPlaybackSource | undefined,
  currentUrl: string | null | undefined,
  durationSec: number,
  originalDurationMs = 0
) {
  if (!source || source.url !== currentUrl || !(durationSec >= 28 && durationSec <= 32)) {
    return false;
  }
  // QQ and Kugou supply a URL but no preview flag. Only use duration with a clearly longer original.
  return (
    source.evidence === 'platform-preview' ||
    ((source.platform === 'qq' || source.platform === 'kugou') && originalDurationMs >= 60000)
  );
}
