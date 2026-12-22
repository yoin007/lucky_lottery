<!-- eslint-disable vue/no-parsing-error -->
<script setup lang='ts'>
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import DaiysuiTable from '@/components/DaiysuiTable/index.vue'
import CustomDialog from '@/components/Dialog/index.vue'
import CustomDrawer from '@/components/Drawer/index.vue'
import PageHeader from '@/components/PageHeader/index.vue'
import SinglePersonContent from './components/SinglePerson.vue'
import { useViewModel } from './useViewModel'

const resetDataDialogRef = ref()
const delAllDataDialogRef = ref()
const exportInputFileRef = ref()
const addOnePersonDrawerRef = ref()
const {
    resetData,
    deleteAll,
    handleFileChange,
    exportData,
    addOnePerson,
    singlePersonData,
    alreadyPersonList,
    allPersonList,
    tableColumnList,
    downloadTemplate,
} = useViewModel({ exportInputFileRef })
const { t } = useI18n()
const limitType = '.xlsx,.xls'

// 名单筛选
const filterKeyword = ref('')
const filterZone = ref('')
const filterDepartment = ref('')
const filterIdentity = ref('')
const filterWin = ref('')

function uniqueValues(key: 'zone' | 'department' | 'identity') {
    const set = new Set<string>()
    for (const p of allPersonList.value as any[]) {
        const v = String(p?.[key] ?? '').trim()
        if (v)
            set.add(v)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-CN'))
}
const zoneOptions = computed(() => uniqueValues('zone'))
const departmentOptions = computed(() => uniqueValues('department'))
const identityOptions = computed(() => uniqueValues('identity'))

const filteredPersonList = computed(() => {
    const keyword = filterKeyword.value.trim().toLowerCase()
    return (allPersonList.value as any[]).filter((p) => {
        if (filterZone.value && String(p.zone ?? '').trim() !== filterZone.value)
            return false
        if (filterDepartment.value && String(p.department ?? '').trim() !== filterDepartment.value)
            return false
        if (filterIdentity.value && String(p.identity ?? '').trim() !== filterIdentity.value)
            return false
        if (filterWin.value === 'win' && !p.isWin)
            return false
        if (filterWin.value === 'notWin' && p.isWin)
            return false
        if (keyword) {
            const haystack = [
                p.uid,
                p.name,
                p.zone,
                p.department,
                p.identity,
                p.remark,
                ...(Array.isArray(p.prizeName) ? p.prizeName : []),
            ].map(v => String(v ?? '').toLowerCase()).join(' ')
            if (!haystack.includes(keyword))
                return false
        }
        return true
    })
})
const hasActiveFilter = computed(() => !!(filterKeyword.value.trim() || filterZone.value || filterDepartment.value || filterIdentity.value || filterWin.value))
function clearFilters() {
    filterKeyword.value = ''
    filterZone.value = ''
    filterDepartment.value = ''
    filterIdentity.value = ''
    filterWin.value = ''
}
</script>

<template>
  <CustomDialog
    ref="resetDataDialogRef"
    :title="t('dialog.titleTip')"
    :desc="t('dialog.dialogResetWinner')"
    :submit-func="resetData"
  />
  <CustomDialog
    ref="delAllDataDialogRef"
    :title="t('dialog.titleTip')"
    :desc="t('dialog.dialogDelAllPerson')"
    :submit-func="deleteAll"
  />
  <CustomDrawer ref="addOnePersonDrawerRef">
    <template #content>
      <SinglePersonContent
        v-model:single-person-data="singlePersonData"
        :add-one-person-drawer-ref="addOnePersonDrawerRef"
        :add-one-person="addOnePerson"
      />
    </template>
  </CustomDrawer>

  <div class="min-w-1000px">
    <PageHeader :title="t('viewTitle.personManagement')">
      <template #buttons>
        <div class="flex gap-3">
          <button class="btn btn-error btn-sm" @click="delAllDataDialogRef.showDialog()">
            {{ t('button.allDelete') }}
          </button>
          <div class="tooltip tooltip-bottom" :data-tip="t('tooltip.downloadTemplateTip')">
            <button class="no-underline btn btn-secondary btn-sm" @click="downloadTemplate">
              {{ t('button.downloadTemplate') }}
            </button>
            <!-- <a
              class="no-underline btn btn-secondary btn-sm" :download="t('data.xlsxName')" target="_blank"
              :href="`${baseUrl}${t('data.xlsxName')}`"
            >{{ t('button.downloadTemplate') }}</a> -->
          </div>
          <div class="">
            <label for="explore">
              <div class="tooltip tooltip-bottom" :data-tip="t('tooltip.uploadExcelTip')">
                <input
                  id="explore" ref="exportInputFileRef" type="file" class="" style="display: none"
                  :accept="limitType" @change="handleFileChange"
                >

                <span class="btn btn-primary btn-sm">{{ t('button.importData') }}</span>
              </div>
            </label>
          </div>
          <button class="btn btn-error btn-sm" @click="resetDataDialogRef.showDialog()">
            {{ t('button.resetData') }}
          </button>
          <button class="btn btn-accent btn-sm" @click="exportData">
            {{ t('button.exportResult') }}
          </button>
          <button class="btn btn-neutral btn-sm" @click="addOnePersonDrawerRef.showDrawer()">
            {{ t('button.add') }}
          </button>
          <div>
            <span>{{ t('table.luckyPeopleNumber') }}:</span>
            <span>{{ alreadyPersonList.length }}</span>
            <span>&nbsp;/&nbsp;</span>
            <span>{{ allPersonList.length }}</span>
          </div>
        </div>
      </template>
    </PageHeader>

    <!-- 名单筛选 -->
    <div class="flex flex-wrap items-end gap-3 p-4 mb-4 border rounded-xl bg-base-200 border-base-300">
      <label class="form-control">
        <span class="label-text text-xs">关键词</span>
        <input
          v-model="filterKeyword"
          type="text"
          class="w-56 input input-bordered input-sm"
          placeholder="编号/姓名/分区/部门/职务/备注"
        >
      </label>
      <label class="form-control">
        <span class="label-text text-xs">分区</span>
        <select v-model="filterZone" class="w-36 select select-bordered select-sm">
          <option value="">全部分区</option>
          <option v-for="v in zoneOptions" :key="v" :value="v">{{ v }}</option>
        </select>
      </label>
      <label class="form-control">
        <span class="label-text text-xs">部门</span>
        <select v-model="filterDepartment" class="w-40 select select-bordered select-sm">
          <option value="">全部部门</option>
          <option v-for="v in departmentOptions" :key="v" :value="v">{{ v }}</option>
        </select>
      </label>
      <label class="form-control">
        <span class="label-text text-xs">职务</span>
        <select v-model="filterIdentity" class="w-36 select select-bordered select-sm">
          <option value="">全部职务</option>
          <option v-for="v in identityOptions" :key="v" :value="v">{{ v }}</option>
        </select>
      </label>
      <label class="form-control">
        <span class="label-text text-xs">中奖状态</span>
        <select v-model="filterWin" class="w-32 select select-bordered select-sm">
          <option value="">全部</option>
          <option value="win">已中奖</option>
          <option value="notWin">未中奖</option>
        </select>
      </label>
      <button class="btn btn-outline btn-sm" :disabled="!hasActiveFilter" @click="clearFilters">
        清空筛选
      </button>
      <div class="ml-auto pb-1 text-sm text-gray-400">
        筛选结果 <span class="font-semibold text-primary">{{ filteredPersonList.length }}</span> / 共 {{ allPersonList.length }} 人
      </div>
    </div>

    <DaiysuiTable :table-columns="tableColumnList" :data="filteredPersonList" />
  </div>
</template>

<style lang='scss' scoped></style>
