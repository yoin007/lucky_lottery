<script setup lang='ts'>
import type { IImage } from '@/types/storeType'
import localforage from 'localforage'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { v4 as uuidv4 } from 'uuid'
import useStore from '@/store'

const globalConfig = useStore().globalConfig
const personConfig = useStore().personConfig
const { getGlobalConfig: cfg, getImageList: imageList } = storeToRefs(globalConfig)
const { getAllPersonList: allPersonList } = storeToRefs(personConfig)

const imageDbStore = localforage.createInstance({ name: 'imgStore' })
const emptyImage: IImage = { id: '', name: '', url: '' }

/** 名单中出现过的全部分区 */
const zoneOptions = computed(() => {
    const set = new Set<string>()
    for (const p of allPersonList.value) {
        if (p.zone && p.zone.trim()) {
            set.add(p.zone.trim())
        }
    }
    return Array.from(set)
})

async function uploadImage(file: File, target: 'logo' | 'background') {
    if (!file.type.startsWith('image/')) {
        // eslint-disable-next-line no-alert
        alert('请选择图片文件')
        return
    }
    const id = uuidv4()
    await imageDbStore.setItem(id, { data: file, fileName: file.name })
    const item: IImage = { id, name: file.name, url: 'Storage' }
    globalConfig.addImage(item)
    if (target === 'logo') {
        cfg.value.logo = item
    }
    else {
        cfg.value.backgroundImage = item
    }
}

function onFileChange(e: Event, target: 'logo' | 'background') {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    if (file) {
        uploadImage(file, target)
    }
    input.value = ''
}

function toggleZone(zone: string) {
    const list = cfg.value.zoneFilter || []
    if (list.includes(zone)) {
        cfg.value.zoneFilter = list.filter(z => z !== zone)
    }
    else {
        cfg.value.zoneFilter = [...list, zone]
    }
}
function clearZoneFilter() {
    cfg.value.zoneFilter = []
}

const logoSizeOptions = [48, 64, 80, 96, 128, 160]
function setLogoSize(v: any) {
    cfg.value.logoSize = Number(v)
}
const titleSizeModel = computed({
    get: () => cfg.value.titleSize,
    set: (v: any) => { cfg.value.titleSize = Number(v) || 48 },
})
const subTitleSizeModel = computed({
    get: () => cfg.value.subTitleSize,
    set: (v: any) => { cfg.value.subTitleSize = Number(v) || 24 },
})
</script>

<template>
  <fieldset class="p-4 border text-setting fieldset bg-base-200 border-base-300 rounded-box w-xs pb-6">
    <legend class="fieldset-legend">
      喜庆主题与标题
    </legend>

    <!-- 标题 -->
    <label class="w-full max-w-xs form-control">
      <span class="label-text">主标题</span>
      <input v-model="cfg.topTitle" type="text" class="w-full max-w-xs input input-bordered" placeholder="主标题">
    </label>
    <div class="flex items-end gap-3 mt-2">
      <label class="form-control">
        <span class="label-text">主标题字号(px)</span>
        <input v-model="titleSizeModel" type="number" min="16" max="160" class="w-28 input input-bordered">
      </label>
      <label class="form-control">
        <span class="label-text">主标题颜色</span>
        <input v-model="cfg.titleColor" type="color" class="w-16 h-10 p-1 border rounded input">
      </label>
    </div>
    <label class="w-full max-w-xs mt-3 form-control">
      <span class="label-text">副标题</span>
      <input v-model="cfg.subTitle" type="text" class="w-full max-w-xs input input-bordered" placeholder="副标题（可留空）">
    </label>
    <div class="flex items-end gap-3 mt-2">
      <label class="form-control">
        <span class="label-text">副标题字号(px)</span>
        <input v-model="subTitleSizeModel" type="number" min="12" max="120" class="w-28 input input-bordered">
      </label>
      <label class="form-control">
        <span class="label-text">副标题颜色</span>
        <input v-model="cfg.subTitleColor" type="color" class="w-16 h-10 p-1 border rounded input">
      </label>
    </div>

    <!-- 背景 -->
    <div class="mt-5 p-3 border rounded-lg border-base-300">
      <div class="mb-2 font-bold">
        背景
      </div>
      <label class="flex items-center justify-between w-full max-w-xs form-control">
        <span class="label-text">背景底色</span>
        <input v-model="cfg.backgroundColor" type="color" class="w-16 h-10 p-1 border rounded input">
      </label>
      <label class="w-full max-w-xs mt-2 form-control">
        <span class="label-text">背景图片（覆盖底色）</span>
        <select v-model="cfg.backgroundImage" class="w-full max-w-xs select select-bordered select-sm">
          <option :value="emptyImage">不使用图片</option>
          <option v-for="item in imageList" :key="item.id" :value="item">{{ item.name }}</option>
        </select>
      </label>
      <label class="mt-2 btn btn-xs btn-outline btn-warning">
        上传背景图片
        <input type="file" accept="image/*" class="hidden" @change="onFileChange($event, 'background')">
      </label>
    </div>

    <!-- LOGO -->
    <div class="mt-4 p-3 border rounded-lg border-base-300">
      <div class="mb-2 font-bold">
        LOGO（显示在背景之上）
      </div>
      <label class="w-full max-w-xs form-control">
        <span class="label-text">选择LOGO</span>
        <select v-model="cfg.logo" class="w-full max-w-xs select select-bordered select-sm">
          <option :value="emptyImage">不使用LOGO</option>
          <option v-for="item in imageList" :key="item.id" :value="item">{{ item.name }}</option>
        </select>
      </label>
      <label class="mt-2 btn btn-xs btn-outline btn-warning">
        上传LOGO
        <input type="file" accept="image/*" class="hidden" @change="onFileChange($event, 'logo')">
      </label>
      <div class="flex items-end gap-3 mt-2">
        <label class="form-control">
          <span class="label-text">位置</span>
          <select v-model="cfg.logoPosition" class="select select-bordered select-sm w-32">
            <option value="top-left">左上角</option>
            <option value="top-center">顶部居中</option>
            <option value="top-right">右上角</option>
          </select>
        </label>
        <label class="form-control">
          <span class="label-text">大小(px)</span>
          <select :value="cfg.logoSize" class="select select-bordered select-sm w-24" @change="setLogoSize(($event.target as HTMLSelectElement).value)">
            <option v-for="s in logoSizeOptions" :key="s" :value="s">{{ s }}</option>
          </select>
        </label>
        <label class="form-control">
          <span class="label-text">显示形状</span>
          <select v-model="cfg.logoShape" class="select select-bordered select-sm w-28">
            <option value="circle">圆形裁切</option>
            <option value="original">原始形状</option>
          </select>
        </label>
      </div>
    </div>

    <!-- 分区筛选 -->
    <div class="mt-4 p-3 border rounded-lg border-base-300">
      <div class="flex items-center justify-between mb-2">
        <span class="font-bold">抽奖页显示的分区</span>
        <button class="btn btn-xs btn-outline" @click="clearZoneFilter">
          全部分区
        </button>
      </div>
      <div class="flex flex-wrap gap-2">
        <label v-for="z in zoneOptions" :key="z" class="flex items-center gap-1 text-sm cursor-pointer">
          <input
            type="checkbox" class="checkbox checkbox-xs checkbox-warning"
            :checked="(cfg.zoneFilter || []).includes(z)"
            @change="toggleZone(z)"
          >
          {{ z }}
        </label>
        <span v-if="zoneOptions.length === 0" class="text-xs text-gray-400">名单中没有分区数据（在名单Excel中增加 zone 列）</span>
      </div>
      <p class="mt-2 text-xs text-gray-400">
        不勾选 = 显示全部分区；勾选后抽奖页只显示并只从选中分区中抽取
      </p>
    </div>

    <!-- 显示开关 -->
    <div class="mt-4 p-3 border rounded-lg border-base-300">
      <div class="mb-2 font-bold">
        抽奖名单 / 中奖名单显示内容
      </div>
      <div class="grid grid-cols-2 gap-2 text-sm">
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="cfg.poolShowUid" type="checkbox" class="checkbox checkbox-sm checkbox-warning"> 编号
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="cfg.poolShowName" type="checkbox" class="checkbox checkbox-sm checkbox-warning"> 姓名
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="cfg.poolShowAvatar" type="checkbox" class="checkbox checkbox-sm checkbox-warning"> 抽奖名单头像
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="cfg.winnersShowAvatar" type="checkbox" class="checkbox checkbox-sm checkbox-warning"> 中奖名单头像
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="cfg.poolShowZone" type="checkbox" class="checkbox checkbox-sm checkbox-warning"> 分区
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="cfg.poolShowDept" type="checkbox" class="checkbox checkbox-sm checkbox-warning"> 部门
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="cfg.poolShowIdentity" type="checkbox" class="checkbox checkbox-sm checkbox-warning"> 职务
        </label>
        <label class="flex items-center gap-2 cursor-pointer">
          <input v-model="cfg.showWinnerInPool" type="checkbox" class="checkbox checkbox-sm checkbox-warning"> 已中奖者仍在抽奖名单显示
        </label>
      </div>
      <p class="mt-2 text-xs text-gray-400">
        默认只显示姓名和编号
      </p>
    </div>
  </fieldset>
</template>

<style scoped></style>