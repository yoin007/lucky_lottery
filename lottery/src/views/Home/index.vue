<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import useStore from '@/store'
import HeaderTitle from './components/HeaderTitle/index.vue'
import OptionButton from './components/OptionsButton/index.vue'
import PrizeList from './components/PrizeList/index.vue'
import StarsBackground from './components/StarsBackground/index.vue'
import { LotteryStatus } from './type'
import { useViewModel } from './useViewModel'
import { getPrizeRoundSummary, summarizeVoidGaps } from '@/utils/winnerRecords'
import 'vue-toast-notification/dist/theme-sugar.css'

const viewModel = useViewModel()
const {
    tableData,
    currentStatus,
    enterLottery,
    stopLottery,
    containerRef,
    startLottery,
    continueLottery,
    quitLottery,
    restartLottery,
    isInitialDone,
    titleFont,
    titleFontSyncGlobal,
    luckyTargets: roundLuckyTargets,
    invalidSelectionIds,
    toggleInvalidSelection,
    selectAllInvalidSelection,
    clearInvalidSelection,
    isVoidRefillMode,
    pendingVoidGaps,
    voidGapSelection,
    toggleVoidGap,
    selectAllVoidGaps,
    clearVoidGaps,
    switchToVoidRefill,
    switchToPrize,
    selectPrizeFromList,
} = viewModel
const globalConfig = useStore().globalConfig
const system = useStore().system
const prizeConfig = useStore().prizeConfig
const { getGlobalConfig: cfg } = storeToRefs(globalConfig)
const { getCurrentPrize: currentPrize } = storeToRefs(prizeConfig)
const { getAllPersonList: allPersonList } = storeToRefs(useStore().personConfig)

/** 当前奖项（非作废名额补抽）的轮次与名额统计：口径与后台一致 */
const currentPrizeSummary = computed(() => {
    if (!currentPrize.value || !currentPrize.value.id || isVoidRefillMode.value) {
        return null
    }
    return getPrizeRoundSummary(currentPrize.value, allPersonList.value || [])
})
/** 当前抽取轮次：优先取还有正常未抽名额的轮次，全部抽完则显示最后一轮 */
const currentPrizeRoundNo = computed(() => {
    const summary = currentPrizeSummary.value
    if (!summary || summary.totalRounds <= 0) {
        return 0
    }
    return summary.currentRoundIndex != null ? summary.currentRoundIndex + 1 : summary.totalRounds
})
/** 作废名额补抽模式：待补与已补统计 */
const voidRefillStats = computed(() => summarizeVoidGaps(allPersonList.value || []))

const route = useRoute()
const roundPanelExpanded = ref(false)
const voidPanelExpanded = ref(false)
const restartDialogType = ref<'round' | 'prize' | 'all' | null>(null)
const restartPassword = ref('')
const restartError = ref('')
const restartLoading = ref(false)
const restartTargetPrizeId = ref('')
const restartPrizeOptions = computed(() => {
    const official = (prizeConfig.prizeConfig.prizeList || []).filter((p: any) => p.isShow !== false)
    const temp = prizeConfig.prizeConfig.temporaryPrize
    const list: any[] = [...official]
    if (temp && temp.isShow && temp.id)
        list.push(temp)
    return list
})
const selectedRestartPrize = computed(() => restartPrizeOptions.value.find((p: any) => String(p.id) === String(restartTargetPrizeId.value)))
const restartDialogTitle = computed(() => {
    if (restartDialogType.value === 'round')
        return '重启本轮抽奖'
    if (restartDialogType.value === 'prize')
        return '重启指定奖项抽奖'
    return '重启全部抽奖'
})
const restartDialogDesc = computed(() => {
    if (restartDialogType.value === 'round')
        return '将本轮已抽出的全部名额作废，并重新抽取本轮名额。'
    if (restartDialogType.value === 'prize') {
        const name = selectedRestartPrize.value?.name || ''
        return name
            ? `将清除“${name}”的全部中奖记录并重置该奖项抽取进度，其他奖项不受影响。`
            : '请选择需要重启的奖项。'
    }
    return '将清除全部中奖记录并重置所有奖项抽取进度，此操作不可撤销。'
})
function openRestartDialog(type: 'round' | 'prize' | 'all') {
    restartDialogType.value = type
    restartPassword.value = ''
    restartError.value = ''
    if (type === 'prize') {
        const list = restartPrizeOptions.value
        const currentId = currentPrize.value?.id
        const hasCurrent = list.some((p: any) => String(p.id) === String(currentId))
        restartTargetPrizeId.value = hasCurrent ? String(currentId) : String(list[0]?.id || '')
    }
    else {
        restartTargetPrizeId.value = ''
    }
}
function closeRestartDialog() {
    if (restartLoading.value)
        return
    restartDialogType.value = null
    restartPassword.value = ''
    restartError.value = ''
}
async function confirmRestart() {
    if (!restartDialogType.value || restartLoading.value)
        return
    if (restartDialogType.value === 'prize' && !restartTargetPrizeId.value) {
        restartError.value = '请选择需要重启的奖项'
        return
    }
    if (!restartPassword.value) {
        restartError.value = '请输入管理员密码'
        return
    }
    restartLoading.value = true
    restartError.value = ''
    try {
        const result = await restartLottery(
            restartDialogType.value,
            restartPassword.value,
            restartDialogType.value === 'prize' ? restartTargetPrizeId.value : undefined,
        )
        if (!result.ok) {
            restartError.value = result.message || '操作失败'
            return
        }
        restartDialogType.value = null
        restartPassword.value = ''
    }
    finally {
        restartLoading.value = false
    }
}
watch(currentStatus, () => {
    // 每次抽奖状态变化（包括刚结束一轮）都默认折叠本轮中奖名单
    roundPanelExpanded.value = false
})
const pureMode = computed(() => system.pureMode || route.query.pure === '1')
const logoPositionClass = computed(() => {
    switch (cfg.value.logoPosition) {
        case 'top-left': return 'left-6 top-6'
        case 'top-right': return 'right-6 top-6'
        default: return 'left-1/2 -translate-x-1/2 top-4'
    }
})
</script>

<template>
  <!-- 背景层 -->
  <StarsBackground
    :home-background="cfg.backgroundImage || { id: '', name: '', url: '' }"
    :background-color="cfg.backgroundColor"
  />
  <!-- LOGO 层（位于背景之上） -->
  <div
    v-if="cfg.logo && cfg.logo.url"
    class="fixed z-20 logo-wrap"
    :class="[logoPositionClass, cfg.logoPosition === 'top-center' ? 'logo-top-center' : 'logo-top-side', cfg.logoShape === 'original' ? 'logo-original' : 'logo-circle']"
  >
    <ImageSync :img-item="cfg.logo" :style="{ height: `${cfg.logoSize}px`, width: `${cfg.logoSize}px` }" />
  </div>
  <!-- 标题层 -->
  <HeaderTitle
    :top-title="cfg.topTitle"
    :sub-title="cfg.subTitle"
    :title-size="cfg.titleSize"
    :title-color="cfg.titleColor"
    :sub-title-size="cfg.subTitleSize"
    :sub-title-color="cfg.subTitleColor"
    :title-font="titleFont"
    :title-font-sync-global="titleFontSyncGlobal"
    :text-color="cfg.theme.textColor"
    :is-initial-done="isInitialDone"
    :logo-top-center="!!(cfg.logo && cfg.logo.url) && cfg.logoPosition === 'top-center'"
  />
  <!-- 3D 球体 -->
  <div id="container" ref="containerRef" class="3dContainer">
    <OptionButton
      v-if="!pureMode"
      :current-status="currentStatus"
      :table-data="tableData"
      :enter-lottery="enterLottery"
      :start-lottery="startLottery"
      :stop-lottery="stopLottery"
      :continue-lottery="continueLottery"
    />
  </div>
  <!-- 普通模式：左侧奖项列表（原项目样式，默认折叠） + 左下角当前奖项信息 -->
  <PrizeList v-if="!pureMode" class="absolute left-0 top-32" @select-prize="selectPrizeFromList" />
  <div v-if="!pureMode && currentPrize && currentPrize.id" class="fixed left-8 bottom-8 z-50 prize-info-card">
    <div class="text-sm text-amber-200/80">
      当前奖项
    </div>
    <div class="text-2xl font-bold text-amber-300">
      {{ currentPrize.name }}
    </div>
    <template v-if="isVoidRefillMode">
      <div class="prize-progress-row">
        <span class="prize-progress-label">待补名额</span>
        <strong class="prize-progress-value">{{ voidRefillStats.pending }}个</strong>
      </div>
      <div class="prize-progress-row">
        <span class="prize-progress-label">已补抽</span>
        <strong class="prize-progress-value">{{ voidRefillStats.refilled }}个</strong>
      </div>
    </template>
    <template v-else-if="currentPrizeSummary">
      <div class="prize-progress-row">
        <span class="prize-progress-label">抽取轮次</span>
        <strong class="prize-progress-value">第{{ currentPrizeRoundNo }}轮 / 共{{ currentPrizeSummary.totalRounds }}轮</strong>
      </div>
      <div class="prize-progress-row">
        <span class="prize-progress-label">已抽名额</span>
        <strong class="prize-progress-value">{{ currentPrizeSummary.drawnCount }} / {{ currentPrizeSummary.totalCount }}</strong>
      </div>
    </template>
  </div>
  <!-- 结果页：本轮中奖名单与作废重抽（默认折叠，点击左侧箭头展开） -->
  <button
    v-if="!pureMode && currentStatus === LotteryStatus.end && roundLuckyTargets.length && !roundPanelExpanded"
    class="fixed left-0 bottom-48 z-[90] round-panel-tab"
    title="本轮中奖名单"
    @click="roundPanelExpanded = true"
  >
    <SvgIcon name="arrow_right" size="24px" />
    <span class="round-panel-tab-text">本轮中奖名单</span>
    <span class="round-panel-tab-count">{{ roundLuckyTargets.length }}</span>
  </button>
  <div
    v-if="!pureMode && currentStatus === LotteryStatus.end && roundLuckyTargets.length && roundPanelExpanded"
    class="fixed left-8 bottom-36 z-[90] invalid-panel"
  >
    <div class="invalid-header">
      <div>
        <div class="invalid-title">
          本轮中奖名单
        </div>
        <div class="invalid-subtitle">
          已自动计入中奖名单；勾选要作废的名额，未勾选名额保留
        </div>
      </div>
      <div class="invalid-header-right">
        <div class="invalid-count-badge">
          {{ invalidSelectionIds.length }} / {{ roundLuckyTargets.length }}
        </div>
        <button class="round-collapse-btn" title="折叠本轮中奖名单" @click="roundPanelExpanded = false">
          <SvgIcon name="arrow_left" size="20px" />
        </button>
      </div>
    </div>

    <div class="invalid-toolbar">
      <button class="invalid-mini-btn" @click="selectAllInvalidSelection">
        全选
      </button>
      <button class="invalid-mini-btn" @click="clearInvalidSelection">
        清空
      </button>
    </div>

    <div class="invalid-list">
      <label v-for="p in roundLuckyTargets" :key="p.id" class="invalid-row" :class="{ 'is-selected': invalidSelectionIds.includes(p.id) }">
        <input
          type="checkbox"
          class="checkbox checkbox-sm checkbox-warning"
          :checked="invalidSelectionIds.includes(p.id)"
          @change="toggleInvalidSelection(p.id)"
        >
        <span class="invalid-uid">{{ p.uid }}</span>
        <span class="invalid-name">{{ p.name }}</span>
        <span class="invalid-row-status">已中奖</span>
      </label>
    </div>

    <div class="invalid-footer">
      <button
        class="invalid-confirm-btn"
        :disabled="invalidSelectionIds.length === 0"
        @click="quitLottery"
      >
        {{ invalidSelectionIds.length === 0 ? '请先勾选要作废的名额' : `作废所选名额（${invalidSelectionIds.length}人）` }}
      </button>
      <div class="invalid-hint">
        作废名额将进入「作废名额补抽」，可随时切换过去补抽
      </div>
      <button class="restart-round-btn" @click="openRestartDialog('round')">
        重启本轮抽奖（需管理员密码）
      </button>
    </div>
  </div>

  <!-- 作废名额补抽：存在待补作废名额时显示，默认折叠 -->
  <button
    v-if="!pureMode && pendingVoidGaps.length && !voidPanelExpanded"
    class="fixed left-0 bottom-[21rem] z-[90] round-panel-tab"
    title="作废名额补抽"
    @click="voidPanelExpanded = true"
  >
    <SvgIcon name="arrow_right" size="24px" />
    <span class="round-panel-tab-text">作废名额补抽</span>
    <span class="round-panel-tab-count">{{ pendingVoidGaps.length }}</span>
  </button>
  <div
    v-if="!pureMode && pendingVoidGaps.length && voidPanelExpanded && !(currentStatus === LotteryStatus.end && roundLuckyTargets.length && roundPanelExpanded)"
    class="fixed left-8 bottom-36 z-[90] invalid-panel"
  >
    <div class="invalid-header">
      <div>
        <div class="invalid-title">
          作废名额补抽
        </div>
        <div class="invalid-subtitle">
          勾选要补抽的作废名额（一次只补同一奖项），新名额归回原奖项原轮次
        </div>
      </div>
      <div class="invalid-header-right">
        <div class="invalid-count-badge">
          {{ voidGapSelection.length }} / {{ pendingVoidGaps.length }}
        </div>
        <button class="round-collapse-btn" title="折叠作废名额补抽" @click="voidPanelExpanded = false">
          <SvgIcon name="arrow_left" size="20px" />
        </button>
      </div>
    </div>

    <div class="invalid-toolbar">
      <button class="invalid-mini-btn" @click="selectAllVoidGaps">
        全选同一奖项
      </button>
      <button class="invalid-mini-btn" @click="clearVoidGaps">
        清空
      </button>
    </div>

    <div class="invalid-list">
      <label
        v-for="gap in pendingVoidGaps"
        :key="gap.recordId"
        class="invalid-row"
        :class="{ 'is-selected': voidGapSelection.includes(gap.recordId) }"
      >
        <input
          type="checkbox"
          class="checkbox checkbox-sm checkbox-warning"
          :checked="voidGapSelection.includes(gap.recordId)"
          @change="toggleVoidGap(gap.recordId)"
        >
        <span class="invalid-uid">{{ gap.prizeName }}</span>
        <span class="invalid-name">第{{ gap.roundIndex + 1 }}轮 · {{ gap.personUid }}{{ gap.personName }}</span>
        <span class="invalid-zone">{{ (gap.voidTime || gap.prizeTime || '').slice(5, 16) }}</span>
      </label>
    </div>

    <div class="invalid-footer">
      <button v-if="!isVoidRefillMode" class="invalid-confirm-btn" @click="switchToVoidRefill">
        切换到「作废名额补抽」（待补{{ pendingVoidGaps.length }}个）
      </button>
      <button v-else class="invalid-confirm-btn" @click="switchToPrize()">
        切回正常奖项
      </button>
      <div class="invalid-hint">
        切换后点击抽奖页「开始」即按勾选缺口补抽
      </div>
    </div>
  </div>

  <!-- 管理员密码确认弹窗：重启本轮 / 本奖项 / 全部抽奖 -->
  <div v-if="restartDialogType" class="restart-mask" @click.self="closeRestartDialog">
    <div class="restart-dialog">
      <div class="restart-dialog-title">
        {{ restartDialogTitle }}
      </div>
      <div class="restart-dialog-desc">
        {{ restartDialogDesc }}
      </div>
      <select
        v-if="restartDialogType === 'prize'"
        v-model="restartTargetPrizeId"
        class="restart-prize-select"
        :disabled="restartLoading"
      >
        <option v-if="!restartPrizeOptions.length" value="">暂无可选奖项</option>
        <option v-for="p in restartPrizeOptions" :key="p.id" :value="String(p.id)">
          {{ p.name }}（{{ p.isUsedCount }}/{{ p.count }}）
        </option>
      </select>
      <input
        v-model="restartPassword"
        type="password"
        class="restart-password-input"
        placeholder="请输入管理员密码"
        autocomplete="new-password"
        :disabled="restartLoading"
        @keyup.enter="confirmRestart"
      >
      <div v-if="restartError" class="restart-error">
        {{ restartError }}
      </div>
      <div class="restart-actions">
        <button class="restart-cancel-btn" :disabled="restartLoading" @click="closeRestartDialog">
          取消
        </button>
        <button class="restart-confirm-btn" :disabled="restartLoading || !restartPassword" @click="confirmRestart">
          {{ restartLoading ? '处理中...' : '确认重启' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
.prize-info-card {
    padding: 16px 24px;
    border-radius: 16px;
    background: rgba(30, 8, 8, 0.72);
    border: 1px solid rgba(255, 213, 79, 0.35);
    box-shadow: 0 0 24px rgba(255, 179, 0, 0.18);
    backdrop-filter: blur(6px);
    min-width: 220px;
}
.prize-progress-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 16px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid rgba(255, 213, 79, 0.18);
    font-size: 14px;
    line-height: 1.2;
}
.prize-progress-label {
    color: rgba(254, 243, 199, 0.75);
    white-space: nowrap;
}
.prize-progress-value {
    color: #ffe7a3;
    font-weight: 700;
    white-space: nowrap;
}
.logo-top-center {
    /* 标题居中时，LOGO 放在标题上方居中 */
    margin-top: 4px;
}
.logo-top-side {
    padding: 8px;
}
.logo-wrap {
    line-height: 0;
}
.logo-circle {
    overflow: hidden;
    border-radius: 9999px;
    box-shadow: 0 0 0 2px rgba(255, 213, 79, 0.5), 0 4px 16px rgba(0, 0, 0, 0.35);
}
.logo-circle :deep(img) {
    border-radius: 9999px;
    object-fit: cover;
}
.logo-original :deep(img) {
    border-radius: 12px;
    object-fit: contain;
}
.round-panel-tab {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 44px;
    min-height: 128px;
    padding: 12px 0;
    border: none;
    border-radius: 0 14px 14px 0;
    background: rgba(30, 8, 8, 0.82);
    color: #fde68a;
    box-shadow: 4px 0 20px rgba(0, 0, 0, 0.3), 0 0 16px rgba(255, 179, 0, 0.16);
    border: 1px solid rgba(255, 213, 79, 0.35);
    border-left: none;
    backdrop-filter: blur(8px);
    cursor: pointer;
    transition: background 0.15s ease, transform 0.15s ease;
}
.round-panel-tab:hover {
    background: rgba(78, 16, 16, 0.92);
}
.round-panel-tab-text {
    writing-mode: vertical-rl;
    letter-spacing: 2px;
    font-size: 13px;
    color: #ffe7a3;
}
.round-panel-tab-count {
    display: flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    height: 22px;
    padding: 0 5px;
    border-radius: 999px;
    background: rgba(255, 213, 79, 0.22);
    color: #ffd54f;
    font-size: 12px;
    font-weight: 700;
}
.invalid-header-right {
    display: flex;
    align-items: center;
    gap: 8px;
}
.round-collapse-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border-radius: 8px;
    border: 1px solid rgba(255, 213, 79, 0.35);
    background: rgba(120, 22, 22, 0.55);
    color: #fde68a;
    cursor: pointer;
}
.round-collapse-btn:hover {
    background: rgba(160, 32, 32, 0.9);
}
.invalid-panel {
    width: 380px;
    max-width: calc(100vw - 64px);
    padding: 16px;
    border-radius: 18px;
    background: rgba(30, 8, 8, 0.92);
    border: 1px solid rgba(255, 213, 79, 0.42);
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.35), 0 0 24px rgba(255, 179, 0, 0.18);
    backdrop-filter: blur(10px);
    display: flex;
    flex-direction: column;
    gap: 12px;
}
.invalid-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
}
.invalid-title {
    font-size: 16px;
    font-weight: 700;
    color: #ffd54f;
}
.invalid-subtitle {
    margin-top: 2px;
    font-size: 12px;
    color: rgba(255, 243, 224, 0.72);
}
.invalid-count-badge {
    flex-shrink: 0;
    padding: 2px 10px;
    border-radius: 999px;
    background: rgba(255, 213, 79, 0.16);
    border: 1px solid rgba(255, 213, 79, 0.35);
    color: #ffe7a3;
    font-size: 12px;
    font-weight: 600;
}
.invalid-toolbar {
    display: flex;
    gap: 8px;
}
.invalid-mini-btn {
    flex: 1;
    height: 30px;
    padding: 0 10px;
    border-radius: 8px;
    border: 1px solid rgba(255, 213, 79, 0.4);
    background: rgba(120, 22, 22, 0.65);
    color: #fde68a;
    font-size: 13px;
    cursor: pointer;
    transition: background 0.15s ease;
}
.invalid-mini-btn:hover {
    background: rgba(160, 32, 32, 0.92);
}
.invalid-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 27vh;
    overflow-y: auto;
    padding-right: 2px;
}
.invalid-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 8px;
    border: 1px solid transparent;
    cursor: pointer;
    transition: background 0.15s ease, border-color 0.15s ease;
}
.invalid-row:hover {
    background: rgba(255, 213, 79, 0.1);
}
.invalid-row.is-selected {
    background: rgba(255, 213, 79, 0.16);
    border-color: rgba(255, 213, 79, 0.35);
}
.invalid-uid {
    flex-shrink: 0;
    color: rgba(255, 243, 224, 0.65);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}
.invalid-name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: #fff;
    font-size: 14px;
}
.invalid-zone {
    flex-shrink: 0;
    color: rgba(255, 213, 79, 0.8);
    font-size: 12px;
}
.invalid-row-status {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(34, 197, 94, 0.18);
    border: 1px solid rgba(74, 222, 128, 0.35);
    color: #bbf7d0;
    font-size: 11px;
}
.invalid-footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
}
.invalid-confirm-btn {
    width: 100%;
    height: 42px;
    border: none;
    border-radius: 10px;
    background: linear-gradient(135deg, #ffb300, #f57c00);
    color: #3a0d0d;
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition: filter 0.15s ease, opacity 0.15s ease;
}
.invalid-confirm-btn:hover:not(:disabled) {
    filter: brightness(1.08);
}
.invalid-confirm-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
    background: rgba(255, 213, 79, 0.35);
    color: rgba(255, 243, 224, 0.75);
}
.invalid-hint {
    text-align: center;
    color: rgba(255, 243, 224, 0.65);
    font-size: 12px;
}
.restart-link-btn {
    padding: 3px 9px;
    border-radius: 8px;
    border: 1px solid rgba(255, 213, 79, 0.35);
    background: rgba(120, 22, 22, 0.5);
    color: #fde68a;
    font-size: 12px;
    line-height: 1.4;
    cursor: pointer;
    transition: background 0.15s ease;
}
.restart-link-btn:hover {
    background: rgba(160, 32, 32, 0.9);
}
.restart-link-danger {
    border-color: rgba(248, 113, 113, 0.55);
    color: #fecaca;
}
.restart-round-btn {
    width: 100%;
    height: 34px;
    border-radius: 9px;
    border: 1px solid rgba(248, 113, 113, 0.5);
    background: rgba(127, 29, 29, 0.45);
    color: #fecaca;
    font-size: 13px;
    cursor: pointer;
    transition: background 0.15s ease;
}
.restart-round-btn:hover {
    background: rgba(185, 28, 28, 0.75);
}
.restart-mask {
    position: fixed;
    inset: 0;
    z-index: 9999;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(0, 0, 0, 0.55);
    backdrop-filter: blur(4px);
}
.restart-dialog {
    width: 380px;
    max-width: calc(100vw - 48px);
    padding: 22px 22px 18px;
    border-radius: 18px;
    background: #2b0b0b;
    border: 1px solid rgba(255, 213, 79, 0.45);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.5), 0 0 28px rgba(255, 179, 0, 0.16);
    color: #fff3e0;
}
.restart-dialog-title {
    font-size: 19px;
    font-weight: 700;
    color: #ffd54f;
}
.restart-dialog-desc {
    margin-top: 8px;
    font-size: 13px;
    line-height: 1.65;
    color: rgba(255, 243, 224, 0.78);
}
.restart-prize-select {
    width: 100%;
    height: 40px;
    margin-top: 14px;
    padding: 0 10px;
    border-radius: 10px;
    border: 1px solid rgba(255, 213, 79, 0.35);
    background: rgba(0, 0, 0, 0.28);
    color: #fff3e0;
    font-size: 14px;
    outline: none;
}
.restart-prize-select option {
    background: #2b0b0b;
    color: #fff3e0;
}
.restart-password-input {
    width: 100%;
    height: 40px;
    margin-top: 14px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid rgba(255, 213, 79, 0.35);
    background: rgba(0, 0, 0, 0.28);
    color: #fff;
    font-size: 14px;
    outline: none;
    box-sizing: border-box;
}
.restart-password-input:focus {
    border-color: #ffd54f;
}
.restart-error {
    margin-top: 8px;
    color: #fca5a5;
    font-size: 12px;
}
.restart-actions {
    margin-top: 16px;
    display: flex;
    justify-content: flex-end;
    gap: 10px;
}
.restart-cancel-btn,
.restart-confirm-btn {
    height: 36px;
    padding: 0 16px;
    border-radius: 9px;
    font-size: 14px;
    cursor: pointer;
}
.restart-cancel-btn {
    border: 1px solid rgba(255, 213, 79, 0.3);
    background: transparent;
    color: #fde68a;
}
.restart-confirm-btn {
    border: none;
    background: linear-gradient(135deg, #ffb300, #f57c00);
    color: #3a0d0d;
    font-weight: 700;
}
.restart-confirm-btn:disabled,
.restart-cancel-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}
</style>