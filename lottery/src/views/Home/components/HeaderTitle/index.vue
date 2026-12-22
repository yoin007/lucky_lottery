<script setup lang='ts'>
import type { CSSProperties } from 'vue'
import { computed } from 'vue'

interface Props {
    topTitle: string
    subTitle?: string
    titleSize: number
    titleColor: string
    subTitleSize: number
    subTitleColor: string
    textColor?: string
    isInitialDone: boolean
    titleFont: string
    titleFontSyncGlobal: boolean
    logoTopCenter?: boolean
}

const props = defineProps<Props>()

const titleStyle = computed<CSSProperties>(() => {
    const style: CSSProperties = {
        fontSize: `${props.titleSize}px`,
        lineHeight: 1.3,
    }
    if (!props.titleFontSyncGlobal && props.titleFont) {
        style.fontFamily = `"${props.titleFont}"`
    }
    if (props.titleColor && props.titleColor !== '#00000000') {
        style.color = props.titleColor
    }
    return style
})
const subTitleStyle = computed<CSSProperties>(() => {
    const style: CSSProperties = {
        fontSize: `${props.subTitleSize}px`,
        lineHeight: 1.4,
    }
    if (!props.titleFontSyncGlobal && props.titleFont) {
        style.fontFamily = `"${props.titleFont}"`
    }
    if (props.subTitleColor && props.subTitleColor !== '#00000000') {
        style.color = props.subTitleColor
    }
    return style
})
</script>

<template>
  <div
    class="absolute z-30 flex flex-col items-center justify-center -translate-x-1/2 left-1/2 top-0 title-wrap"
    :style="{ paddingTop: logoTopCenter ? '110px' : '40px' }"
  >
    <h2
      class="m-0 tracking-wide text-center title-main"
      :style="titleStyle"
    >
      {{ topTitle }}
    </h2>
    <p v-if="subTitle" class="mt-2 mb-0 tracking-wider text-center sub-title" :style="subTitleStyle">
      {{ subTitle }}
    </p>
    <!-- 加载中 -->
    <div v-if="!isInitialDone" class="flex gap-3 items-center mt-4 text-gray-200">
      <span class="loading loading-spinner loading-xl" />
      <span>加载中...</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
.title-main {
    font-weight: 800;
    text-shadow: 0 2px 12px rgba(0, 0, 0, 0.45);
}
.sub-title {
    font-weight: 600;
    text-shadow: 0 2px 8px rgba(0, 0, 0, 0.45);
}
</style>