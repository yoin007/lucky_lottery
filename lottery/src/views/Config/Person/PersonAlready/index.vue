<script setup lang='ts'>
import PageHeader from '@/components/PageHeader/index.vue'
import { useViewModel } from './useViewModel'

const {
    keyword,
    prizeFilter,
    prizeOptions,
    filteredRows,
    activeRows,
    voidRows,
    claimedCount,
    unclaimedCount,
    summary,
    pendingVoidGaps,
    selectedKeys,
    allSelected,
    selectedCount,
    toggleRow,
    toggleAll,
    invalidateSelected,
    invalidateOne,
    claimTarget,
    claimPhotoDataUrl,
    claimPhotoName,
    claimPhotoLoading,
    claimSubmitting,
    claimError,
    openClaim,
    closeClaim,
    onClaimPhotoChange,
    clearClaimPhoto,
    confirmClaim,
    claimQrVisible,
    claimQrUrl,
    claimQrData,
    claimQrHasPwd,
    claimQrLoading,
    claimQrError,
    openClaimQr,
    closeClaimQr,
} = useViewModel()
</script>

<template>
  <div class="h-full pb-8">
    <PageHeader title="中奖名单">
      <template #buttons>
        <div class="flex flex-wrap items-center gap-2">
          <select v-model="prizeFilter" class="w-40 select select-bordered select-sm">
            <option value="">
              全部奖项
            </option>
            <option v-for="p in prizeOptions" :key="p.id" :value="p.id">
              {{ p.name }}（{{ p.count }}）
            </option>
          </select>
          <input
            v-model="keyword"
            type="text"
            placeholder="按编号/姓名快速定位..."
            class="input input-bordered input-sm w-48"
          >
          <button
            class="btn btn-sm"
            :disabled="filteredRows.length === 0"
            @click="toggleAll"
          >
            {{ allSelected ? '取消全选' : '全选' }}
          </button>
          <button
            class="btn btn-error btn-sm"
            :disabled="selectedCount === 0"
            @click="invalidateSelected"
          >
            作废所选{{ selectedCount ? `（${selectedCount}）` : '' }}
          </button>
          <button class="btn btn-sm btn-outline" @click="openClaimQr">
            手机领奖二维码
          </button>
        </div>
      </template>
    </PageHeader>

    <div class="flex flex-wrap items-center justify-between gap-2 mb-3 text-sm opacity-80">
      <span>
        有效中奖<strong class="text-success">{{ summary.activeSlots }}</strong>个名额（{{ summary.activePeople }}人），已领取<strong class="text-success">{{ claimedCount }}</strong>个，未领取<strong class="text-info">{{ unclaimedCount }}</strong>个，已作废<strong class="text-error">{{ summary.voidSlots }}</strong>个，其中待补抽<strong class="text-warning">{{ pendingVoidGaps.length }}</strong>个；已领取的名额不能作废。
      </span>
      <span>作废产生的名额不会在当前轮次自动补齐，请到抽奖页或奖项配置页切换到「作废名额补抽」统一补抽</span>
    </div>

    <div class="flex gap-2 mb-3 text-xs">
      <span class="badge badge-info badge-outline">未领取 {{ unclaimedCount }}</span>
      <span class="badge badge-success">已领取 {{ claimedCount }}</span>
      <span class="badge badge-error badge-outline">已作废 {{ voidRows.length }}</span>
    </div>

    <div class="overflow-x-auto border rounded-xl border-base-300 bg-base-200">
      <table class="w-full table table-sm">
        <thead>
          <tr>
            <th class="w-12">
              <input
                type="checkbox"
                class="checkbox checkbox-sm"
                :checked="allSelected"
                :disabled="activeRows.length === 0"
                @change="toggleAll"
              >
            </th>
            <th>编号</th>
            <th>姓名</th>
            <th>分区</th>
            <th>部门</th>
            <th>职务</th>
            <th>中奖奖项</th>
            <th>轮次</th>
            <th>来源</th>
            <th>中奖时间</th>
            <th>领取状态</th>
            <th class="min-w-32">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="filteredRows.length === 0">
            <td colspan="12" class="py-10 text-center opacity-60">
              暂无中奖记录
            </td>
          </tr>
          <tr
            v-for="row in filteredRows"
            :key="row.key"
            class="hover:bg-base-300/40"
            :class="{ 'opacity-55': row.voided }"
          >
            <td>
              <input
                type="checkbox"
                class="checkbox checkbox-sm"
                :checked="!row.voided && !row.claimed && selectedKeys.includes(row.key)"
                :disabled="row.voided || row.claimed"
                :title="row.claimed ? '已领取奖品，不能作废' : ''"
                @change="toggleRow(row.key)"
              >
            </td>
            <td>{{ row.uid }}</td>
            <td class="font-semibold" :class="{ 'line-through': row.voided }">
              {{ row.name }}
            </td>
            <td>{{ row.zone }}</td>
            <td>{{ row.department }}</td>
            <td>{{ row.identity }}</td>
            <td>
              <span class="badge badge-warning badge-outline">{{ row.prizeName }}</span>
            </td>
            <td class="whitespace-nowrap">
              {{ row.roundIndex >= 0 ? `第${row.roundIndex + 1}轮` : '-' }}
            </td>
            <td class="whitespace-nowrap">
              <span v-if="row.refillOf" class="badge badge-info badge-outline">{{ row.sourceText }}</span>
              <span v-else class="text-xs opacity-70">{{ row.sourceText }}</span>
            </td>
            <td class="whitespace-nowrap">
              {{ row.prizeTime }}
            </td>
            <td class="whitespace-nowrap">
              <div class="flex flex-col items-start gap-1">
                <span v-if="row.voided" class="badge badge-error">已作废</span>
                <span v-else-if="row.claimed" class="badge badge-success">已领取</span>
                <span v-else class="badge badge-info badge-outline">未领取</span>
                <div v-if="row.voided && row.voidTime" class="text-xs opacity-70">
                  {{ row.voidTime }}
                </div>
                <div v-if="row.claimed && row.claimTime" class="text-xs opacity-80">
                  领取：{{ row.claimTime }}
                </div>
                <a
                  v-if="row.claimed && row.claimPhoto"
                  :href="row.claimPhoto"
                  target="_blank"
                  rel="noopener"
                  title="点击查看领取照片原图"
                >
                  <img :src="row.claimPhoto" class="object-cover w-10 h-10 border rounded border-base-300" alt="领取照片">
                </a>
                <span v-else-if="row.claimed" class="text-xs opacity-60">未上传照片</span>
              </div>
            </td>
            <td>
              <div class="flex flex-wrap gap-1">
                <button
                  v-if="!row.voided"
                  class="btn btn-xs"
                  :class="row.claimed ? 'btn-disabled btn-success' : 'btn-success btn-outline'"
                  :title="row.claimed ? '该奖品已领取' : '确认领取奖品（可上传领取照片）'"
                  @click="openClaim(row)"
                >
                  {{ row.claimed ? '已领取' : '奖品领取' }}
                </button>
                <button
                  v-if="!row.voided"
                  class="btn btn-xs btn-error btn-outline"
                  :disabled="row.claimed"
                  :title="row.claimed ? '已领取奖品，不能作废' : ''"
                  @click="invalidateOne(row)"
                >
                  作废
                </button>
                <span v-if="row.voided" class="text-xs opacity-70">已作废</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- 奖品领取弹窗（可上传一张领取照片，非必须；支持直接拍照或选图） -->
    <div
      v-if="claimTarget"
      class="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60"
      @click.self="closeClaim"
    >
      <div class="w-full max-w-lg border shadow-2xl rounded-2xl border-base-300 bg-base-100">
        <div class="p-5 border-b border-base-300">
          <h3 class="text-lg font-bold">
            奖品领取确认
          </h3>
          <p class="mt-1 text-sm opacity-80">
            {{ claimTarget.uid }} {{ claimTarget.name }} · {{ claimTarget.prizeName }}
            <span v-if="claimTarget.roundIndex >= 0">（第{{ claimTarget.roundIndex + 1 }}轮）</span>
          </p>
        </div>
        <div class="p-5 space-y-4">
          <div class="text-sm opacity-80">
            领取照片（非必须）：可以直接拍照，也可以从相册选择图片。
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <label class="btn btn-sm btn-outline">
              拍照
              <input type="file" accept="image/*" capture="environment" class="hidden" @change="onClaimPhotoChange">
            </label>
            <label class="btn btn-sm btn-outline">
              选择图片
              <input type="file" accept="image/*" class="hidden" @change="onClaimPhotoChange">
            </label>
            <button v-if="claimPhotoDataUrl" class="btn btn-sm btn-ghost text-error" @click="clearClaimPhoto">
              移除照片
            </button>
            <span v-if="claimPhotoLoading" class="text-xs opacity-70">图片处理中…</span>
          </div>
          <div v-if="claimPhotoDataUrl" class="flex items-center gap-3">
            <img :src="claimPhotoDataUrl" class="object-cover border rounded-lg w-36 h-36 border-base-300" alt="领取照片预览">
            <span class="text-xs break-all opacity-70">{{ claimPhotoName }}</span>
          </div>
          <div class="p-2 text-xs rounded-lg text-warning bg-warning/10">
            确认领取后，该名额会标记为「已领取」，不能再作废。
          </div>
          <div v-if="claimError" class="p-2 text-sm rounded-lg text-error bg-error/10">
            {{ claimError }}
          </div>
        </div>
        <div class="flex justify-end gap-2 p-4 border-t border-base-300">
          <button class="btn btn-sm" :disabled="claimSubmitting" @click="closeClaim">
            取消
          </button>
          <button class="btn btn-sm btn-success" :disabled="claimSubmitting || claimPhotoLoading" @click="confirmClaim">
            {{ claimSubmitting ? '提交中…' : '确认领取' }}
          </button>
        </div>
      </div>
    </div>

    <!-- 手机领奖二维码 -->
    <div
      v-if="claimQrVisible"
      class="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60"
      @click.self="closeClaimQr"
    >
      <div class="w-full max-w-sm border shadow-2xl rounded-2xl border-base-300 bg-base-100">
        <div class="p-5 border-b border-base-300">
          <h3 class="text-lg font-bold">
            手机领奖页二维码
          </h3>
          <p class="mt-1 text-xs opacity-75">
            手机扫码打开领奖页，仅支持领取奖品；可按奖项或编号筛选。手机端需输入「领奖授权密码」后方可进入，电脑与手机需在同一局域网。
          </p>
        </div>
        <div class="flex flex-col items-center gap-3 p-5">
          <div v-if="claimQrLoading" class="py-10 text-sm opacity-70">
            正在生成二维码…
          </div>
          <div v-else-if="claimQrError" class="py-10 text-sm text-center text-error">
            {{ claimQrError }}
          </div>
          <template v-else>
            <img v-if="claimQrData" :src="claimQrData" alt="手机领奖二维码" class="block border rounded-lg w-60 h-60 border-base-300">
            <div class="w-full p-2 text-xs break-all select-all rounded bg-base-200">
              {{ claimQrUrl }}
            </div>
            <div v-if="!claimQrHasPwd" class="w-full p-2 text-xs rounded-lg text-warning bg-warning/10">
              尚未设置领奖授权密码，手机扫码后无法进入领奖页。请先到「密码与安全」中设置领奖授权密码。
            </div>
          </template>
        </div>
        <div class="flex justify-end p-4 border-t border-base-300">
          <button class="btn btn-sm" @click="closeClaimQr">
            关闭
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
</style>