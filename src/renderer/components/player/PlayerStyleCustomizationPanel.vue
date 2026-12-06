<template>
  <section class="style-customization-panel">
    <div class="panel-heading">
      <span>{{ tr('player.styleCustomization.title', '样式设置') }}</span>
      <button
        type="button"
        class="reset-button"
        :title="tr('player.styleCustomization.reset', '一键还原')"
        @click="emit('reset')"
      >
        <i class="ri-reset-left-line"></i>
        {{ tr('player.styleCustomization.reset', '一键还原') }}
      </button>
    </div>

    <div class="segmented-control">
      <button
        v-for="option in modeOptions"
        :key="option.value"
        type="button"
        :class="{ active: local.mode === option.value }"
        @click="local.mode = option.value"
      >
        {{ option.label }}
      </button>
    </div>

    <div v-if="styleKey === 'flashLyrics'" class="panel-content">
      <div class="setting-row">
        <span>{{ tr('player.flashLyrics.reduceMotion', '减少动态效果') }}</span>
        <settings-capsule
          :model-value="local.flashReduceMotion === true"
          :aria-label="tr('player.flashLyrics.reduceMotion', '减少动态效果')"
          @update:model-value="local.flashReduceMotion = $event"
        />
      </div>
      <div class="setting-row">
        <span>{{ tr('player.flashLyrics.wholeLine', '强制显示整行歌词') }}</span>
        <settings-capsule
          :model-value="local.flashWholeLine === true"
          :aria-label="tr('player.flashLyrics.wholeLine', '强制显示整行歌词')"
          @update:model-value="local.flashWholeLine = $event"
        />
      </div>
      <div class="setting-row climax-sync-row">
        <span>{{ tr('player.flashLyrics.climaxJumpSync', '高潮跳变同步') }}</span>
        <div class="segmented-control climax-sync-control">
          <button
            v-for="option in climaxSyncOptions"
            :key="option.value"
            type="button"
            :class="{ active: (local.climaxJumpSync || 'random') === option.value }"
            @click="local.climaxJumpSync = option.value"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
      <div class="setting-row climax-sync-row">
        <span>{{ tr('player.flashLyrics.shaderTint', '背景染色') }}</span>
        <div class="segmented-control climax-sync-control">
          <button
            v-for="option in shaderTintOptions"
            :key="option.value"
            type="button"
            :class="{ active: (local.shaderTint || 'default') === option.value }"
            @click="local.shaderTint = option.value"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
    </div>

    <div v-if="local.mode === 'custom'" class="panel-content">
      <div class="section-label">{{ tr('player.styleCustomization.appearance', '外观') }}</div>

      <label v-if="!['wordCloud', 'dotMatrix', 'impact'].includes(styleKey)" class="setting-row">
        <span>{{ tr('player.styleCustomization.lyricColor', '基础歌词颜色') }}</span>
        <AppColorPicker v-model="local.lyricColor" />
      </label>

      <template v-if="styleKey === 'frenzy'">
        <div class="section-label">狂热文字分段颜色</div>
        <label class="setting-row">
          <span>常态第一段</span>
          <AppColorPicker v-model="local.frenzyNormalMainColor" />
        </label>
        <label class="setting-row">
          <span>常态第二段</span>
          <AppColorPicker v-model="local.frenzyNormalAuxiliaryColor" />
        </label>
        <label class="setting-row">
          <span>高潮第一段</span>
          <AppColorPicker v-model="local.frenzyClimaxMainColor" />
        </label>
        <label class="setting-row">
          <span>高潮第二段</span>
          <AppColorPicker v-model="local.frenzyClimaxAuxiliaryColor" />
        </label>
      </template>

      <div class="setting-row">
        <span>{{ tr('player.styleCustomization.font', '字体') }}</span>
        <div class="font-actions">
          <morphing-font-selector
            :selected-id="local.builtinFontId || ''"
            :label="selectedBuiltinFontName"
            allow-default
            default-label="样式默认"
            @select="selectBuiltinFont"
          />
          <button
            type="button"
            class="command-button icon-command"
            :disabled="fontImportBusy"
            :aria-busy="fontImportBusy"
            :aria-label="tr('player.styleCustomization.importFont', '导入字体')"
            :title="local.customFontName"
            @click="importFont"
          >
            <i class="ri-upload-2-line"></i>
            <span>{{
              local.customFontName || tr('player.styleCustomization.importFont', '导入')
            }}</span>
          </button>
        </div>
      </div>
      <p v-if="fontImportError" class="font-import-error" role="alert">{{ fontImportError }}</p>

      <label v-if="fontWeightRange" class="range-row">
        <span>{{ tr('player.styleCustomization.fontWeight', '字体粗细') }} {{ fontWeight }}</span>
        <input v-model.number="fontWeight" type="range" v-bind="fontWeightRange" />
      </label>
      <div v-else-if="importedFont" class="setting-row">
        <span>{{ tr('player.styleCustomization.fontWeight', '字体粗细') }}</span>
        <span>{{ tr('player.styleCustomization.fixedFontWeight', '固定字重') }}</span>
      </div>

      <template v-if="styleKey === 'impact'">
        <label class="setting-row">
          <span>{{ tr('player.impact.rough', '粗糙化边缘') }}</span>
          <settings-capsule
            :model-value="local.impactRough === true"
            @update:model-value="local.impactRough = $event"
            :aria-label="tr('player.impact.rough', '粗糙化边缘')"
          />
        </label>
        <label class="range-row">
          <span
            >{{ tr('player.impact.distress', '随机斑驳强度') }} {{ local.impactDistress }}%</span
          >
          <input v-model.number="local.impactDistress" type="range" min="0" max="100" step="1" />
        </label>
        <label class="setting-row">
          <span>{{ tr('player.impact.reactiveDistress', '整句纹理随音乐变化') }}</span>
          <settings-capsule
            :model-value="local.impactReactiveDistress === true"
            @update:model-value="local.impactReactiveDistress = $event"
            :aria-label="tr('player.impact.reactiveDistress', '整句纹理随音乐变化')"
          />
        </label>
        <label class="setting-row">
          <span>{{ tr('player.impact.jitter', '歌词抖动') }}</span>
          <settings-capsule
            :model-value="local.impactJitter === true"
            @update:model-value="local.impactJitter = $event"
            :aria-label="tr('player.impact.jitter', '歌词抖动')"
          />
        </label>
        <label class="range-row">
          <span
            >{{ tr('player.impact.lyricSaturation', '歌词颜色饱和度') }}
            {{ local.impactLyricSaturation }}%</span
          >
          <input
            v-model.number="local.impactLyricSaturation"
            type="range"
            min="0"
            max="200"
            step="1"
          />
        </label>
        <label class="range-row">
          <span
            >{{ tr('player.impact.layoutSaturation', '布局颜色饱和度') }}
            {{ local.impactLayoutSaturation }}%</span
          >
          <input
            v-model.number="local.impactLayoutSaturation"
            type="range"
            min="0"
            max="200"
            step="1"
          />
        </label>
        <label class="setting-row">
          <span>{{ tr('player.impact.fill', '歌词填满屏幕') }}</span>
          <settings-capsule
            :model-value="local.impactFill === true"
            @update:model-value="local.impactFill = $event"
            :aria-label="tr('player.impact.fill', '歌词填满屏幕')"
          />
        </label>
        <label class="setting-row">
          <span>{{ tr('player.impact.uppercase', '英文强制全部大写') }}</span>
          <settings-capsule
            :model-value="local.impactUppercase === true"
            @update:model-value="local.impactUppercase = $event"
            :aria-label="tr('player.impact.uppercase', '英文强制全部大写')"
          />
        </label>
        <label class="setting-row">
          <span>{{ tr('player.impact.wholeLine', '强制显示整句歌词') }}</span>
          <settings-capsule
            :model-value="local.impactWholeLine === true"
            @update:model-value="local.impactWholeLine = $event"
            :aria-label="tr('player.impact.wholeLine', '强制显示整句歌词')"
          />
        </label>
        <label class="setting-row">
          <span>{{ tr('player.impact.swapArtistLanguages', '互换中英文位置') }}</span>
          <settings-capsule
            :model-value="local.impactSwapArtistLanguages === true"
            @update:model-value="local.impactSwapArtistLanguages = $event"
            :aria-label="tr('player.impact.swapArtistLanguages', '互换中英文位置')"
          />
        </label>
      </template>
      <template v-if="styleKey === 'dotMatrix'">
        <label class="setting-row">
          <span>{{ tr('player.dotMatrix.shape', '点阵形状') }}</span>
          <select v-model="local.dotShape" class="command-button">
            <option value="dot">{{ tr('player.dotMatrix.dot', '圆点') }}</option>
            <option value="grid">{{ tr('player.dotMatrix.grid', '方格网') }}</option>
          </select>
        </label>
        <label class="setting-row">
          <span>{{ tr('player.dotMatrix.climax', '高潮动画') }}</span>
          <select v-model="local.dotClimax" class="command-button">
            <option
              v-for="kind in ['auto', 'ripple', 'checker', 'radial']"
              :key="kind"
              :value="kind"
            >
              {{ tr(`player.dotMatrix.${kind}`, kind) }}
            </option>
          </select>
        </label>
        <label class="setting-row">
          <span>{{ tr('player.dotMatrix.beat', '鼓点响应') }}</span>
          <settings-capsule
            :model-value="local.dotBeat === true"
            @update:model-value="local.dotBeat = $event"
            :aria-label="tr('player.dotMatrix.beat', '鼓点响应')"
          />
        </label>
        <label class="setting-row">
          <span>{{ tr('player.dotMatrix.wordDrop', '分词砸落') }}</span>
          <settings-capsule
            :model-value="local.effectWordDrop === true"
            @update:model-value="local.effectWordDrop = $event"
            :aria-label="tr('player.dotMatrix.wordDrop', '分词砸落')"
          />
        </label>
      </template>
      <template v-if="styleKey === 'wordCloud'">
        <label v-for="option in cloudToggles" :key="option.key" class="setting-row">
          <span>{{ tr(`player.wordCloud.${option.key}`, option.label) }}</span>
          <button
            type="button"
            class="toggle-switch"
            :class="{ on: local[option.key] !== false }"
            role="switch"
            :aria-checked="local[option.key] !== false"
            @click.prevent="local[option.key] = local[option.key] === false"
          >
            <span />
          </button>
        </label>
        <label class="setting-row">
          <span>{{ tr('player.wordCloud.background', '背景') }}</span>
          <select v-model="local.cloudBackground" class="command-button" data-cloud-background>
            <option v-for="kind in cloudBackgrounds" :key="kind" :value="kind">
              {{ tr(`player.wordCloud.backgrounds.${kind}`, kind) }}
            </option>
          </select>
        </label>
      </template>
      <label v-if="!['wordCloud', 'dotMatrix', 'impact'].includes(styleKey)" class="setting-row">
        <span>{{ tr('player.styleCustomization.customBackground', '自定义背景') }}</span>
        <button
          type="button"
          class="toggle-switch"
          :class="{ on: local.useCustomBackground }"
          role="switch"
          :aria-checked="local.useCustomBackground"
          @click.prevent="local.useCustomBackground = !local.useCustomBackground"
        >
          <span></span>
        </button>
      </label>

      <!-- 星盘专属:圆盘位置 + 歌词文本块每块行数 -->
      <template v-if="styleKey === 'starChart'">
        <div class="setting-row">
          <span>圆盘位置(边缘位露出一半)</span>
        </div>
        <div class="star-position-grid">
          <button
            v-for="pos in starPositionOptions"
            :key="pos.value"
            type="button"
            class="star-position-cell"
            :class="{ active: (local.starChartPosition || 'center') === pos.value }"
            :aria-label="pos.label"
            @click="local.starChartPosition = pos.value"
          >
            <i class="ri-record-circle-line" />
          </button>
        </div>
        <label class="range-row">
          <span>旋转速度 ×{{ local.starSpinSpeed ?? 1 }}</span>
          <input v-model.number="local.starSpinSpeed" type="range" min="0" max="10" step="0.25" />
        </label>
        <label class="range-row">
          <span>圆盘大小 {{ local.starDiscSize ?? 100 }}%</span>
          <input v-model.number="local.starDiscSize" type="range" min="30" max="500" step="5" />
        </label>
        <label class="range-row">
          <span>文本大小 {{ local.starTextSize ?? 100 }}%</span>
          <input v-model.number="local.starTextSize" type="range" min="40" max="400" step="10" />
        </label>
        <label class="range-row">
          <span>歌词文本块行数 {{ local.starBlockLines ?? 4 }}</span>
          <input v-model.number="local.starBlockLines" type="range" min="2" max="6" step="1" />
        </label>
      </template>

      <!-- 默认样式专属:封面/歌名作者/背景预设 -->
      <template v-if="styleKey === 'default'">
        <label class="setting-row">
          <span>{{ tr('player.styleCustomization.showArtwork', '显示封面') }}</span>
          <button
            type="button"
            class="toggle-switch"
            :class="{ on: local.showArtwork !== false }"
            role="switch"
            :aria-checked="local.showArtwork !== false"
            @click.prevent="local.showArtwork = local.showArtwork === false"
          >
            <span></span>
          </button>
        </label>
        <label class="setting-row">
          <span>{{ tr('player.styleCustomization.showTrackInfo', '封面下方显示歌名与作者') }}</span>
          <button
            type="button"
            class="toggle-switch"
            :class="{ on: local.showTrackInfo !== false }"
            role="switch"
            :aria-checked="local.showTrackInfo !== false"
            @click.prevent="local.showTrackInfo = local.showTrackInfo === false"
          >
            <span></span>
          </button>
        </label>
        <label class="setting-row">
          <span>{{ tr('player.styleCustomization.showLyricsZone', '显示歌词区域') }}</span>
          <button
            type="button"
            class="toggle-switch"
            :class="{ on: local.showLyricsZone !== false }"
            role="switch"
            :aria-checked="local.showLyricsZone !== false"
            @click.prevent="local.showLyricsZone = local.showLyricsZone === false"
          >
            <span></span>
          </button>
        </label>
        <label class="range-row">
          <span
            >{{ tr('player.styleCustomization.artworkSize', '封面大小') }}
            {{ local.artworkSize ?? 100 }}%</span
          >
          <input v-model.number="local.artworkSize" type="range" min="60" max="100" step="2" />
        </label>
        <div class="setting-row">
          <span>{{ tr('player.styleCustomization.artworkAlign', '封面对齐') }}</span>
          <div class="segmented-control three-options">
            <button
              v-for="option in artworkAlignOptions"
              :key="option.value"
              type="button"
              :class="{ active: (local.artworkAlign || 'center') === option.value }"
              @click="local.artworkAlign = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>
        <label class="setting-row">
          <span>{{ tr('player.styleCustomization.artworkShadow', '显示封面阴影') }}</span>
          <button
            type="button"
            class="toggle-switch"
            :class="{ on: local.artworkShadow !== false }"
            role="switch"
            :aria-checked="local.artworkShadow !== false"
            @click.prevent="local.artworkShadow = local.artworkShadow === false"
          >
            <span></span>
          </button>
        </label>
        <label class="range-row">
          <span
            >{{ tr('player.styleCustomization.artworkRadius', '大封面圆角') }}
            {{ local.artworkRadius ?? 5 }}</span
          >
          <input
            v-model.number="local.artworkRadius"
            type="range"
            min="0"
            max="50"
            step="1"
            :disabled="local.vinylDisc === true"
            :title="
              local.vinylDisc === true
                ? tr('player.styleCustomization.artworkRadiusLocked', '唱片型封面已锁定为圆形')
                : undefined
            "
          />
        </label>
        <label class="setting-row">
          <span>{{ tr('player.styleCustomization.vinylDisc', '唱片型封面') }}</span>
          <button
            type="button"
            class="toggle-switch"
            :class="{ on: local.vinylDisc === true }"
            role="switch"
            :aria-checked="local.vinylDisc === true"
            @click.prevent="local.vinylDisc = local.vinylDisc !== true"
          >
            <span></span>
          </button>
        </label>
        <div class="setting-row">
          <span>{{ tr('player.styleCustomization.backgroundPreset', '背景预设') }}</span>
          <div class="segmented-control four-options">
            <button
              v-for="option in backgroundPresetOptions"
              :key="option.value"
              type="button"
              :class="{ active: (local.backgroundPreset || 'none') === option.value }"
              @click="local.backgroundPreset = option.value"
            >
              {{ option.label }}
            </button>
          </div>
        </div>
        <template v-if="(local.backgroundPreset || 'none') === 'aurora'">
          <label class="range-row">
            <span
              >{{ tr('player.styleCustomization.auroraSpeedLabel', '极光速度') }}
              {{ local.auroraSpeed ?? 0.8 }}</span
            >
            <input v-model.number="local.auroraSpeed" type="range" min="0.4" max="2" step="0.1" />
          </label>
          <div class="setting-row">
            <span>{{ tr('player.styleCustomization.auroraPosition', '极光位置') }}</span>
            <div class="segmented-control aurora-position-grid">
              <button
                v-for="option in auroraPositionOptions"
                :key="option.value"
                type="button"
                :class="{ active: (local.auroraPosition || 'top') === option.value }"
                @click="local.auroraPosition = option.value"
              >
                {{ option.label }}
              </button>
            </div>
          </div>
        </template>
        <template v-if="(local.backgroundPreset || 'none') === 'mesh'">
          <label class="setting-row">
            <span>{{ tr('player.styleCustomization.meshStaticMode', '静态模式') }}</span>
            <button
              type="button"
              class="toggle-switch"
              :class="{ on: local.meshStaticMode === true }"
              role="switch"
              :aria-checked="local.meshStaticMode === true"
              @click.prevent="local.meshStaticMode = local.meshStaticMode !== true"
            >
              <span></span>
            </button>
          </label>
          <label class="range-row">
            <span
              >{{ tr('player.styleCustomization.meshBeatResponse', '鼓点响应') }}
              {{ local.meshBeatResponse ?? 1 }}</span
            >
            <input
              v-model.number="local.meshBeatResponse"
              type="range"
              min="0"
              max="2"
              step="0.05"
            />
          </label>
          <label class="range-row">
            <span
              >{{ tr('player.styleCustomization.meshMaxFps', '背景帧率上限') }}
              {{ local.meshMaxFps ?? 30 }}</span
            >
            <input v-model.number="local.meshMaxFps" type="range" min="1" max="120" step="1" />
          </label>
          <label class="range-row">
            <span
              >{{ tr('player.styleCustomization.meshRenderScale', '渲染倍率') }}
              {{ local.meshRenderScale ?? 0.75 }}</span
            >
            <input
              v-model.number="local.meshRenderScale"
              type="range"
              min="0.25"
              max="2"
              step="0.05"
            />
          </label>
        </template>
      </template>

      <div
        v-if="local.useCustomBackground && !['wordCloud', 'dotMatrix', 'impact'].includes(styleKey)"
        class="nested-settings"
      >
        <div class="segmented-control three-options">
          <button
            v-for="option in backgroundOptions"
            :key="option.value"
            type="button"
            :class="{ active: local.backgroundMode === option.value }"
            @click="local.backgroundMode = option.value"
          >
            {{ option.label }}
          </button>
        </div>

        <AppColorPicker
          v-if="local.backgroundMode === 'solid'"
          v-model="local.solidColor"
          class="wide-color"
        />
        <div v-else-if="local.backgroundMode === 'gradient'" class="color-pair">
          <AppColorPicker v-model="local.gradientColors.colors[0]" />
          <AppColorPicker v-model="local.gradientColors.colors[1]" />
        </div>
        <div v-else class="image-settings">
          <button type="button" class="command-button full-width" @click="backgroundInput?.click()">
            <i class="ri-image-add-line"></i>
            {{ tr('player.styleCustomization.chooseImage', '选择背景图片') }}
          </button>
          <input
            ref="backgroundInput"
            type="file"
            accept="image/*"
            hidden
            @change="importBackground"
          />
          <img v-if="local.backgroundImage" :src="local.backgroundImage" alt="" />
          <label v-if="local.backgroundImage" class="range-row">
            <span>{{ tr('player.styleCustomization.blur', '模糊') }} {{ local.imageBlur }}px</span>
            <input v-model.number="local.imageBlur" type="range" min="0" max="20" />
          </label>
          <label v-if="local.backgroundImage" class="range-row">
            <span
              >{{ tr('player.styleCustomization.brightness', '亮度') }}
              {{ local.imageBrightness }}%</span
            >
            <input v-model.number="local.imageBrightness" type="range" min="20" max="200" />
          </label>
        </div>
      </div>

      <!-- 「错误」样式：背景流体引擎（同默认样式背景预设的分段控件形式） -->
      <div v-if="styleKey === 'error'" class="setting-row">
        <span>{{ tr('player.styleCustomization.errorBackground', '背景流体') }}</span>
        <div class="segmented-control">
          <button
            v-for="option in errorBackgroundOptions"
            :key="option.value"
            type="button"
            :class="{ active: (local.errorBackground || 'liquid') === option.value }"
            @click="local.errorBackground = option.value"
          >
            {{ option.label }}
          </button>
        </div>
      </div>

      <div v-if="!['wordCloud', 'dotMatrix', 'impact'].includes(styleKey)" class="section-label">
        {{ tr('player.styleCustomization.climaxColor', '高潮配色') }}
      </div>
      <label v-if="!['wordCloud', 'dotMatrix', 'impact'].includes(styleKey)" class="setting-row">
        <span>{{ tr('player.styleCustomization.useThemeColor', '高潮使用歌曲主题色') }}</span>
        <button
          type="button"
          class="toggle-switch"
          :class="{ on: local.climaxUseThemeColor }"
          role="switch"
          :aria-checked="local.climaxUseThemeColor"
          @click.prevent="local.climaxUseThemeColor = !local.climaxUseThemeColor"
        >
          <span></span>
        </button>
      </label>
      <label
        v-if="!['wordCloud', 'dotMatrix', 'impact'].includes(styleKey) && local.climaxUseThemeColor"
        class="setting-row"
      >
        <span>{{ tr('player.styleCustomization.splitColors', '部件独立配色') }}</span>
        <button
          type="button"
          class="toggle-switch"
          :class="{ on: local.climaxSplitColors }"
          role="switch"
          :aria-checked="local.climaxSplitColors"
          @click.prevent="local.climaxSplitColors = !local.climaxSplitColors"
        >
          <span></span>
        </button>
      </label>

      <div
        v-if="
          !['wordCloud', 'dotMatrix', 'impact'].includes(styleKey) &&
          local.climaxUseThemeColor &&
          local.climaxSplitColors
        "
        class="nested-settings color-layers"
      >
        <div v-for="layer in colorLayers" :key="layer.key" class="color-layer-row">
          <span>{{ layer.label }}</span>
          <div class="segmented-control compact">
            <button
              type="button"
              :class="{ active: local.climaxColors[layer.key].source === 'theme' }"
              @click="local.climaxColors[layer.key].source = 'theme'"
            >
              {{ tr('player.styleCustomization.themeColor', '歌曲主题色') }}
            </button>
            <button
              type="button"
              :class="{ active: local.climaxColors[layer.key].source === 'custom' }"
              @click="local.climaxColors[layer.key].source = 'custom'"
            >
              {{ tr('player.styleCustomization.customColor', '自定义色') }}
            </button>
          </div>
          <AppColorPicker
            v-if="local.climaxColors[layer.key].source === 'custom'"
            v-model="local.climaxColors[layer.key].customColor"
          />
        </div>
      </div>

      <template v-if="hasClimaxEffects">
        <div class="section-label">
          {{ tr('player.styleCustomization.climaxEffects', '高潮效果') }}
        </div>
        <label v-if="styleKey === 'frenzy'" class="setting-row">
          <span>CRT</span>
          <settings-capsule
            :model-value="local.effectCrt === true"
            @update:model-value="local.effectCrt = $event"
            aria-label="CRT"
          />
        </label>
        <label v-if="styleKey === 'error'" class="setting-row">
          <span>{{ tr('player.styleCustomization.errorScanlines', '扫描线') }}</span>
          <settings-capsule
            :model-value="local.effectCrt === true"
            @update:model-value="local.effectCrt = $event"
            :aria-label="tr('player.styleCustomization.errorScanlines', '扫描线')"
          />
        </label>
        <label v-if="styleKey === 'error'" class="setting-row">
          <span>{{ tr('player.styleCustomization.errorEdgeGlow', '高潮边缘光') }}</span>
          <settings-capsule
            :model-value="local.errorEdgeGlow === true"
            @update:model-value="local.errorEdgeGlow = $event"
            :aria-label="tr('player.styleCustomization.errorEdgeGlow', '高潮边缘光')"
          />
        </label>
        <label
          v-if="styleKey === 'frenzy' || styleKey === 'stage' || styleKey === 'error'"
          class="setting-row"
        >
          <span>{{ tr('player.styleCustomization.lyricRecolor', '歌词变色') }}</span>
          <settings-capsule
            :model-value="local.effectLyricColor === true"
            @update:model-value="local.effectLyricColor = $event"
            :aria-label="tr('player.styleCustomization.lyricRecolor', '歌词变色')"
          />
        </label>
        <div v-if="['frenzy', 'stage', 'smoke'].includes(styleKey)" class="setting-row">
          <span>{{ tr('player.styleCustomization.effectMode', '歌词字效') }}</span>
          <div class="segmented-control three-options">
            <button
              v-for="mode in effectModeOptions"
              :key="mode.value"
              type="button"
              :class="{ active: effectMode === mode.value }"
              @click="setEffectMode(mode.value)"
            >
              {{ mode.label }}
            </button>
          </div>
        </div>
      </template>

      <label v-if="['frenzy', 'stage', 'smoke'].includes(styleKey)" class="setting-row">
        <span>{{
          tr('player.styleCustomization.auxiliaryCenterDisplay', '背景 / 对唱词中央巨字')
        }}</span>
        <button
          type="button"
          class="toggle-switch"
          :class="{ on: local.auxiliaryCenterDisplay }"
          role="switch"
          :aria-checked="local.auxiliaryCenterDisplay === true"
          @click="local.auxiliaryCenterDisplay = !local.auxiliaryCenterDisplay"
        >
          <span></span>
        </button>
      </label>

      <label v-if="['frenzy', 'stage', 'smoke', 'error'].includes(styleKey)" class="setting-row">
        <span>{{ tr('player.styleCustomization.forceNoWrap', '强制不换行') }}</span>
        <button
          type="button"
          class="toggle-switch"
          :class="{ on: local.forceNoWrap === true }"
          role="switch"
          :aria-checked="local.forceNoWrap === true"
          @click="local.forceNoWrap = !local.forceNoWrap"
        >
          <span></span>
        </button>
      </label>

      <div v-if="hasStyleSpecificSettings && styleKey !== 'impact'" class="advanced-params">
        <button
          type="button"
          class="advanced-params-toggle"
          :aria-expanded="showAdvancedParams"
          @click="showAdvancedParams = !showAdvancedParams"
        >
          <span>{{ tr('player.styleCustomization.styleEffects', '样式参数') }}</span>
          <i :class="showAdvancedParams ? 'ri-arrow-up-s-line' : 'ri-arrow-down-s-line'"></i>
        </button>
        <div v-show="showAdvancedParams" class="advanced-params-body">
          <!-- 统一参数系统：schema 驱动渲染（playerStyleParams.ts 声明，resolve 自动钳制） -->
          <template v-for="group in paramGroups" :key="group.title">
            <div class="section-label">
              {{
                ['wordCloud', 'dotMatrix'].includes(styleKey)
                  ? tr(`player.styles.${styleKey}`, group.title)
                  : group.title
              }}
            </div>
            <label v-for="def in group.items" :key="def.key" class="range-row">
              <span
                >{{
                  ['wordCloud', 'dotMatrix'].includes(styleKey)
                    ? tr(`player.${styleKey}.${def.key}`, def.label)
                    : def.label
                }}{{
                  def.type === 'number'
                    ? def.key === 'cloudVertical'
                      ? ` ${Math.round(Number(local[def.key]) * 100)}%`
                      : ` ${local[def.key]}${def.unit ?? ''}`
                    : ''
                }}</span
              >
              <input
                v-if="def.type === 'number'"
                v-model.number="local[def.key]"
                type="range"
                :min="def.min"
                :max="def.max"
                :step="def.step"
              />
              <AppColorPicker
                v-else
                :model-value="String(local[def.key] ?? def.default)"
                @update:model-value="local[def.key] = $event"
              />
            </label>
          </template>
          <label v-if="styleKey === 'frenzy'" class="range-row">
            <span
              >{{ tr('player.styleCustomization.giantSize', '巨字字号') }}
              {{ local.giantSize }}</span
            >
            <input v-model.number="local.giantSize" type="range" min="40" max="120" step="5" />
          </label>
          <template v-if="styleKey === 'error'">
            <label class="range-row">
              <span
                >{{ tr('player.styleCustomization.errorNoise', '噪点强度') }}
                {{ Number(local.errorNoise ?? 0.5).toFixed(2) }}</span
              >
              <input v-model.number="local.errorNoise" type="range" min="0" max="1" step="0.05" />
            </label>
            <label class="range-row">
              <span
                >{{ tr('player.styleCustomization.errorJitter', '画面抖动') }}
                {{ Number(local.errorJitter ?? 0.4).toFixed(2) }}</span
              >
              <input v-model.number="local.errorJitter" type="range" min="0" max="1" step="0.05" />
            </label>
            <label class="range-row">
              <span
                >{{ tr('player.styleCustomization.errorFlash', '错误爆发强度') }}
                {{ Number(local.errorFlash ?? 0.6).toFixed(2) }}</span
              >
              <input v-model.number="local.errorFlash" type="range" min="0" max="1" step="0.05" />
            </label>
            <label class="range-row">
              <span
                >{{ tr('player.styleCustomization.errorFluidPower', '流体力度') }}
                {{ Number(local.errorFluidPower ?? 1).toFixed(1) }}x</span
              >
              <input
                v-model.number="local.errorFluidPower"
                type="range"
                min="0.5"
                max="2"
                step="0.1"
              />
            </label>
            <label class="setting-row">
              <span>{{ tr('player.styleCustomization.errorDecorMarks', '歌词装饰符号') }}</span>
              <settings-capsule
                :model-value="local.errorDecorMarks === true"
                @update:model-value="local.errorDecorMarks = $event"
                :aria-label="tr('player.styleCustomization.errorDecorMarks', '歌词装饰符号')"
              />
            </label>
          </template>
          <label
            v-if="['frenzy', 'stage', 'smoke'].includes(styleKey) && dropFontWeightRange"
            class="range-row"
          >
            <span
              >{{ tr('player.styleCustomization.wordDropFontWeight', '砸下巨字粗细') }}
              {{ dropFontWeight }}</span
            >
            <input v-model.number="dropFontWeight" type="range" v-bind="dropFontWeightRange" />
          </label>
          <template v-if="['frenzy', 'stage'].includes(styleKey)">
            <label class="range-row">
              <span
                >{{ tr('player.styleCustomization.staggeredSize', '错落字号') }}
                {{ local.staggeredSize }}</span
              >
              <input v-model.number="local.staggeredSize" type="range" min="24" max="96" step="2" />
            </label>
            <label class="range-row">
              <span
                >{{ tr('player.styleCustomization.staggeredRowGap', '错落行距') }}
                {{ local.staggeredRowGap }}px</span
              >
              <input
                v-model.number="local.staggeredRowGap"
                type="range"
                min="8"
                max="48"
                step="2"
              />
            </label>
            <label class="range-row">
              <span
                >{{ tr('player.styleCustomization.staggeredOffset', 'Y 轴偏移') }}
                {{ local.staggeredOffset }}px</span
              >
              <input
                v-model.number="local.staggeredOffset"
                type="range"
                min="0"
                max="30"
                step="1"
              />
            </label>
            <label class="range-row">
              <span
                >{{ tr('player.styleCustomization.staggeredRotation', '旋转偏移') }}
                {{ local.staggeredRotation }}°</span
              >
              <input
                v-model.number="local.staggeredRotation"
                type="range"
                min="0"
                max="12"
                step="1"
              />
            </label>
          </template>
          <template v-if="styleKey === 'smoke'">
            <label class="setting-row">
              <span>{{
                tr('player.styleCustomization.smokeFollowThemeColor', '烟雾颜色跟随歌曲')
              }}</span>
              <button
                type="button"
                class="toggle-switch"
                :class="{ on: local.smokeFollowThemeColor }"
                role="switch"
                :aria-checked="local.smokeFollowThemeColor"
                @click.prevent="local.smokeFollowThemeColor = !local.smokeFollowThemeColor"
              >
                <span></span>
              </button>
            </label>
            <label v-if="!local.smokeFollowThemeColor" class="setting-row">
              <span>{{ tr('player.styleCustomization.smokeCustomColor', '自定义烟雾颜色') }}</span>
              <AppColorPicker v-model="local.smokeCustomColor" />
            </label>
            <label class="setting-row">
              <span>{{
                tr('player.styleCustomization.smokeGlowFollowThemeColor', '高潮光晕跟随歌曲')
              }}</span>
              <button
                type="button"
                class="toggle-switch"
                :class="{ on: local.smokeGlowFollowThemeColor }"
                role="switch"
                :aria-checked="local.smokeGlowFollowThemeColor"
                @click.prevent="local.smokeGlowFollowThemeColor = !local.smokeGlowFollowThemeColor"
              >
                <span></span>
              </button>
            </label>
            <label v-if="!local.smokeGlowFollowThemeColor" class="setting-row">
              <span>{{
                tr('player.styleCustomization.smokeGlowCustomColor', '自定义高潮光晕颜色')
              }}</span>
              <AppColorPicker v-model="local.smokeGlowCustomColor" />
            </label>
            <label class="range-row"
              ><span
                >{{ tr('player.styleCustomization.smokeDensity', '烟雾密度') }}
                {{ local.smokeDensity }}</span
              ><input
                v-model.number="local.smokeDensity"
                type="range"
                min="0.05"
                max="1"
                step="0.01"
            /></label>
            <label class="range-row"
              ><span
                >{{ tr('player.styleCustomization.smokeChaos', '烟雾混乱度') }}
                {{ local.smokeChaos }}</span
              ><input v-model.number="local.smokeChaos" type="range" min="0" max="1" step="0.01"
            /></label>
            <label class="range-row"
              ><span
                >{{ tr('player.styleCustomization.smokeLoudnessResponse', '响度响应') }}
                {{ local.smokeLoudnessResponse }}</span
              ><input
                v-model.number="local.smokeLoudnessResponse"
                type="range"
                min="0"
                max="1"
                step="0.01"
            /></label>
            <label class="range-row"
              ><span
                >{{ tr('player.styleCustomization.smokeOpacity', '烟雾透明度') }}
                {{ local.smokeOpacity }}</span
              ><input
                v-model.number="local.smokeOpacity"
                type="range"
                min="0.05"
                max="1"
                step="0.01"
            /></label>
            <label class="range-row"
              ><span
                >{{ tr('player.styleCustomization.smokeVignette', '高潮暗角') }}
                {{ local.smokeVignette }}</span
              ><input v-model.number="local.smokeVignette" type="range" min="0" max="1" step="0.01"
            /></label>
            <label class="range-row"
              ><span
                >{{ tr('player.styleCustomization.smokeFontStretch', '字体拉伸') }}
                {{ local.smokeFontStretch }}</span
              ><input
                v-model.number="local.smokeFontStretch"
                type="range"
                min="0.75"
                max="1.8"
                step="0.01"
            /></label>
          </template>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import SettingsCapsule from '@/components/settings/SettingsCapsule.vue';
import MorphingFontSelector from '@/components/share/MorphingFontSelector.vue';
import { useImportedStyleFont } from '@/composables/useImportedStyleFont';
import { resolvePlayerStyleConfig } from '@/config/playerStyleConfig';
import { type PlayerStyleParamDef, STYLE_PARAM_SCHEMA } from '@/config/playerStyleParams';
import type {
  MobilePlayerStyleKey,
  PlayerStyleCustomConfig,
  PlayerStyleMode
} from '@/types/playerStyle';
import { BUILTIN_FONTS } from '@/types/share';
import { ensureFontLoaded } from '@/utils/fontLoader';
import { importStyleFont, MAX_STYLE_FONT_BYTES } from '@/utils/importedStyleFont';
import { resolveStyleFontWeight } from '@/utils/styleFontWeight';

const cloudToggles = [
  { key: 'cloudFocus', label: '聚焦当前句' },
  { key: 'cloudEstimate', label: '普通 LRC 时间估算' }
];
const cloudBackgrounds = ['cover', 'grid', 'mesh', 'liquid', 'ether', 'ripple'];
const props = defineProps<{
  styleKey: MobilePlayerStyleKey;
  modelValue: PlayerStyleCustomConfig;
}>();
const emit = defineEmits<{
  (event: 'update:modelValue', value: PlayerStyleCustomConfig): void;
  (event: 'reset'): void;
}>();
const { t, te } = useI18n();

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const local = ref<PlayerStyleCustomConfig>(
  resolvePlayerStyleConfig(props.styleKey, props.modelValue)
);
const syncing = ref(false);

watch(
  () => props.modelValue,
  (value) => {
    const next = resolvePlayerStyleConfig(props.styleKey, value);
    if (JSON.stringify(next) === JSON.stringify(local.value)) return;
    syncing.value = true;
    local.value = next;
    void nextTick(() => (syncing.value = false));
  },
  { deep: true }
);
watch(
  local,
  (value) => {
    if (!syncing.value) emit('update:modelValue', clone(value));
  },
  { deep: true }
);

const tr = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
const climaxSyncOptions = computed<
  Array<{ value: 'random' | 'bpm' | 'beat' | 'energy'; label: string }>
>(() => [
  { value: 'random', label: tr('player.flashLyrics.jumpSyncRandom', '随机') },
  { value: 'bpm', label: tr('player.flashLyrics.jumpSyncBpm', '卡BPM') },
  { value: 'beat', label: tr('player.flashLyrics.jumpSyncBeat', '卡鼓点') },
  { value: 'energy', label: tr('player.flashLyrics.jumpSyncEnergy', '卡能量') }
]);
const shaderTintOptions = computed<Array<{ value: 'default' | 'song'; label: string }>>(() => [
  { value: 'default', label: tr('player.flashLyrics.tintDefault', '默认') },
  { value: 'song', label: tr('player.flashLyrics.tintSong', '跟随歌曲') }
]);
const modeOptions = computed<Array<{ value: PlayerStyleMode; label: string }>>(() => [
  { value: 'original', label: tr('player.styleCustomization.original', '原始设置') },
  { value: 'custom', label: tr('player.styleCustomization.custom', '自定义设置') }
]);
const errorBackgroundOptions = [
  { value: 'liquid' as const, label: tr('player.styleCustomization.errorBgLiquid', '高速流体') },
  { value: 'ether' as const, label: tr('player.styleCustomization.errorBgSolar', '太阳耀斑') }
];
const backgroundOptions = computed(() => [
  { value: 'solid' as const, label: tr('player.styleCustomization.solid', '纯色') },
  { value: 'gradient' as const, label: tr('player.styleCustomization.gradient', '渐变') },
  { value: 'image' as const, label: tr('player.styleCustomization.image', '图片') }
]);
const artworkAlignOptions = computed(() => [
  { value: 'start' as const, label: tr('player.styleCustomization.alignStart', '左') },
  { value: 'center' as const, label: tr('player.styleCustomization.alignCenter', '中') },
  { value: 'end' as const, label: tr('player.styleCustomization.alignEnd', '右') }
]);

const starPositionOptions = [
  { value: 'top-left', label: '左上' },
  { value: 'top', label: '上' },
  { value: 'top-right', label: '右上' },
  { value: 'left', label: '左' },
  { value: 'center', label: '中间' },
  { value: 'right', label: '右' },
  { value: 'bottom-left', label: '左下' },
  { value: 'bottom', label: '下' },
  { value: 'bottom-right', label: '右下' }
];
const backgroundPresetOptions = computed(() => [
  { value: 'none' as const, label: tr('player.styleCustomization.presetNone', '无') },
  { value: 'aurora' as const, label: tr('player.styleCustomization.presetAurora', '极光') },
  { value: 'fluid' as const, label: tr('player.styleCustomization.presetFluid', '流体') },
  { value: 'mesh' as const, label: tr('player.styleCustomization.presetMesh', '网格') }
]);
const auroraPositionOptions = computed(() => [
  { value: 'top' as const, label: tr('player.styleCustomization.posTop', '上') },
  { value: 'top-right' as const, label: tr('player.styleCustomization.posTopRight', '右上') },
  { value: 'right' as const, label: tr('player.styleCustomization.posRight', '右') },
  { value: 'bottom-right' as const, label: tr('player.styleCustomization.posBottomRight', '右下') },
  { value: 'bottom' as const, label: tr('player.styleCustomization.posBottom', '下') },
  { value: 'bottom-left' as const, label: tr('player.styleCustomization.posBottomLeft', '左下') },
  { value: 'left' as const, label: tr('player.styleCustomization.posLeft', '左') },
  { value: 'top-left' as const, label: tr('player.styleCustomization.posTopLeft', '左上') }
]);
const colorLayers = computed(() => [
  { key: 'main' as const, label: tr('player.styleCustomization.mainLyric', '主歌词') },
  { key: 'auxiliary' as const, label: tr('player.styleCustomization.auxiliary', '背景 / 对唱词') },
  { key: 'translation' as const, label: tr('player.styleCustomization.translation', '翻译') }
]);
const hasClimaxEffects = computed(() =>
  ['stage', 'frenzy', 'smoke', 'error'].includes(props.styleKey)
);
const hasStyleSpecificSettings = computed(
  () => (STYLE_PARAM_SCHEMA[props.styleKey]?.length ?? 0) > 0
);

/** schema 按分组聚合（渲染顺序 = 声明顺序） */
const paramGroups = computed(() => {
  const schema = STYLE_PARAM_SCHEMA[props.styleKey] ?? [];
  const groups: Array<{ title: string; items: PlayerStyleParamDef[] }> = [];
  for (const def of schema) {
    const last = groups[groups.length - 1];
    if (last && last.title === def.group) last.items.push(def);
    else groups.push({ title: def.group, items: [def] });
  }
  return groups;
});
const importedFontSelected = computed(() =>
  Boolean(
    local.value.customFontFamily && (local.value.customFontAssetId || local.value.customFontData)
  )
);
const importedFont = useImportedStyleFont(() => local.value);
const importedWeightRange = computed(() => {
  const weight = importedFont.value?.weight;
  return weight && weight.min < weight.max
    ? {
        min: weight.min,
        max: weight.max,
        step:
          Number.isInteger(weight.min) &&
          Number.isInteger(weight.max) &&
          Number.isInteger(weight.default)
            ? 1
            : 'any'
      }
    : undefined;
});
const standardWeightRange = { min: 100, max: 900, step: 50 };
const fontWeightRange = computed(() =>
  importedFontSelected.value
    ? importedWeightRange.value
    : local.value.builtinFontId
      ? standardWeightRange
      : undefined
);
const dropFontWeightRange = computed(() =>
  importedFontSelected.value ? importedWeightRange.value : standardWeightRange
);
const fontWeight = computed({
  get: () => resolveStyleFontWeight(local.value.fontWeight ?? 600, importedFont.value?.weight),
  set: (weight: number) => {
    local.value.fontWeight = weight;
  }
});
const dropFontWeight = computed({
  get: () =>
    resolveStyleFontWeight(local.value.wordDropFontWeight ?? 900, importedFont.value?.weight),
  set: (weight: number) => {
    local.value.wordDropFontWeight = weight;
  }
});
const fontImportBusy = ref(false);
const fontImportError = ref('');
let fontImportRequest = 0;
onBeforeUnmount(() => {
  fontImportRequest += 1;
});
watch(
  () => local.value.mode,
  () => {
    fontImportRequest += 1;
    fontImportBusy.value = false;
    fontImportError.value = '';
  }
);
const backgroundInput = ref<HTMLInputElement | null>(null);
const selectedBuiltinFontName = computed(() => {
  if (local.value.customFontName) return '内置字体';
  return (
    BUILTIN_FONTS.find((font) => font.id === local.value.builtinFontId)?.name ||
    tr('player.styleCustomization.styleDefaultFont', '样式默认')
  );
});

async function selectBuiltinFont(fontId: string) {
  fontImportRequest += 1;
  fontImportBusy.value = false;
  fontImportError.value = '';
  local.value.builtinFontId = fontId || undefined;
  local.value.customFontFamily = undefined;
  local.value.customFontName = undefined;
  local.value.customFontAssetId = undefined;
  local.value.customFontData = undefined;
  if (fontId) await ensureFontLoaded(fontId);
}

const showAdvancedParams = ref(false);

const effectModeOptions = computed(() => {
  const options: Array<{ value: string; label: string }> = [
    { value: 'none', label: tr('player.styleCustomization.effectNone', '无') }
  ];
  if (['frenzy', 'stage', 'smoke'].includes(props.styleKey)) {
    options.push({ value: 'drop', label: tr('player.styleCustomization.wordDrop', '逐字砸下') });
    options.push({ value: 'staggered', label: tr('player.styleCustomization.staggered', '错落') });
  }
  if (props.styleKey === 'smoke') {
    options.push({ value: 'keyword', label: tr('player.styleCustomization.keyword', '重点字') });
  }
  return options;
});

const effectMode = computed(() =>
  local.value.effectWordDrop
    ? 'drop'
    : local.value.effectStaggered
      ? 'staggered'
      : local.value.effectKeyword
        ? 'keyword'
        : 'none'
);

function setEffectMode(mode: string) {
  local.value.effectWordDrop = mode === 'drop';
  local.value.effectStaggered = mode === 'staggered';
  local.value.effectKeyword = mode === 'keyword';
}

function importBackground(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file || !file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) return;
  const reader = new FileReader();
  reader.onload = () => (local.value.backgroundImage = String(reader.result || ''));
  reader.readAsDataURL(file);
}

function importFont() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.ttf,.otf,.woff,.woff2';
  input.onchange = async (event) => {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    fontImportError.value = '';
    if (file.size > MAX_STYLE_FONT_BYTES) {
      fontImportError.value = tr(
        'player.styleCustomization.fontTooLarge',
        '字体文件不能超过 30 MB'
      );
      return;
    }
    const request = ++fontImportRequest;
    fontImportBusy.value = true;
    try {
      const font = await importStyleFont(file, props.styleKey);
      if (request !== fontImportRequest) return;
      local.value = { ...local.value, ...font, builtinFontId: '', customFontData: undefined };
    } catch (error) {
      if (request !== fontImportRequest) return;
      console.warn('[StyleFont] Import failed:', error);
      fontImportError.value = tr(
        'player.styleCustomization.fontImportFailed',
        '无法导入字体，请检查文件或浏览器存储设置'
      );
    } finally {
      if (request === fontImportRequest) fontImportBusy.value = false;
    }
  };
  input.click();
}
</script>

<style scoped>
.style-customization-panel {
  margin-bottom: 24px;
  padding: 16px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.05);
  color: #fff;
}
.font-import-error {
  margin: 0 0 8px;
  font-size: 13px;
  color: #ffb4a9;
}
.panel-heading,
.setting-row,
.range-row,
.color-layer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.panel-heading {
  margin-bottom: 12px;
  font-size: 14px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.82);
}
.reset-button,
.command-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 0;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.09);
  color: rgba(255, 255, 255, 0.72);
  padding: 7px 10px;
  font-size: 12px;
}
.segmented-control {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.06);
}
.segmented-control.three-options {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.segmented-control.four-options {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.segmented-control.aurora-position-grid {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.segmented-control button {
  min-height: 32px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: rgba(255, 255, 255, 0.48);
  font-size: 12px;
}
.segmented-control button.active {
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}
.panel-content {
  display: grid;
  gap: 12px;
  margin-top: 16px;
}
.advanced-params-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 10px 2px;
  border: 0;
  background: transparent;
  color: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.section-label {
  margin-top: 6px;
  padding-top: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.5);
  font-size: 11px;
}
.setting-row,
.range-row {
  min-height: 36px;
  color: rgba(255, 255, 255, 0.65);
  font-size: 12px;
}
.font-actions {
  position: relative;
  z-index: 2;
  display: flex;
  min-width: 0;
  justify-content: flex-end;
  gap: 6px;
  overflow: visible;
}
.font-actions .command-button {
  max-width: 148px;
}
.font-actions .command-button span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
input[type='range'] {
  width: min(44vw, 180px);
  accent-color: var(--accent-color, #8b8cff);
}
.toggle-switch {
  position: relative;
  width: 42px;
  height: 24px;
  border: 0;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.14);
}
.toggle-switch span {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  transition: transform 180ms ease;
}
.toggle-switch.on {
  background: var(--accent-color, #7476ff);
}
.toggle-switch.on span {
  transform: translateX(18px);
}
.nested-settings {
  display: grid;
  gap: 10px;
  padding: 12px;
  border-left: 2px solid rgba(255, 255, 255, 0.1);
}
.wide-color {
  width: 100% !important;
}
.color-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.color-pair input {
  width: 100%;
}
.image-settings {
  display: grid;
  gap: 10px;
}
.image-settings img {
  width: 100%;
  max-height: 144px;
  border-radius: 8px;
  object-fit: cover;
}
.full-width {
  width: 100%;
}
.color-layer-row {
  flex-wrap: wrap;
  color: rgba(255, 255, 255, 0.62);
  font-size: 12px;
}
.color-layer-row > span {
  width: 100%;
}
.segmented-control.compact {
  flex: 1;
}
@media (prefers-reduced-motion: reduce) {
  .toggle-switch span {
    transition: none;
  }
}

/* 星盘:圆盘位置九宫格 */
.star-position-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin: 4px 0 14px;
  padding: 0 4px;
}

.star-position-cell {
  display: grid;
  height: 38px;
  place-items: center;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.04);
  color: rgba(255, 255, 255, 0.45);
  font-size: 18px;
  cursor: pointer;
  transition:
    color 160ms ease,
    border-color 160ms ease,
    background 160ms ease;
}

.star-position-cell.active {
  border-color: rgba(var(--accent-color-rgb, 136, 136, 136), 0.5);
  background: rgba(var(--accent-color-rgb, 136, 136, 136), 0.14);
  color: var(--accent-color, #fff);
}
</style>
