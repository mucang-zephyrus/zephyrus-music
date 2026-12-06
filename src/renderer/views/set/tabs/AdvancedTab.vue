<template>
  <div>
    <setting-section :title="t('settings.sections.advanced')">
      <template v-if="expanded">
        <setting-item
          :title="t('settings.translationEngine')"
          :description="t('settings.translationEngine')"
        >
          <s-select
            v-model="setData.lyricTranslationEngine"
            :options="translationEngineOptions"
            width="w-40 max-md:w-full"
          />
        </setting-item>

        <setting-item :title="t('settings.basic.tokenManagement')">
          <template #description>
            <div class="text-sm text-gray-500 mb-2">
              {{ t('settings.basic.tokenStatus') }}:
              {{ currentToken ? t('settings.basic.tokenSet') : t('settings.basic.tokenNotSet') }}
            </div>
            <div v-if="currentToken" class="text-xs text-gray-400 mb-2 font-mono break-all">
              {{ currentToken.substring(0, 50) }}...
            </div>
          </template>
          <template #action>
            <div class="flex gap-2">
              <s-btn @click="showTokenModal = true">
                {{ currentToken ? t('settings.basic.modifyToken') : t('settings.basic.setToken') }}
              </s-btn>
              <s-btn v-if="currentToken" variant="danger" @click="clearToken">
                {{ t('settings.basic.clearToken') }}
              </s-btn>
            </div>
          </template>
        </setting-item>

        <setting-item mode="direct" :title="t('settings.basic.animation')">
          <template #description>
            <div class="flex items-center gap-2">
              <settings-capsule
                :model-value="!setData.noAnimate"
                :aria-label="t('settings.basic.animation')"
                @update:model-value="setData.noAnimate = !$event"
              />
              <span>{{ t('settings.basic.animationDesc') }}</span>
            </div>
          </template>
          <template #action>
            <div class="flex items-center gap-2">
              <span v-if="!isMobile" class="text-sm text-gray-400"
                >{{ setData.animationSpeed }}x</span
              >
              <div class="w-40 max-md:w-auto flex justify-end">
                <n-slider
                  v-if="!isMobile"
                  v-model:value="setData.animationSpeed"
                  :min="0.1"
                  :max="3"
                  :step="0.1"
                  :marks="animationSpeedMarks"
                  :disabled="setData.noAnimate"
                />
                <s-input
                  v-else
                  v-model="setData.animationSpeed"
                  type="number"
                  :min="0.1"
                  :max="3"
                  :step="0.1"
                  :disabled="setData.noAnimate"
                  width="w-[120px]"
                />
              </div>
            </div>
          </template>
        </setting-item>

        <!-- 解锁密钥 -->
        <setting-item title="解锁密钥">
          <template #description>
            <div v-if="unlockKeyValid" class="text-sm text-green-500 mb-1">
              <i class="ri-shield-check-line mr-1"></i>VIP 歌曲已解锁
            </div>
            <div v-else class="text-sm text-gray-500 mb-1">输入口令解锁 VIP 歌曲播放</div>
            <div v-if="!unlockKeyValid" class="flex gap-2 items-start">
              <s-input v-model="unlockKeyInput" placeholder="输入口令..." width="flex-1" />
              <s-btn
                variant="primary"
                :disabled="!unlockKeyInput.trim() || unlockKeyVerifying"
                @click="activateUnlockKey"
              >
                <i v-if="unlockKeyVerifying" class="ri-loader-4-line animate-spin mr-1"></i>
                {{ unlockKeyVerifying ? '验证中...' : '验证' }}
              </s-btn>
            </div>
            <div v-if="unlockKeyError" class="text-xs text-red-400 mt-1">{{ unlockKeyError }}</div>
          </template>
          <template #action>
            <s-btn v-if="unlockKeyValid" variant="danger" @click="removeUnlockKey">
              移除口令
            </s-btn>
          </template>
        </setting-item>

        <cookie-settings-modal
          v-model:show="showTokenModal"
          :initial-value="currentToken"
          @save="handleTokenSave"
        />
      </template>

      <button v-else type="button" class="advanced-toggle" @click="expanded = true">
        <i class="ri-settings-4-line"></i>
        <span>显示进阶选项（动画、口令解锁、Cookie 等）</span>
        <i class="ri-arrow-down-s-line"></i>
      </button>
    </setting-section>
  </div>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { getUserDetail } from '@/api/login';
import { clearUnlockKey, getUnlockKey, saveUnlockKey, verifyUnlockKey } from '@/api/unlockKey';
import CookieSettingsModal from '@/components/settings/CookieSettingsModal.vue';
import SettingsCapsule from '@/components/settings/SettingsCapsule.vue';
import { useUserStore } from '@/store/modules/user';
import { isMobile } from '@/utils';

import { SETTINGS_DATA_KEY, SETTINGS_MESSAGE_KEY } from '../keys';
import SBtn from '../SBtn.vue';
import SettingItem from '../SettingItem.vue';
import SettingSection from '../SettingSection.vue';
import SInput from '../SInput.vue';
import SSelect from '../SSelect.vue';

const { t } = useI18n();
const userStore = useUserStore();
const setData = inject(SETTINGS_DATA_KEY)!;
const message = inject(SETTINGS_MESSAGE_KEY)!;

const expanded = ref(false);

const translationEngineOptions = computed(() => [
  { label: t('settings.translationEngineOptions.none'), value: 'none' },
  { label: t('settings.translationEngineOptions.opencc'), value: 'opencc' }
]);

const animationSpeedMarks = computed(() => ({
  0.1: t('settings.basic.animationSpeed.slow'),
  1: t('settings.basic.animationSpeed.normal'),
  3: t('settings.basic.animationSpeed.fast')
}));

const showTokenModal = ref(false);
const currentToken = ref(localStorage.getItem('token') || '');

const handleTokenSave = async (token: string) => {
  try {
    const originalToken = localStorage.getItem('token');
    localStorage.setItem('token', token);

    const user = await getUserDetail();
    if (user.data && user.data.profile) {
      userStore.setUser(user.data.profile);
      currentToken.value = token;
      message.success(t('settings.cookie.message.saveSuccess'));
      setTimeout(() => window.location.reload(), 1000);
    } else {
      if (originalToken) localStorage.setItem('token', originalToken);
      else localStorage.removeItem('token');
      message.error(t('settings.cookie.message.saveError'));
    }
  } catch {
    const originalToken = localStorage.getItem('token');
    if (originalToken) localStorage.setItem('token', originalToken);
    else localStorage.removeItem('token');
    message.error(t('settings.cookie.message.saveError'));
  }
};

const clearToken = () => {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  currentToken.value = '';
  userStore.user = null;
  message.success(t('settings.basic.clearToken') + '成功');
  setTimeout(() => window.location.reload(), 1000);
};

watch(
  () => localStorage.getItem('token'),
  (newToken) => {
    currentToken.value = newToken || '';
  },
  { immediate: true }
);

// ==================== 解锁密钥 ====================
const unlockKeyInput = ref('');
const unlockKeyVerifying = ref(false);
const unlockKeyValid = ref(false);
const unlockKeyError = ref('');

async function activateUnlockKey() {
  const token = unlockKeyInput.value.trim();
  if (!token) return;
  unlockKeyVerifying.value = true;
  unlockKeyError.value = '';
  try {
    const result = await verifyUnlockKey(token);
    if (result.valid) {
      saveUnlockKey(token);
      unlockKeyValid.value = true;
      unlockKeyInput.value = '';
      message.success('VIP 歌曲已解锁');
    } else {
      unlockKeyError.value = result.message || '口令无效';
    }
  } catch {
    unlockKeyError.value = '网络错误，请稍后重试';
  } finally {
    unlockKeyVerifying.value = false;
  }
}

function removeUnlockKey() {
  clearUnlockKey();
  unlockKeyValid.value = false;
  message.success('口令已移除');
}

onMounted(() => {
  // 初始化解锁密钥状态
  if (getUnlockKey()) {
    unlockKeyValid.value = true;
  }
});
</script>

<style scoped>
.advanced-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 12px 4px;
  border: 0;
  background: transparent;
  color: var(--m-text-muted, #9a9590);
  font-size: 13px;
  cursor: pointer;
}

.advanced-toggle span {
  flex: 1;
  text-align: left;
}
</style>
