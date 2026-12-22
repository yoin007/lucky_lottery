import type { IPrizeConfig } from '@/types/storeType'
import localforage from 'localforage'
import { cloneDeep } from 'lodash-es'
import { storeToRefs } from 'pinia'
import { onMounted, ref, watch } from 'vue'
import { useToast } from 'vue-toast-notification'
import i18n from '@/locales/i18n'
import useStore from '@/store'

export function usePrizeConfig() {
    const toast = useToast()
    const imageDbStore = localforage.createInstance({
        name: 'imgStore',
    })
    const prizeConfig = useStore().prizeConfig
    const globalConfig = useStore().globalConfig
    const { getPrizeConfig: localPrizeList, getCurrentPrize: currentPrize, getTemporaryPrize: temporaryPrize } = storeToRefs(prizeConfig)

    const { getImageList: localImageList } = storeToRefs(globalConfig)
    const imgList = ref<any[]>([])

    const prizeList = ref(cloneDeep(localPrizeList.value))
    const selectedPrize = ref<IPrizeConfig | null>()
    /** 每项 P/M/N 校验错误信息（key 为奖项 id） */
    const roundErrors = ref<Record<string, string>>({})

    /** 根据 P / M / N 生成分轮名单并校验 P <= M*N */
    function applyRound(item: IPrizeConfig) {
        const key = String(item.id)
        const P = Number(item.count)
        const M = Math.max(1, Number(item.roundCount) || 1)
        const N = Math.max(1, Number(item.roundSize) || 1)
        if (!Number.isFinite(P) || P < 0) {
            roundErrors.value[key] = '总人数必须为非负数字'
            return false
        }
        if (P > M * N) {
            roundErrors.value[key] = `总人数${P}不能大于${M}轮×${N}人=${M * N}`
            item.separateCount = { enable: false, countList: [] }
            return false
        }
        delete roundErrors.value[key]
        const list: { id: string, count: number, isUsedCount: number }[] = []
        let remain = P
        for (let i = 0; i < M; i++) {
            const c = Math.min(N, remain)
            if (c <= 0) {
                break
            }
            list.push({ id: String(i), count: c, isUsedCount: 0 })
            remain -= c
        }
        item.separateCount = { enable: true, countList: list }
        return true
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

    /** 切换到指定奖项：不改变奖项顺序和抽取进度，可随时切回继续抽取 */
    async function enablePrize(item: IPrizeConfig) {
        const target = prizeConfig.prizeConfig.prizeList.find((p: IPrizeConfig) => String(p.id) === String(item.id))
        if (!target) {
            toast.warning('奖项不存在')
            return
        }
        if (target.isUsed || (Number(target.count) > 0 && Number(target.isUsedCount) >= Number(target.count))) {
            toast.warning(`“${target.name}”已抽完，如需重新抽取请先重启该奖项`)
            return
        }
        if (target.isShow === false) {
            target.isShow = true
        }
        const alreadyCurrent = String(prizeConfig.prizeConfig.currentPrize?.id ?? '') === String(target.id)
        prizeConfig.setCurrentPrize(target)
        toast.success(alreadyCurrent ? `当前已是“${target.name}”，点击“保存并刷新抽奖页”后生效` : `已切换到“${target.name}”抽奖，点击“保存并刷新抽奖页”后生效`)
    }

    /** 切换到临时奖项（保留未完成进度） */
    async function switchToTemporaryPrize() {
        const temp = temporaryPrize.value
        if (!temp.name) {
            toast.warning('请填写临时奖项名称')
            return
        }
        if (!temp.isShow) {
            toast.warning('请先启用临时奖项')
            return
        }
        if (temp.isUsed || (Number(temp.count) > 0 && Number(temp.isUsedCount) >= Number(temp.count))) {
            toast.warning(`“${temp.name}”已抽完，如需重新抽取请先清空临时奖项`)
            return
        }
        temp.isTemporary = true
        const alreadyCurrent = (!!prizeConfig.prizeConfig.currentPrize?.isTemporary)
            && String(prizeConfig.prizeConfig.currentPrize?.id ?? '') === String(temp.id ?? '')
        prizeConfig.setCurrentPrize({ ...temp })
        toast.success(alreadyCurrent ? `当前已是“${temp.name}”，点击“保存并刷新抽奖页”后生效` : `已切换到“${temp.name}”抽奖，点击“保存并刷新抽奖页”后生效`)
    }

    function changePrizeStatus(item: IPrizeConfig) {
        item.isUsed ? item.isUsedCount = 0 : item.isUsedCount = item.count
        item.separateCount.countList = []
        item.isUsed = !item.isUsed
    }

    function changePrizePerson(item: IPrizeConfig) {
        let indexPrize = -1
        for (let i = 0; i < prizeList.value.length; i++) {
            if (prizeList.value[i].id === item.id) {
                indexPrize = i
                break
            }
        }
        if (indexPrize > -1) {
            prizeList.value[indexPrize].isUsed ? prizeList.value[indexPrize].isUsedCount = prizeList.value[indexPrize].count : prizeList.value[indexPrize].isUsedCount = 0
            applyRound(prizeList.value[indexPrize])
        }
    }
    function submitData(value: any) {
        selectedPrize.value!.separateCount.countList = value
        selectedPrize.value = null
    }

    async function getImageDbStore() {
        const keys = await imageDbStore.keys()
        if (keys.length > 0) {
            imageDbStore.iterate((value, key) => {
                imgList.value.push({
                    key,
                    value,
                })
            })
        }
    }

    function delItem(item: IPrizeConfig) {
        prizeConfig.deletePrizeConfig(item.id)
        toast.success(i18n.global.t('error.deleteSuccess'))
    }
    function addPrize() {
        const defaultPrizeCOnfig: IPrizeConfig = {
            id: new Date().getTime().toString(),
            name: i18n.global.t('data.prizeName'),
            sort: 0,
            isAll: false,
            allowRepeat: false,
            count: 1,
            roundCount: 1,
            roundSize: 1,
            isUsedCount: 0,
            picture: {
                id: '',
                name: '',
                url: '',
            },
            separateCount: {
                enable: true,
                countList: [{ id: '0', count: 1, isUsedCount: 0 }],
            },
            desc: '',
            isUsed: false,
            isShow: true,
            frequency: 1,
        }
        prizeList.value.push(defaultPrizeCOnfig)
        toast.success(i18n.global.t('error.success'))
    }
    function resetDefault() {
        prizeConfig.resetDefault()
        prizeList.value = cloneDeep(localPrizeList.value)
        roundErrors.value = {}
        toast.success(i18n.global.t('error.success'))
    }
    async function delAll() {
        prizeList.value = []
        toast.success(i18n.global.t('error.success'))
    }

    /** 临时奖项：启用/停用 */
    function toggleTemporary(enable: boolean) {
        const temp = temporaryPrize.value
        if (enable) {
            temp.isShow = true
            temp.isTemporary = true
            temp.drawScope = temp.drawScope || 'notWin'
            prizeConfig.setTemporaryPrize({ ...temp })
        }
        else {
            temp.isShow = false
            prizeConfig.setTemporaryPrize({ ...temp, isShow: false })
        }
    }
    /** 临时奖项：保存（仅修改名称、人数、范围、图片） */
    function saveTemporary() {
        const temp = temporaryPrize.value
        temp.isTemporary = true
        if (!temp.name) {
            toast.warning('请填写临时奖项名称')
            return
        }
        prizeConfig.prizeConfig.temporaryPrize = { ...temp }
        if (temp.isShow) {
            prizeConfig.setCurrentPrize({ ...temp })
        }
        toast.success(i18n.global.t('error.success'))
    }
    function resetTemporary() {
        prizeConfig.resetTemporaryPrize()
    }

    onMounted(() => {
        getImageDbStore()
        // 兼容旧数据：补齐 allowRepeat / roundCount / roundSize
        for (const item of prizeList.value) {
            if (item.allowRepeat === undefined) {
                item.allowRepeat = false
            }
            if (!item.roundCount || !item.roundSize) {
                item.roundCount = 1
                item.roundSize = item.count
                if (item.separateCount?.countList?.length) {
                    item.roundCount = item.separateCount.countList.length
                    item.roundSize = Math.max(...item.separateCount.countList.map((s: any) => s.count))
                }
            }
            // 初始化轮次进度列表（P/M/N 尚未生成时）
            if (!item.separateCount?.countList?.length && Number(item.count) > 0) {
                applyRound(item)
            }
        }
    })
    watch(() => prizeList.value, (val: IPrizeConfig[]) => {
        prizeConfig.setPrizeConfig(val)
    }, { deep: true })
    // 临时奖项变更也同步到 store（保证持久化）
    watch(() => temporaryPrize.value, (val) => {
        if (val && val.isShow) {
            prizeConfig.prizeConfig.temporaryPrize = { ...val }
        }
    }, { deep: true })

    return {
        addPrize,
        resetDefault,
        delAll,
        delItem,
        prizeList,
        currentPrize,
        selectedPrize,
        submitData,
        changePrizePerson,
        changePrizeStatus,
        enablePrize,
        switchToTemporaryPrize,
        selectPrize,
        localImageList,
        applyRound,
        roundErrors,
        temporaryPrize,
        toggleTemporary,
        saveTemporary,
        resetTemporary,
    }
}