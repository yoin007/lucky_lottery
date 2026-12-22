<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { computed } from 'vue'
import PageHeader from '@/components/PageHeader/index.vue'
import useStore from '@/store'

const globalConfig = useStore().globalConfig
const personConfig = useStore().personConfig
const { getGlobalConfig: cfg } = storeToRefs(globalConfig)
const { getAllPersonList: allPersonList } = storeToRefs(personConfig)

const zoneStats = computed(() => {
    const map = new Map<string, { total: number, winners: number }>()
    for (const p of allPersonList.value) {
        const z = (p.zone || '').trim() || '（未分区）'
        if (!map.has(z)) {
            map.set(z, { total: 0, winners: 0 })
        }
        const s = map.get(z)!
        s.total++
        if (p.isWin) {
            s.winners++
        }
    }
    return Array.from(map.entries()).map(([zone, s]) => ({ zone, ...s }))
})

const selected = computed(() => cfg.value.zoneFilter || [])

function toggle(zone: string) {
    if (selected.value.includes(zone)) {
        cfg.value.zoneFilter = selected.value.filter(z => z !== zone)
    }
    else {
        cfg.value.zoneFilter = [...selected.value, zone]
    }
}
function selectAll() {
    cfg.value.zoneFilter = zoneStats.value.map(z => z.zone)
}
function clearAll() {
    cfg.value.zoneFilter = []
}
</script>

<template>
  <div class="w-4/5">
    <PageHeader title="分区显示">
      <template #buttons>
        <div class="flex gap-2">
          <button class="btn btn-sm btn-outline btn-warning" @click="selectAll">
            全选
          </button>
          <button class="btn btn-sm btn-outline" @click="clearAll">
            清空（=全部分区）
          </button>
        </div>
      </template>
      <template #alerts>
        <div class="w-full my-4 alert alert-info">
          <span>抽奖页默认显示全部分区；勾选后，抽奖页只显示并只从选中分区的人员中抽取。分区来源于名单 Excel 的“分区 / zone”列。</span>
        </div>
      </template>
    </PageHeader>

    <table class="table table-sm w-full max-w-2xl">
      <thead>
        <tr>
          <th>选择</th>
          <th>分区</th>
          <th>总人数</th>
          <th>已中奖</th>
          <th>未中奖</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="z in zoneStats" :key="z.zone">
          <td>
            <input type="checkbox" class="checkbox checkbox-warning checkbox-sm" :checked="selected.includes(z.zone)" @change="toggle(z.zone)">
          </td>
          <td>{{ z.zone }}</td>
          <td>{{ z.total }}</td>
          <td>{{ z.winners }}</td>
          <td>{{ z.total - z.winners }}</td>
        </tr>
        <tr v-if="zoneStats.length === 0">
          <td colspan="5" class="text-center text-gray-400">
            暂无名单数据
          </td>
        </tr>
      </tbody>
    </table>
    <p class="mt-4 text-sm text-gray-400">
      当前生效的分区：
      <span v-if="selected.length === 0">全部分区</span>
      <span v-else>{{ selected.join('、') }}</span>
    </p>
  </div>
</template>

<style scoped></style>