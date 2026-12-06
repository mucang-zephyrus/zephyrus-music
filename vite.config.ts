import { existsSync, readFileSync } from 'node:fs';

import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';
import AutoImport from 'unplugin-auto-import/vite';
import { NaiveUiResolver } from 'unplugin-vue-components/resolvers';
import Components from 'unplugin-vue-components/vite';
import { defineConfig } from 'vite';
import viteCompression from 'vite-plugin-compression';
import VueDevTools from 'vite-plugin-vue-devtools';

import packageInfo from './package.json';
import { amllIncrementalExports } from './scripts/vite-amll-incremental';
import { TEST_TARGET_VERSION } from './src/renderer/targetVersion';

const appVersion =
  process.env.ZEPHYRUS_TEST_VERSION ??
  (process.env.ZEPHYRUS_RELEASE_CHANNEL === 'stable' ? packageInfo.version : TEST_TARGET_VERSION);
if (!/^\d+\.\d+\.\d+(?:-test\d+)?$/.test(appVersion)) {
  throw new Error(`Invalid app version: ${appVersion}`);
}

const isTestBuild = /-test\d+$/.test(appVersion);
const testNotesPath = resolve('docs/test/releases', `v${appVersion}.md`);
const testReleaseNotes =
  isTestBuild && existsSync(testNotesPath) ? readFileSync(testNotesPath, 'utf8').trim() : '';
// 注入当前版本的发布说明，供「更新完成欢迎」卡片展示（无网络依赖）：
// 正式版取 docs/releases/v{版本}.md，测试版复用测试说明；缺失则为空串走兜底。
const releaseNotesPath = resolve('docs/releases', `v${appVersion}.md`);
const releaseNotes = isTestBuild
  ? testReleaseNotes
  : existsSync(releaseNotesPath)
    ? readFileSync(releaseNotesPath, 'utf8').trim()
    : '';
const testAgreementNoticePath = resolve('docs/test/agreement-notice.md');
const testAgreementNotice =
  isTestBuild && existsSync(testAgreementNoticePath)
    ? readFileSync(testAgreementNoticePath, 'utf8').trim()
    : '';

const testVersionCode = Number(process.env.ZEPHYRUS_TEST_VERSION_CODE ?? 0);
if (!Number.isSafeInteger(testVersionCode) || testVersionCode < 0) {
  throw new Error('Invalid Android versionCode');
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __TEST_VERSION_CODE__: JSON.stringify(testVersionCode),
    __TEST_RELEASE_NOTES__: JSON.stringify(testReleaseNotes),
    __RELEASE_NOTES__: JSON.stringify(releaseNotes),
    __TEST_AGREEMENT_NOTICE__: JSON.stringify(testAgreementNotice)
  },
  base: './',
  envDir: resolve('.'),
  // 项目src
  root: resolve('src/renderer'),
  resolve: {
    alias: {
      '@': resolve('src/renderer'),
      '@renderer': resolve('src/renderer'),
      '@i18n': resolve('src/i18n')
    }
  },
  optimizeDeps: { exclude: ['@applemusic-like-lyrics/core'] },
  plugins: [
    amllIncrementalExports(),
    vue(),
    {
      name: 'zephyrus-release-version',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'build-version.json',
          source: JSON.stringify({
            version: appVersion,
            ...(testVersionCode > 0 ? { versionCode: testVersionCode } : {})
          })
        });
      }
    },
    // deploy_web.py 上传时会跳过所有 .gz 文件，gzip 产物对当前部署链路无用；
    // 且压缩阶段在大资源（24MB 词典 / 80MB 字体）上极慢，并观察到间歇性挂起
    // （构建进程长时间 0 CPU、dist 停在被清空态）。设 VITE_DISABLE_GZIP=1 跳过。
    ...(process.env.VITE_DISABLE_GZIP === '1' ? [] : [viteCompression()]),
    VueDevTools(),
    AutoImport({
      imports: [
        'vue',
        {
          'naive-ui': ['useDialog', 'useMessage', 'useNotification', 'useLoadingBar']
        }
      ]
    }),
    Components({
      resolvers: [NaiveUiResolver()]
    })
  ],
  publicDir: resolve('resources'),
  server: {
    host: '0.0.0.0',
    proxy: {}
  }
});
