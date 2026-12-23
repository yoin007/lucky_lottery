import type { IPrizeConfig } from '@/types/storeType'
import { defineStore } from 'pinia'
import { VOID_REFILL_PRIZE_ID } from '@/utils/winnerRecords'
import { defaultCurrentPrize, defaultPrizeList } from './data'

export const usePrizeConfig = defineStore('prize', {
    state() {
        return {
            prizeConfig: {
                prizeList: defaultPrizeList,
                currentPrize: defaultCurrentPrize,
                temporaryPrize: {
                    id: '',
                    name: '',
                    sort: 0,
                    isAll: false,
                    count: 1,
                    isUsedCount: 0,
                    picture: {
                        id: '-1',
                        name: '',
                        url: '',
                    },
                    separateCount: {
                        enable: true,
                        countList: [],
                    },
                    desc: '',
                    isShow: false,
                    isUsed: false,
                    frequency: 1,
                } as IPrizeConfig,
            },
        }
    },
    getters: {
    // 获取全部配置
        getPrizeConfigAll(state) {
            return state.prizeConfig
        },
        // 获取奖品列表
        getPrizeConfig(state) {
            return state.prizeConfig.prizeList
        },
        // 根据id获取配置
        getPrizeConfigById(state) {
            return (id: number | string) => {
                return state.prizeConfig.prizeList.find(item => item.id === id)
            }
        },
        // 获取当前奖项
        getCurrentPrize(state) {
            return state.prizeConfig.currentPrize
        },
        // 获取临时的奖项
        getTemporaryPrize(state) {
            return state.prizeConfig.temporaryPrize
        },

    },
    actions: {
    // 仅恢复内存中的奖项配置（用于草稿页未保存离开时回滚）
        restorePrizeConfig(data: any) {
            if (data && typeof data === 'object') {
                this.prizeConfig = JSON.parse(JSON.stringify(data))
            }
        },
        // 设置奖项
        setPrizeConfig(prizeList: IPrizeConfig[]) {
            this.prizeConfig.prizeList = prizeList
            const cur = this.prizeConfig.currentPrize
            if (cur && !cur.isTemporary && !cur.isVoidRefill && String(cur.id ?? '') !== '') {
                const match = prizeList.find(p => String(p.id) === String(cur.id))
                if (match) {
                    this.prizeConfig.currentPrize = match
                }
            }
        },
        // 添加奖项
        addPrizeConfig(prizeConfigItem: IPrizeConfig) {
            this.prizeConfig.prizeList.push(prizeConfigItem)
        },
        // 删除奖项
        deletePrizeConfig(prizeConfigItemId: number | string) {
            this.prizeConfig.prizeList = this.prizeConfig.prizeList.filter(item => item.id !== prizeConfigItemId)
        },
        // 将当前奖项的进度同步到奖项列表，保证切换奖项后未完成轮次可以继续
        syncPrizeProgress(prize: IPrizeConfig) {
            if (!prize) {
                return
            }
            // 虚拟奖项「作废名额补抽」不占用任何奖项名额，不回写进度
            if (prize.isVoidRefill) {
                return
            }
            const isTemporary = !!prize.isTemporary || String(prize.id ?? '') === ''
                || (!!this.prizeConfig.temporaryPrize?.id && String(this.prizeConfig.temporaryPrize.id) === String(prize.id ?? ''))
            if (isTemporary) {
                const temp = this.prizeConfig.temporaryPrize
                if (temp && temp.isShow) {
                    temp.isUsedCount = prize.isUsedCount
                    temp.isUsed = prize.isUsed
                    if (prize.separateCount) {
                        temp.separateCount = JSON.parse(JSON.stringify(prize.separateCount))
                    }
                }
                return
            }
            const target = this.prizeConfig.prizeList.find(p => String(p.id) === String(prize.id))
            if (!target) {
                return
            }
            target.isUsedCount = prize.isUsedCount
            target.isUsed = prize.isUsed
            if (prize.separateCount) {
                target.separateCount = JSON.parse(JSON.stringify(prize.separateCount))
            }
        },
        // 更新奖项数据
        updatePrizeConfig(prizeConfigItem: IPrizeConfig) {
            // 抽奖页推进进度后，先同步回奖项列表
            this.syncPrizeProgress(prizeConfigItem)
            // 虚拟奖项「作废名额补抽」不参与自动顺序推进
            if (prizeConfigItem?.isVoidRefill) {
                return
            }
            const prizeListLength = this.prizeConfig.prizeList.length
            const isTemporary = !!prizeConfigItem.isTemporary || String(prizeConfigItem.id ?? '') === ''
                || (!!this.prizeConfig.temporaryPrize?.id && String(this.prizeConfig.temporaryPrize.id) === String(prizeConfigItem.id ?? ''))
            if (prizeConfigItem.isUsed && prizeListLength && !isTemporary) {
                // 默认顺序：严格按后台奖项列表从上到下的顺序，选择第一个未抽完的奖项
                for (let i = 0; i < prizeListLength; i++) {
                    const p = this.prizeConfig.prizeList[i]
                    if (p.isShow === false) {
                        continue
                    }
                    const total = Number(p.count) || 0
                    const used = Number(p.isUsedCount) || 0
                    if (!p.isUsed && (total <= 0 || used < total)) {
                        this.setCurrentPrize(p)
                        break
                    }
                }
                this.resetTemporaryPrize()
            }
        },
        // 删除全部奖项
        deleteAllPrizeConfig() {
            this.prizeConfig.prizeList = [] as IPrizeConfig[]
        },
        // 设置当前奖项（统一定位到列表或临时奖项中的真实对象，避免进度丢失）
        setCurrentPrize(prizeConfigItem: IPrizeConfig) {
            if (!prizeConfigItem) {
                return
            }
            // 虚拟奖项「作废名额补抽」直接使用合成对象，不参与列表定位
            if (prizeConfigItem.isVoidRefill) {
                this.prizeConfig.currentPrize = prizeConfigItem
                return
            }
            const isTemporary = !!prizeConfigItem.isTemporary || String(prizeConfigItem.id ?? '') === ''
                || (!!this.prizeConfig.temporaryPrize?.id && String(this.prizeConfig.temporaryPrize.id) === String(prizeConfigItem.id ?? ''))
            if (isTemporary) {
                const temp = this.prizeConfig.temporaryPrize
                if (temp && String(temp.id ?? '') === String(prizeConfigItem.id ?? '')) {
                    Object.assign(temp, prizeConfigItem, { isTemporary: true })
                    this.prizeConfig.currentPrize = temp
                }
                else {
                    this.prizeConfig.currentPrize = { ...prizeConfigItem, isTemporary: true }
                }
                return
            }
            const target = this.prizeConfig.prizeList.find(p => String(p.id) === String(prizeConfigItem.id))
            this.prizeConfig.currentPrize = target || prizeConfigItem
        },
        // 切换到虚拟奖项「作废名额补抽」：名额数 = 当前待补作废缺口数（实时计算，不占用任何奖项名额）
        setCurrentVoidRefill(pendingCount: number) {
            this.prizeConfig.currentPrize = {
                id: VOID_REFILL_PRIZE_ID,
                name: '作废名额补抽',
                sort: 9999,
                isAll: false,
                count: Math.max(0, Number(pendingCount) || 0),
                isUsedCount: 0,
                picture: {
                    id: '-1',
                    name: '',
                    url: '',
                },
                separateCount: {
                    enable: true,
                    countList: [],
                },
                desc: '补抽已作废的名额，名额归回原奖项原轮次',
                isShow: true,
                isUsed: false,
                frequency: 1,
                isVoidRefill: true,
            } as any
        },
        // 设置临时奖项
        setTemporaryPrize(prizeItem: IPrizeConfig) {
            if (prizeItem.isShow === false) {
                for (let i = 0; i < this.prizeConfig.prizeList.length; i++) {
                    if (this.prizeConfig.prizeList[i].isUsed === false) {
                        this.setCurrentPrize(this.prizeConfig.prizeList[i])

                        break
                    }
                }
                this.resetTemporaryPrize()

                return
            }

            this.prizeConfig.temporaryPrize = prizeItem
            prizeItem.isTemporary = true
            this.setCurrentPrize(prizeItem)
        },
        // 重置临时奖项
        resetTemporaryPrize() {
            this.prizeConfig.temporaryPrize = {
                id: '',
                name: '',
                sort: 0,
                isAll: false,
                count: 1,
                isUsedCount: 0,
                picture: {
                    id: '-1',
                    name: '',
                    url: '',
                },
                separateCount: {
                    enable: true,
                    countList: [],
                },
                desc: '',
                isShow: false,
                isUsed: false,
                frequency: 1,
            } as IPrizeConfig
        },
        // 重置所有配置
        resetDefault() {
            this.prizeConfig = {
                prizeList: defaultPrizeList,
                currentPrize: defaultCurrentPrize,
                temporaryPrize: {
                    id: '',
                    name: '',
                    sort: 0,
                    isAll: false,
                    count: 1,
                    isUsedCount: 0,
                    picture: {
                        id: '-1',
                        name: '',
                        url: '',
                    },
                    separateCount: {
                        enable: true,
                        countList: [],
                    },
                    desc: '',
                    isShow: false,
                    isUsed: false,
                    frequency: 1,
                } as IPrizeConfig,
            }
        },
    },
    persist: {
        enabled: true,
        strategies: [
            {
                // 如果要存储在localStorage中
                storage: localStorage,
                key: 'prizeConfig',
            },
        ],
    },
})
