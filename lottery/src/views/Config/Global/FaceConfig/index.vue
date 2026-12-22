<script setup lang='ts'>
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave } from 'vue-router'
import GridWaterfall from '@/components/Waterfall/index.vue'
import useStore from '@/store'
import { themeChange } from '@/utils'
import { beginFaceConfigDraft, takeUnsavedFaceDraft } from '@/utils/persistence'
import { AbilitySetting, DataSetting, FestiveSetting, LayoutSetting, PatternSetting, TextSetting, ThemeSetting } from './parts'
import { useViewModel } from './useViewModel'

const { t } = useI18n()
const globalConfig = useStore().globalConfig

// 界面配置页采用草稿模式：修改期间不自动保存、不自动刷新抽奖页；只有点击“保存并刷新抽奖页”才生效
const draftBaseline = JSON.stringify(globalConfig.getGlobalConfig)
beginFaceConfigDraft(draftBaseline)
onBeforeRouteLeave(() => {
    const pendingBaseline = takeUnsavedFaceDraft()
    if (pendingBaseline) {
        try {
            const data = JSON.parse(pendingBaseline)
            globalConfig.restoreGlobalConfig(data)
            themeChange(data?.theme?.name || 'dracula')
            const font = data?.theme?.font || '微软雅黑'
            document.documentElement.style.setProperty('--app-font-family', `"${font}", -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`)
        }
        catch {}
    }
})
const {
    resetData,
    topTitleValue,
    languageValue,
    textSizeValue,
    currentFontValue,
    currentTitleFontValue,
    titleFontSyncGlobalValue,
    languageList,
    formErr,
    formData,
    cardSizeValue,
    isShowPrizeListValue,
    isShowAvatarValue,
    resetPersonLayout,
    isRowCountChange,
    themeValue,
    backgroundImageValue,
    cardColorValue,
    luckyCardColorValue,
    textColorValue,
    patternColorValue,
    imageList,
    rowCount,
    cardColor,
    patternColor,
    patternList,
    clearPattern,
    resetPattern,
    exportAllConfigData,
    importAllConfigData,
    definiteTimeValue,
} = useViewModel()
</script>

<template>
  <div class="w-4/5 flex flex-col gap-4">
    <h2>{{ t('viewTitle.globalSetting') }}</h2>
    <!-- <div class="flex flex-wrap h-auto w-full gap-6"> -->
    <GridWaterfall>
      <!-- 喜庆主题、主副标题、LOGO、背景、分区筛选、显示开关 -->
      <FestiveSetting />
      <!-- 数据操作 -->
      <DataSetting :reset-data="resetData" :export-all-config-data="exportAllConfigData" :import-all-config-data="importAllConfigData" />
      <!-- 文本设置（主标题、语言、文字大小） -->
      <TextSetting
        v-model:top-title-value="topTitleValue"
        v-model:language-value="languageValue"
        v-model:text-size-value="textSizeValue"
        v-model:current-font-value="currentFontValue"
        v-model:current-title-font-value="currentTitleFontValue"
        v-model:title-font-sync-global-value="titleFontSyncGlobalValue"
        v-model:language-list="languageList"
      />
      <!-- 布局设置（列数、卡片宽度、卡片高度 -->
      <LayoutSetting
        v-model:form-err="formErr"
        v-model:form-data="formData"
        v-model:card-size-value="cardSizeValue"
        v-model:is-show-prize-list-value="isShowPrizeListValue"
        v-model:is-show-avatar-value="isShowAvatarValue"
        :reset-person-layout="resetPersonLayout"
        :is-row-count-change="isRowCountChange"
      />
      <!-- 主题设置（主题、背景图片） -->
      <ThemeSetting
        v-model:theme-value="themeValue"
        v-model:background-image-value="backgroundImageValue"
        v-model:card-color-value="cardColorValue"
        v-model:lucky-card-color-value="luckyCardColorValue"
        v-model:text-color-value="textColorValue"
        v-model:pattern-color-value="patternColorValue"
        :image-list="imageList"
      />
      <!-- 图案设置 -->
      <PatternSetting
        :row-count="rowCount"
        :card-color="cardColor"
        :pattern-color="patternColor"
        :pattern-list="patternList"
        :clear-pattern="clearPattern"
        :reset-pattern="resetPattern"
      />
      <!-- 功能设置 -->
      <AbilitySetting v-model:definite-time="definiteTimeValue" />
    </GridWaterfall>
    <!-- </div> -->
  </div>
</template>

<style lang='scss' scoped></style>
