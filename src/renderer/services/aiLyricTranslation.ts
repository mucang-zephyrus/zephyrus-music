import { computed, type ComputedRef, reactive, readonly, ref, shallowRef, watch } from 'vue';

import { DEFAULT_LYRIC_CONFIG } from '@/types/lyric';
import { IS_TEST_BUILD, IS_WEB_TEST_SITE, testGatewayForOrigin } from '@/utils/appVersion';

type LyricOption = 'showTranslation' | 'showRomanization';
type AiStatus = 'idle' | 'loading' | 'ready' | 'error';

type TranslationRequest = {
  key: string;
  language: string;
  lines: string[];
};

const CONFIG_KEY = 'music-full-config';
const CONFIG_EVENT = 'music-full-config-updated';
// v2：鸣谢文案与动画改版后重新弹一次，让老用户也能看到新样式
const THANKS_KEY = 'zephyrus:lyric-page-ai-thanks-shown:v2';
const THANKS_DURATION = 2200;
const CACHE_LIMIT = 30;
const optionKeys = ['showTranslation', 'showRomanization'] as const;
const options = reactive({
  showTranslation: DEFAULT_LYRIC_CONFIG.showTranslation,
  showRomanization: DEFAULT_LYRIC_CONFIG.showRomanization
});
const status = ref<AiStatus>('idle');
const thanksVisible = ref(false);
const cache = new Map<string, string[]>();
const inFlight = new Map<string, Promise<string[]>>();
let activeOwner: symbol | null = null;
let hasShownThanks = false;

export const aiLyricTranslationEnabled = IS_TEST_BUILD || IS_WEB_TEST_SITE;
export const lyricOptions = readonly(options);
export const aiTranslationStatus = readonly(status);
export const aiThanksVisible = readonly(thanksVisible);

function readConfig(): Record<string, unknown> {
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

function syncOptions() {
  const config = readConfig();
  for (const key of optionKeys) {
    const value = config[key];
    options[key] = typeof value === 'boolean' ? value : DEFAULT_LYRIC_CONFIG[key];
  }
}

if (typeof window !== 'undefined') {
  syncOptions();
  window.addEventListener(CONFIG_EVENT, syncOptions);
  window.addEventListener('storage', (event) => {
    if (event.key === CONFIG_KEY || event.key === null) syncOptions();
  });
}

export function setLyricOption(key: LyricOption, value: boolean) {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({ ...readConfig(), [key]: value }));
    window.dispatchEvent(new Event(CONFIG_EVENT));
  } catch {
    options[key] = value;
  }
}

export function showLyricPageAiThanks() {
  if (!aiLyricTranslationEnabled || hasShownThanks) return;
  hasShownThanks = true;
  try {
    if (localStorage.getItem(THANKS_KEY)) return;
    localStorage.setItem(THANKS_KEY, '1');
  } catch {
    // Keep the acknowledgement once per session when storage is unavailable.
  }
  thanksVisible.value = true;
  setTimeout(() => {
    thanksVisible.value = false;
  }, THANKS_DURATION);
}

async function fetchTranslations({ language, lines }: TranslationRequest): Promise<string[]> {
  const gateway = testGatewayForOrigin(window.location.origin);
  const response = await fetch(`${gateway}platform/lyrics/translate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    body: JSON.stringify({ language, lines })
  });
  if (!response.ok) throw new Error('Lyric translation unavailable');
  const { translations } = await response.json();
  if (
    !Array.isArray(translations) ||
    translations.length !== lines.length ||
    !translations.every((line) => typeof line === 'string')
  ) {
    throw new Error('Invalid lyric translation');
  }
  return translations;
}

function requestTranslations(request: TranslationRequest) {
  const existing = inFlight.get(request.key);
  if (existing) return existing;

  const pending = fetchTranslations(request)
    .then((translations) => {
      cache.set(request.key, translations);
      if (cache.size > CACHE_LIMIT) {
        const oldest = cache.keys().next();
        if (!oldest.done) cache.delete(oldest.value);
      }
      return translations;
    })
    .finally(() => inFlight.delete(request.key));
  inFlight.set(request.key, pending);
  return pending;
}

export function useAiLyricTranslation(request: ComputedRef<TranslationRequest | null>) {
  const owner = Symbol('ai-lyric-view');
  const result = shallowRef<{ key: string; translations: string[] } | null>(null);

  watch(
    () => request.value?.key,
    (key, _, onCleanup) => {
      const current = request.value;
      if (!key || !current) return;
      activeOwner = owner;
      let stale = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      onCleanup(() => {
        stale = true;
        clearTimeout(timer);
        if (activeOwner === owner) {
          activeOwner = null;
          status.value = 'idle';
        }
      });

      const update = (translations: string[]) => {
        if (stale) return;
        result.value = { key, translations };
        if (activeOwner === owner) status.value = translations.some(Boolean) ? 'ready' : 'idle';
      };
      const cached = cache.get(key);
      if (cached) {
        update(cached);
        return;
      }

      const startRequest = () => {
        if (activeOwner === owner) status.value = 'loading';
        void requestTranslations(current).then(update, () => {
          if (!stale && activeOwner === owner) status.value = 'error';
        });
      };
      // A track or lyric source can change while its lyric projection settles.
      if (inFlight.has(key)) startRequest();
      else timer = setTimeout(startRequest, 450);
    },
    { immediate: true }
  );

  return computed(() =>
    result.value?.key === request.value?.key ? result.value?.translations : undefined
  );
}
