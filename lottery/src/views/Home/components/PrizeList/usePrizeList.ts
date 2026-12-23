import type { IPrizeConfig } from '@/types/storeType'
import { storeToRefs } from 'pinia'
import { onMounted, ref } from 'vue'
import i18n from '@/locales/i18n'

import useStore from '@/store'

export function usePrizeList(temporaryPrizeRef: any) {
    const prizeConfig = useStore().prizeConfig
    const globalConfig = useStore().globalConfig
    const system = useStore().system
    const {
        getPrizeConfig: localPrizeList,
        getCurrentPrize: currentPrize,
        getTemporaryPrize: temporaryPrize,
    } = storeToRefs(prizeConfig)
    const {
        getImageList: localImageList,
    }
        = storeToRefs(globalConfig)
    const { getIsMobile: isMobile } = storeToRefs(system)

    const selectedPrize = ref<IPrizeConfig | null>(null)
    // 本项目中默认折叠奖项面板（原项目默认展开）
    const prizeShow = ref(false)

    function addTemporaryPrize() {
        temporaryPrizeRef.value.showDialog()
    }

    function deleteTemporaryPrize() {
        temporaryPrize.value.isShow = false
        prizeConfig.setTemporaryPrize(temporaryPrize.value)
    }
    function submitTemporaryPrize() {
        if (!temporaryPrize.value.name || !temporaryPrize.value.count) {
            // eslint-disable-next-line no-alert
            alert(i18n.global.t('error.completeInformation'))
            return
        }
        temporaryPrize.value.isShow = true
        temporaryPrize.value.id = new Date().getTime().toString()
        temporaryPrize.value.isTemporary = true
        temporaryPrize.value.isUsed = false
        temporaryPrize.value.isUsedCount = 0
        prizeConfig.setTemporaryPrize(temporaryPrize.value)
    }
    function selectPrize(item: IPrizeConfig) {
        selectedPrize.value = item
        selectedPrize.value.isUsedCount = 0
        selectedPrize.value.isUsed = false

        if (selectedPrize.value.separateCount.countList.length > 1) {
            return
        }
        selectedPrize.value.separateCount = {
            enable: true,
            countList: [
                {
                    id: '0',
                    count: item.count,
                    isUsedCount: 0,
                },
            ],
        }
    }
    function submitData(value: any) {
        selectedPrize.value!.separateCount.countList = value
        selectedPrize.value = null
    }
    function changePersonCount() {
        temporaryPrize.value.separateCount.countList = []
    }
    function setCurrentPrize() {
        const cur = currentPrize.value
        const curId = String(cur?.id ?? '')
        const curIsTemp = !!cur?.isTemporary || curId === ''
        if (curIsTemp) {
            if (temporaryPrize.value && temporaryPrize.value.isShow && !cur?.isUsed) {
                prizeConfig.setCurrentPrize(temporaryPrize.value)
                return
            }
        }
        else {
            const curInList = localPrizeList.value.find(p => String(p.id) === curId)
            if (curInList && !curInList.isUsed && Number(curInList.isUsedCount) < Number(curInList.count)) {
                prizeConfig.setCurrentPrize(curInList)
                return
            }
        }
        if (temporaryPrize.value && temporaryPrize.value.isShow && !temporaryPrize.value.isUsed) {
            prizeConfig.setCurrentPrize(temporaryPrize.value)
            return
        }
        for (let i = 0; i < localPrizeList.value.length; i++) {
            if (!localPrizeList.value[i].isUsed && localPrizeList.value[i].isUsedCount < localPrizeList.value[i].count) {
                prizeConfig.setCurrentPrize(localPrizeList.value[i])
                return
            }
        }
    }
    onMounted(() => {
        setCurrentPrize()
    })

    return {
        temporaryPrize,
        changePersonCount,
        selectPrize,
        currentPrize,
        localImageList,
        addTemporaryPrize,
        submitTemporaryPrize,
        submitData,
        deleteTemporaryPrize,
        prizeShow,
        localPrizeList,
        isMobile,
        selectedPrize,
    }
}
