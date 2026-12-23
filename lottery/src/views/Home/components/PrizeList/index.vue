<script setup lang='ts'>
import type { IPrizeConfig } from '@/types/storeType'
import { ref } from 'vue'
import OfficialPrizeList from './parts/OfficialPrizeList/index.vue'
import OperationButton from './parts/OperationButton.vue'
import TemporaryDialog from './parts/TemporaryDialog.vue'
import { usePrizeList } from './usePrizeList'

const emit = defineEmits<{
    (e: 'select-prize', prizeId: string | number): void
}>()

function handleSelectPrize(item: IPrizeConfig) {
    emit('select-prize', item.id)
}

const temporaryPrizeRef = ref()
const {
    temporaryPrize,
    changePersonCount,
    selectPrize,
    localImageList,
    addTemporaryPrize,
    submitTemporaryPrize,
    submitData,
    deleteTemporaryPrize,
    prizeShow,
    currentPrize,
    localPrizeList,
    isMobile,
    selectedPrize,
} = usePrizeList(temporaryPrizeRef)
</script>

<template>
  <div v-if="localPrizeList.length || temporaryPrize.isShow" class="flex h-2/3 items-center overflow-hidden">
    <TemporaryDialog
      ref="temporaryPrizeRef"
      v-model:temporary-prize="temporaryPrize"
      v-model:selected-prize="selectedPrize"
      :change-person-count="changePersonCount"
      :select-prize="selectPrize"
      :local-image-list="localImageList"
      :add-temporary-prize="addTemporaryPrize"
      :submit-temporary-prize="submitTemporaryPrize"
      :submit-data="submitData"
    />
    <div class="h-full">
      <OfficialPrizeList
        v-model:prize-show="prizeShow"
        :temporary-prize="temporaryPrize"
        :local-prize-list="localPrizeList"
        :current-prize="currentPrize"
        :is-mobile="isMobile"
        :add-temporary-prize="addTemporaryPrize"
        @select-prize="handleSelectPrize"
      />
    </div>
    <OperationButton v-model:prize-show="prizeShow" :add-temporary-prize="addTemporaryPrize" />
  </div>
</template>

<style lang='scss' scoped>
@use "./index.scss";
</style>