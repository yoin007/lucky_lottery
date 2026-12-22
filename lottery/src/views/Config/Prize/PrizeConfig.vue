<script setup lang='ts'>
import { computed, nextTick, ref } from 'vue'
import { Grip } from 'lucide-vue-next'
import { VueDraggable } from 'vue-draggable-plus'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave } from 'vue-router'
import { useToast } from 'vue-toast-notification'
import PageHeader from '@/components/PageHeader/index.vue'
import useStore from '@/store'
import { revokeActionAuthHeader, verifyAdminPasswordForAction } from '@/utils/auth'
import { appendLotteryLog } from '@/utils/lotteryLog'
import { beginPrizeConfigDraft, flushSnapshotNow, takeUnsavedPrizeDraft } from '@/utils/persistence'
import { getPendingVoidGaps, getPrizeRoundSummary, reconcilePrizeRounds } from '@/utils/winnerRecords'
import { usePrizeConfig } from './usePrizeConfig'

const {
    addPrize,
    resetDefault,
    delAll,
    delItem,
    prizeList,
    currentPrize,
    changePrizePerson,
    enablePrize,
    switchToTemporaryPrize,
    localImageList,
    applyRound,
    roundErrors,
    temporaryPrize,
    toggleTemporary,
    saveTemporary,
    resetTemporary,
} = usePrizeConfig()
const { t } = useI18n()
const toast = useToast()
const prizeConfigStore = useStore().prizeConfig
const personConfigStore = useStore().personConfig

// 奖项配置页采用草稿模式：修改期间不自动保存、不自动刷新抽奖页；只有点击“保存并刷新抽奖页”才落盘并生效
function buildPrizeDraftSnapshot() {
    return JSON.stringify({
        prize: prizeConfigStore.prizeConfig,
        persons: personConfigStore.personConfig,
    })
}
beginPrizeConfigDraft(buildPrizeDraftSnapshot)
onBeforeRouteLeave(() => {
    const pendingBaseline = takeUnsavedPrizeDraft()
    if (pendingBaseline) {
        try {
            const data = JSON.parse(pendingBaseline)
            prizeConfigStore.restorePrizeConfig(data?.prize)
            if (data?.persons)
                personConfigStore.restorePersonConfig(data.persons)
        }
        catch {}
    }
})

function onRoundChange(item: any) {
    applyRound(item)
    changePrizePerson(item)
    // 调整轮次配置后，仍按现有中奖记录重新对齐，避免名单与轮次进度脱节
    reconcilePrizeRounds(item, personConfigStore.personConfig.allPersonList)
}

/** 拖动排序后：同步奖项顺序，并让默认抽取顺序从新的第一位未抽完奖项开始；手动切换的奖项仍可随时优先 */
async function onPrizeDragEnd() {
    await nextTick()
    prizeList.value.forEach((item: any, idx: number) => {
        item.sort = idx + 1
    })
    const cur = currentPrize.value
    const curIsTemp = !!cur?.isTemporary || String(cur?.id ?? '') === ''
    // 临时奖项启用时不打断临时奖项；普通奖项按最新排序重新定位第一个未抽完的奖项
    if (!curIsTemp) {
        const next = prizeList.value.find((p: any) => {
            const total = Number(p.count) || 0
            const used = Number(p.isUsedCount) || 0
            return p.isShow !== false && !p.isUsed && (total <= 0 || used < total)
        })
        if (next) {
            prizeConfigStore.setCurrentPrize(next)
        }
    }
    await nextTick()
    toast.success('奖项顺序已更新，点击“保存并刷新抽奖页”后生效')
}

// 后端重启抽奖（需再次输入管理员密码）
const restartPrizeId = ref(String(prizeList.value[0]?.id || ''))
const prizeSummaries = computed(() => {
    const map = new Map<string, ReturnType<typeof getPrizeRoundSummary>>()
    prizeList.value.forEach((item: any) => {
        map.set(String(item.id), getPrizeRoundSummary(item, personConfigStore.personConfig.allPersonList || []))
    })
    return map
})
const temporarySummary = computed(() => getPrizeRoundSummary(temporaryPrize.value, personConfigStore.personConfig.allPersonList || []))
function getPrizeSummary(item: any) {
    return prizeSummaries.value.get(String(item.id)) || getPrizeRoundSummary(item, personConfigStore.personConfig.allPersonList || [])
}
const restartPassword = ref('')
const restartLoading = ref(false)
const restartMessage = ref('')
const restartError = ref('')

/** 待补抽的作废缺口（跨奖项，按作废时间排序） */
const pendingVoidGaps = computed(() => getPendingVoidGaps(personConfigStore.personConfig.allPersonList || []))
const currentIsVoidRefill = computed(() => !!currentPrize.value?.isVoidRefill)

/** 后台切换到「作废名额补抽」虚拟奖项，抽奖页当前奖项同步切换 */
async function switchToVoidRefillFromBackend() {
    const pending = pendingVoidGaps.value
    if (!pending.length) {
        toast.warning('当前没有待补抽的作废名额')
        return
    }
    prizeConfigStore.setCurrentVoidRefill(pending.length)
    toast.success(`已切换到「作废名额补抽」，待补${pending.length}个名额，点击“保存并刷新抽奖页”后生效`)
}

/** 从「作废名额补抽」切回第一个未抽完的正常奖项 */
async function switchBackFromVoidRefill() {
    const next = (prizeConfigStore.prizeConfig.prizeList || []).find((p: any) => {
        const total = Number(p.count) || 0
        const used = Number(p.isUsedCount) || 0
        return p.isShow !== false && !p.isUsed && (total <= 0 || used < total)
    })
    if (!next) {
        toast.warning('没有可切换的未抽完奖项')
        return
    }
    prizeConfigStore.setCurrentPrize(next)
    toast.success(`已切回“${next.name}”，点击“保存并刷新抽奖页”后生效`)
}
const restartPrizeOptions = computed(() => {
    const list: any[] = [...(prizeConfigStore.prizeConfig.prizeList || [])]
    const temp = prizeConfigStore.prizeConfig.temporaryPrize
    if (temp && temp.isShow && temp.id && !list.some((p: any) => String(p.id) === String(temp.id)))
        list.push(temp)
    return list
})
function resetPrizeProgress(prize: any) {
    if (!prize)
        return
    prize.isUsedCount = 0
    prize.isUsed = false
    if (prize.separateCount && Array.isArray(prize.separateCount.countList)) {
        prize.separateCount.countList.forEach((round: any) => {
            round.isUsedCount = 0
        })
    }
}
async function runBackendRestart(type: 'prize' | 'all') {
    restartMessage.value = ''
    restartError.value = ''
    if (type === 'prize' && !restartPrizeId.value) {
        restartError.value = '请选择需要重启的奖项'
        return
    }
    if (!restartPassword.value) {
        restartError.value = '请输入管理员密码'
        return
    }
    restartLoading.value = true
    const auth = await verifyAdminPasswordForAction(restartPassword.value)
    if (!auth.ok) {
        restartError.value = auth.message || '管理员密码错误'
        restartLoading.value = false
        return
    }
    try {
        if (type === 'prize') {
            const temp = prizeConfigStore.prizeConfig.temporaryPrize
            let target: any = (prizeConfigStore.prizeConfig.prizeList || []).find((p: any) => String(p.id) === String(restartPrizeId.value))
            let isTemporary = false
            if (!target && temp && temp.isShow && String(temp.id) === String(restartPrizeId.value)) {
                target = temp
                isTemporary = true
            }
            if (!target) {
                restartError.value = '请选择需要重启的奖项'
                return
            }
            const prizeName = target.name
            const { removed } = await personConfigStore.resetWinnersByPrize(target.id, prizeName)
            const currentIsTarget = String(currentPrize.value?.id) === String(target.id)
            if (isTemporary) {
                prizeConfigStore.resetTemporaryPrize()
                if (currentIsTarget || String(currentPrize.value?.id) === '') {
                    const first = prizeConfigStore.prizeConfig.prizeList[0]
                    if (first)
                        prizeConfigStore.setCurrentPrize(first)
                }
            }
            else {
                resetPrizeProgress(target)
                reconcilePrizeRounds(target, personConfigStore.personConfig.allPersonList || [])
                prizeConfigStore.updatePrizeConfig(target)
                if (currentIsTarget || currentPrize.value?.isUsed || !currentPrize.value)
                    prizeConfigStore.setCurrentPrize(target)
            }
            appendLotteryLog({
                action: 'restart-prize',
                prize: prizeName,
                count: removed,
                names: [],
                detail: `管理员在后台重启指定奖项“${prizeName}”，清除该奖项${removed}条中奖记录并重置抽取进度`,
                source: '后台管理',
            })
            restartMessage.value = `已重启“${prizeName}”抽奖，清除${removed}条中奖记录`
        }
        else {
            const { total } = await personConfigStore.clearAllWinners()
            prizeConfigStore.prizeConfig.prizeList.forEach((prize: any) => {
                resetPrizeProgress(prize)
                reconcilePrizeRounds(prize, personConfigStore.personConfig.allPersonList || [])
            })
            prizeConfigStore.resetTemporaryPrize()
            const first = prizeConfigStore.prizeConfig.prizeList[0]
            if (first)
                prizeConfigStore.setCurrentPrize(first)
            appendLotteryLog({
                action: 'restart-all',
                prize: '全部奖项',
                count: total,
                names: [],
                detail: `管理员在后台重启全部抽奖，清除全部${total}条中奖记录并重置所有奖项进度`,
                source: '后台管理',
            })
            restartMessage.value = `已重启全部抽奖，清除${total}条中奖记录并重置所有奖项`
        }
        const saveRes = await flushSnapshotNow(auth.authHeader)
        if (!saveRes.ok) {
            restartError.value = saveRes.message || '重置数据保存失败，请重试'
            restartMessage.value = ''
        }
        else {
            restartPassword.value = ''
        }
    }
    catch (e: any) {
        restartError.value = e?.message || '重启抽奖失败'
        restartMessage.value = ''
    }
    finally {
        await revokeActionAuthHeader(auth.authHeader)
        restartLoading.value = false
    }
}
</script>

<template>
  <div>
    <PageHeader :title="t('viewTitle.prizeManagement')">
      <template #buttons>
        <div class="flex w-full gap-3">
          <button class="btn btn-info btn-sm" @click="addPrize">
            {{ t('button.add') }}
          </button>
          <button class="btn btn-info btn-sm" @click="resetDefault">
            {{ t('button.resetDefault') }}
          </button>
          <button class="btn btn-error btn-sm" @click="delAll">
            {{ t('button.allDelete') }}
          </button>
        </div>
      </template>
      <template #alerts>
        <details class="w-full p-3 my-4 text-sm border rounded-lg border-info/40 bg-info/15 group">
          <summary class="flex items-center justify-between font-medium cursor-pointer list-none select-none">
            <span>奖项配置说明</span>
            <span class="text-xs opacity-70">
              点击展开 / 收起
              <span class="inline-block transition-transform group-open:rotate-180">▾</span>
            </span>
          </summary>
          <div class="mt-2 leading-relaxed text-base-content/85">
            每项奖项：总人数 P、轮数 M、每轮人数 N 需满足 P ≤ M×N；“允许重复中奖”开关默认关闭，关闭时已中奖人员不进入该奖项抽奖名单，开启后已中奖人员也可继续参与该奖项抽取；奖品未选图片时显示系统默认图片。<br>点击“切换到该奖项”后再点击左侧“保存并刷新抽奖页”即可让抽奖页生效；未抽完的轮次会保留，可随时切回继续。
          </div>
        </details>
      </template>
    </PageHeader>

    <!-- 预设奖项 -->
    <VueDraggable
      v-model="prizeList"
      :animation="150"
      handle=".handle"
      class="p-0 m-0"
      @end="onPrizeDragEnd"
    >
      <div
        v-for="item in prizeList" :key="item.id"
        class="flex flex-wrap items-end justify-center gap-6 py-4 border-b border-dashed border-base-300"
        :class="currentPrize.id === item.id ? 'rounded-xl border border-dotted border-amber-400' : null"
      >
        <label class="flex items-center justify-center px-2 handle form-control">
          <Grip class="w-8 h-8 cursor-move handle" />
        </label>
        <label class="form-control w-44">
          <span class="label-text">{{ t('table.prizeName') }}</span>
          <input
            v-model="item.name" type="text" :placeholder="t('placeHolder.name')"
            class="w-full input-sm input input-bordered"
          >
        </label>
        <label class="flex flex-col items-center gap-1 form-control" title="关闭时已中奖人员不进入本奖项抽奖名单；开启后已中奖人员可继续参与本奖项抽取">
          <span class="label-text">允许重复中奖</span>
          <div class="flex items-center gap-2">
            <input
              v-model="item.allowRepeat"
              type="checkbox"
              class="toggle toggle-sm toggle-secondary"
            >
            <span class="text-xs w-12" :class="item.allowRepeat ? 'text-success' : 'text-gray-400'">
              {{ item.allowRepeat ? '已开启' : '已关闭' }}
            </span>
          </div>
        </label>
        <label class="form-control w-24">
          <span class="label-text">总人数 P</span>
          <input
            v-model.number="item.count" type="number" min="0"
            class="w-full input-sm input input-bordered"
            @change="onRoundChange(item)"
          >
        </label>
        <label class="form-control w-20">
          <span class="label-text">轮数 M</span>
          <input
            v-model.number="item.roundCount" type="number" min="1"
            class="w-full input-sm input input-bordered"
            @change="onRoundChange(item)"
          >
        </label>
        <label class="form-control w-24">
          <span class="label-text">每轮 N</span>
          <input
            v-model.number="item.roundSize" type="number" min="1"
            class="w-full input-sm input input-bordered"
            @change="onRoundChange(item)"
          >
        </label>
        <div class="form-control w-72">
          <span class="label-text">
            轮次进度（已抽{{ getPrizeSummary(item).drawnCount }}/{{ getPrizeSummary(item).totalCount }}名额）
            <span v-if="roundErrors[String(item.id)]" class="text-xs text-red-400">⚠ {{ roundErrors[String(item.id)] }}</span>
          </span>
          <div class="flex flex-wrap gap-x-2 text-xs leading-5">
            <span>共{{ getPrizeSummary(item).totalRounds }}轮</span>
            <span class="text-success">已抽完{{ getPrizeSummary(item).completedRounds }}轮</span>
            <span class="text-info">
              {{ getPrizeSummary(item).inProgressRound ? `进行中第${getPrizeSummary(item).inProgressRound}轮` : '进行中0轮' }}
            </span>
            <span class="text-gray-400">未开始{{ getPrizeSummary(item).unstartedRounds }}轮</span>
            <span>剩余{{ getPrizeSummary(item).remainingCount }}名额</span>
            <span class="text-error">已作废{{ getPrizeSummary(item).voidCount }}名额</span>
            <span class="text-warning">待补抽{{ getPrizeSummary(item).pendingVoidCount }}名额</span>
            <span class="text-info">已补抽{{ getPrizeSummary(item).refilledCount }}名额</span>
            <span>正常未抽{{ getPrizeSummary(item).normalRemainingCount }}名额</span>
          </div>
          <div class="flex flex-wrap gap-1 mt-1">
            <div
              v-for="round in getPrizeSummary(item).rounds" :key="round.index"
              class="relative flex items-center justify-center w-10 h-8 text-xs tooltip bg-slate-600/60"
              :data-tip="`第${round.roundNo}轮：已抽${round.activeCount}/${round.count}，剩余${round.remaining}，作废${round.voidCount}（待补抽${round.pendingVoidCount}），已补抽${round.refilledCount}，正常未抽${round.normalRemaining}`"
            >
              <div
                class="absolute left-0 z-10 h-full bg-blue-300/80"
                :style="`width:${round.count ? Math.min(100, round.activeCount * 100 / round.count) : 0}%`"
              />
              <span class="relative z-20">{{ round.activeCount }}/{{ round.count }}</span>
            </div>
            <span v-if="!getPrizeSummary(item).rounds.length" class="text-xs text-gray-400">未设置轮次</span>
          </div>
        </div>
                <label class="form-control w-44">
          <span class="label-text">{{ t('table.image') }}</span>
          <select v-model="item.picture" class="w-full truncate select select-warning select-sm">
            <option :value="{ id: '', name: '', url: '' }">使用系统默认图</option>
            <option v-for="picItem in localImageList" :key="picItem.id" :title="picItem.name" class="w-full max-w-full" :value="picItem">
              {{ picItem.name }}
            </option>
          </select>
        </label>
        <button
          class="btn btn-success btn-xs"
          :title="String(currentPrize.id) === String(item.id) ? '当前奖项，点击保存并刷新抽奖页后生效' : '切换到该奖项，未完成的轮次可继续抽取'"
          @click="enablePrize(item)"
        >
          {{ item.isUsed ? '已抽完' : (String(currentPrize.id) === String(item.id) ? '当前奖项' : '切换到该奖项') }}
        </button>
        <button class="btn btn-error btn-xs" @click="delItem(item)">
          {{ t('button.delete') }}
        </button>
      </div>
    </VueDraggable>

    <!-- 临时奖项（从抽奖页迁移到后端管理） -->
    <div class="p-5 mt-8 border rounded-xl border-amber-500/40 bg-base-200">
      <div class="flex items-center justify-between mb-4">
        <div>
          <h3 class="text-lg font-bold text-amber-300">
            临时奖项
          </h3>
          <p class="text-xs text-gray-400">
            临时奖项在抽奖页只展示，不显示任何配置按钮；可单独设置“未中奖人员中抽取”或“全员参与”
          </p>
        </div>
        <div class="flex items-center gap-3">
          <label class="flex items-center gap-2 cursor-pointer">
            <span>启用临时奖项</span>
            <input
              type="checkbox" :checked="temporaryPrize.isShow" class="toggle toggle-warning"
              @change="toggleTemporary(($event.target as HTMLInputElement).checked)"
            >
          </label>
        </div>
      </div>
      <div class="flex flex-wrap gap-4 items-end">
        <label class="form-control w-44">
          <span class="label-text">奖项名称</span>
          <input v-model="temporaryPrize.name" type="text" class="w-full input-sm input input-bordered" placeholder="如：幸运奖">
        </label>
        <label class="form-control w-28">
          <span class="label-text">抽取人数</span>
          <input v-model.number="temporaryPrize.count" type="number" min="1" class="w-full input-sm input input-bordered">
        </label>
        <label class="form-control w-52">
          <span class="label-text">抽取范围</span>
          <select v-model="temporaryPrize.drawScope" class="w-full select select-bordered select-sm">
            <option value="notWin">未中奖人员中抽取</option>
            <option value="all">全员参与</option>
          </select>
        </label>
        <label class="form-control w-52">
          <span class="label-text">奖品图片</span>
          <select v-model="temporaryPrize.picture" class="w-full truncate select select-bordered select-sm">
            <option :value="{ id: '', name: '', url: '' }">使用系统默认图</option>
            <option v-for="picItem in localImageList" :key="picItem.id" :value="picItem">{{ picItem.name }}</option>
          </select>
        </label>
        <label class="flex items-center gap-2 cursor-pointer" title="开启后已中奖人员也可继续参与临时奖项抽取">
          <span>允许重复中奖</span>
          <input
            v-model="temporaryPrize.allowRepeat"
            type="checkbox"
            class="toggle toggle-sm toggle-warning"
          >
          <span class="text-xs" :class="temporaryPrize.allowRepeat ? 'text-success' : 'text-gray-400'">
            {{ temporaryPrize.allowRepeat ? '已开启' : '已关闭' }}
          </span>
        </label>
        <div class="text-sm text-gray-300 leading-6">
          <div>
            共{{ temporarySummary.totalRounds }}轮｜已抽完{{ temporarySummary.completedRounds }}轮｜
            {{ temporarySummary.inProgressRound ? `进行中第${temporarySummary.inProgressRound}轮` : '进行中0轮' }}｜未开始{{ temporarySummary.unstartedRounds }}轮
          </div>
          <div>
            已抽{{ temporarySummary.drawnCount }}/{{ temporarySummary.totalCount }}名额｜剩余{{ temporarySummary.remainingCount }}名额｜已作废{{ temporarySummary.voidCount }}名额
          </div>
        </div>
        <button class="btn btn-warning btn-sm" @click="saveTemporary">
          保存临时奖项
        </button>
        <button class="btn btn-success btn-sm" @click="switchToTemporaryPrize">
          切换到该奖项
        </button>
        <button class="btn btn-outline btn-sm" @click="resetTemporary">
          清空临时奖项
        </button>
      </div>
    </div>

    <!-- 作废名额补抽（虚拟奖项，不占用任何奖项名额） -->
    <div class="p-5 mt-8 border rounded-xl border-warning/40 bg-base-200">
      <div class="flex items-center justify-between mb-3">
        <div>
          <h3 class="text-lg font-bold text-amber-300">
            作废名额补抽
          </h3>
          <p class="mt-1 text-xs text-gray-400">
            所有作废产生的名额汇总为一个可自由切换的临时奖项；补抽出的名额归回原奖项原轮次，奖项总名额不变。抽奖页左侧也可直接切换并勾选要补的缺口。
          </p>
        </div>
        <div class="flex items-center gap-2">
          <button
            class="btn btn-warning btn-sm"
            :disabled="!pendingVoidGaps.length || currentIsVoidRefill"
            @click="switchToVoidRefillFromBackend"
          >
            切换到作废名额补抽（待补{{ pendingVoidGaps.length }}）
          </button>
          <button
            class="btn btn-outline btn-sm"
            :disabled="!currentIsVoidRefill"
            @click="switchBackFromVoidRefill"
          >
            切回正常奖项
          </button>
        </div>
      </div>
      <div v-if="pendingVoidGaps.length" class="overflow-x-auto">
        <table class="table table-sm">
          <thead>
            <tr>
              <th>奖项</th>
              <th>轮次</th>
              <th>原作废人</th>
              <th>作废时间</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="gap in pendingVoidGaps" :key="gap.recordId">
              <td>{{ gap.prizeName }}</td>
              <td>第{{ gap.roundIndex + 1 }}轮</td>
              <td>{{ gap.personUid }}{{ gap.personName }}</td>
              <td>{{ gap.voidTime || gap.prizeTime }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-else class="text-sm text-gray-400">
        当前没有待补抽的作废名额。
      </p>
    </div>

    <!-- 重启抽奖（需管理员密码） -->
    <div class="p-5 mt-8 border rounded-xl border-red-500/40 bg-base-200">
      <div class="mb-4">
        <h3 class="text-lg font-bold text-red-300">
          重启抽奖
        </h3>
        <p class="mt-1 text-xs text-gray-400">
          清除该奖项全部中奖、作废、补抽、领取记录，并把已抽名额、轮次和名额进度清零，从零开始抽奖；操作前需输入管理员密码确认；操作记录会保留在日志中，重启后抽奖页和中奖名单页会自动同步刷新。
        </p>
      </div>
      <div class="flex flex-wrap gap-4 items-end">
        <label class="form-control w-72">
          <span class="label-text">选择奖项</span>
          <select v-model="restartPrizeId" class="w-full select select-bordered select-sm" :disabled="restartLoading">
            <option v-if="!restartPrizeOptions.length" value="">暂无可选奖项</option>
            <option v-for="p in restartPrizeOptions" :key="p.id" :value="String(p.id)">
              {{ p.name }}（{{ p.isUsedCount }}/{{ p.count }}）
            </option>
          </select>
        </label>
        <label class="form-control w-64">
          <span class="label-text">管理员密码</span>
          <input
            v-model="restartPassword"
            type="password"
            class="w-full input input-bordered input-sm"
            placeholder="请输入管理员密码"
            autocomplete="new-password"
            :disabled="restartLoading"
            @keyup.enter="runBackendRestart('prize')"
          >
        </label>
        <button class="btn btn-warning btn-sm" :disabled="restartLoading || !restartPrizeId" @click="runBackendRestart('prize')">
          {{ restartLoading ? '处理中...' : '重启指定奖项' }}
        </button>
        <button class="btn btn-error btn-sm" :disabled="restartLoading" @click="runBackendRestart('all')">
          {{ restartLoading ? '处理中...' : '重启全部奖项' }}
        </button>
      </div>
      <p v-if="restartMessage" class="mt-3 text-sm text-success">
        {{ restartMessage }}
      </p>
      <p v-if="restartError" class="mt-3 text-sm text-error">
        {{ restartError }}
      </p>
    </div>
  </div>
</template>

<style lang='scss' scoped></style>