import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import { v4 as uuidv4 } from 'uuid'
import { computed, ref, toRaw } from 'vue'
import { IndexDb } from '@/utils/dexie'
import { createWinnerRecordId, ensureWinnerSlotMeta, hasActivePrizeSlot, hasActiveWin, reconcilePrizeRounds, recomputePersonWinState } from '@/utils/winnerRecords'
import { defaultPersonList } from './data'
import { usePrizeConfig } from './prizeConfig'

// 获取IPersonConfig的key组成数组
export const personListKey = Object.keys(defaultPersonList[0])
export const usePersonConfig = defineStore('person', () => {
    const personDb = new IndexDb('person', ['allPersonList', 'alreadyPersonList'], 1, ['createTime'])
    // NOTE: state
    const personConfig = ref({
        allPersonList: [] as IPersonConfig[],
        alreadyPersonList: [] as IPersonConfig[],
    })
    personDb.getDataSortedByDateTime('allPersonList', 'createTime').then((data) => {
        personConfig.value.allPersonList = data
    })
    personDb.getAllData('alreadyPersonList').then((data) => {
        personConfig.value.alreadyPersonList = data
    })

    // NOTE: getter
    // 获取全部配置
    const getPersonConfig = computed(() => personConfig.value)
    // 获取全部人员名单
    const getAllPersonList = computed(() => personConfig.value.allPersonList)
    // 获取未获此奖的人员名单
    const getNotThisPrizePersonList = computed(() => {
        const currentPrize = usePrizeConfig().prizeConfig.currentPrize
        const data = personConfig.value.allPersonList.filter((item: IPersonConfig) => {
            return !hasActivePrizeSlot(item, currentPrize?.id as string)
        })

        return data
    })

    // 获取已中奖人员名单（只统计有效中奖，不含仅剩作废记录的人员）
    const getAlreadyPersonList = computed(() => {
        return personConfig.value.allPersonList.filter((item: IPersonConfig) => {
            return hasActiveWin(item)
        })
    })
    // 获取中奖人员详情
    const getAlreadyPersonDetail = computed(() => personConfig.value.alreadyPersonList)
    // 获取未中奖人员名单（作废名额不计为已中奖，全部名额作废后重新回到未中奖池）
    const getNotPersonList = computed(() => personConfig.value.allPersonList.filter((item: IPersonConfig) => {
        return !hasActiveWin(item)
    }))
    // NOTE: action
    // 添加全部未中奖人员
    function addNotPersonList(personList: IPersonConfig[]) {
        if (personList.length <= 0) {
            return
        }
        personList.forEach((item: IPersonConfig) => {
            personConfig.value.allPersonList.push(item)
        })
        personDb.setAllData('allPersonList', personList)
    }
    // 添加数据
    function addOnePerson(person: IPersonConfig[]) {
        if (person.length <= 0) {
            return
        }
        if (person.length > 1) {
            console.warn('只支持添加单个用户')
            return
        }
        person.forEach((item: IPersonConfig) => {
            personConfig.value.allPersonList.push(item)
            personDb.setData('allPersonList', item)
        })
    }
    // 添加已中奖人员（等待写入IndexedDB完成，避免后续快照保存读到旧名单）
    /**
     * 追加中奖名额，同时写入有效中奖明细；返回每个新增名额的唯一标识，供本轮作废精确定位。
     * roundIndex 支持传入数组（补抽时每个名额归属不同轮次）；refillOfList 用于标记补抽来源。
     */
    async function addAlreadyPersonList(personList: IPersonConfig[], prize: IPrizeConfig | null, roundIndex: number | number[] = -1, refillOfList?: string[]) {
        const added: Array<{ personId: string, prizeId: string, recordId: string }> = []
        if (personList.length <= 0) {
            return added
        }
        const tasks: Array<Promise<any>> = []
        personList.forEach((person: IPersonConfig, personIdx: number) => {
            const now = dayjs(new Date()).format('YYYY-MM-DD HH:mm:ss')
            const slotRound = Array.isArray(roundIndex) ? Number(roundIndex[personIdx] ?? -1) : Number(roundIndex)
            const slotRefillOf = Array.isArray(refillOfList) ? String(refillOfList[personIdx] ?? '') : ''
            const normalizedRound = Number.isInteger(slotRound) && slotRound >= 0 ? slotRound : -1
            let target: IPersonConfig | undefined
            personConfig.value.allPersonList.map((item: IPersonConfig) => {
                if (String(item.id) === String(person.id) && prize != null) {
                    const meta = ensureWinnerSlotMeta(item)
                    const recordId = createWinnerRecordId()
                    const prizeId = String(prize.id)
                    meta.prizeId.push(prizeId)
                    meta.prizeName.push(prize.name)
                    meta.prizeTime.push(now)
                    meta.prizeRecordId.push(recordId)
                    meta.prizeVoid.push(false)
                    meta.prizeVoidTime.push('')
                    meta.prizeRound.push(normalizedRound)
                    meta.prizeRefillOf.push(slotRefillOf)
                    meta.prizeClaimed.push(false)
                    meta.prizeClaimTime.push('')
                    meta.prizeClaimPhoto.push('')
                    item.isWin = true
                    added.push({ personId: String(item.id), prizeId, recordId })
                    target = item
                }
                return item
            })
            if (prize != null && target) {
                const addedRef = added[added.length - 1]
                const existing = personConfig.value.alreadyPersonList.find((record: IPersonConfig) => String(record.id) === String(person.id))
                if (existing) {
                    const meta = ensureWinnerSlotMeta(existing)
                    meta.prizeId.push(String(prize.id))
                    meta.prizeName.push(prize.name)
                    meta.prizeTime.push(now)
                    meta.prizeRecordId.push(addedRef.recordId)
                    meta.prizeVoid.push(false)
                    meta.prizeVoidTime.push('')
                    meta.prizeRound.push(normalizedRound)
                    meta.prizeRefillOf.push(slotRefillOf)
                    meta.prizeClaimed.push(false)
                    meta.prizeClaimTime.push('')
                    meta.prizeClaimPhoto.push('')
                    existing.isWin = true
                    tasks.push(Promise.resolve(personDb.updateData('alreadyPersonList', toRaw(existing))))
                }
                else {
                    // target 已在 allPersonList 上追加了该中奖名额，这里同步复制其完整名额数据
                    const base: any = { ...(target || person) }
                    base.prizeId = [...(target?.prizeId || [])]
                    base.prizeName = [...(target?.prizeName || [])]
                    base.prizeTime = [...(target?.prizeTime || [])]
                    base.prizeRecordId = [...(target?.prizeRecordId || [])]
                    base.prizeVoid = [...(target?.prizeVoid || [])]
                    base.prizeVoidTime = [...(target?.prizeVoidTime || [])]
                    base.prizeRound = [...(target?.prizeRound || [])]
                    base.prizeRefillOf = [...(target?.prizeRefillOf || [])]
                    base.prizeClaimed = [...(target?.prizeClaimed || [])]
                    base.prizeClaimTime = [...(target?.prizeClaimTime || [])]
                    base.prizeClaimPhoto = [...(target?.prizeClaimPhoto || [])]
                    ensureWinnerSlotMeta(base)
                    base.isWin = true
                    personConfig.value.alreadyPersonList.push(base)
                    tasks.push(Promise.resolve(personDb.setData('alreadyPersonList', toRaw(base))))
                }
                tasks.push(Promise.resolve(personDb.updateData('allPersonList', toRaw(target))))
            }
        })
        await Promise.all(tasks)
        return added
    }

    /**
     * 作废指定中奖名额：不删除记录，在对应名额上写入作废标记并减少奖项已抽人数，
     * 后续只补抽作废名额；统计中奖人数时统一排除作废名额。
     */
    async function invalidateWinnerPrizes(rows: Array<{ personId: number | string, prizeId: string, prizeIndex?: number, recordId?: string }>, options: { switchCurrentPrize?: boolean } = {}) {
        if (!rows.length)
            return { invalidated: [] as Array<{ person: IPersonConfig, prizeId: string, prizeName: string, prizeTime: string, recordId: string }>, skippedClaimed: [] as Array<{ person: IPersonConfig, prizeId: string, prizeName: string, recordId: string }>, prizeCounts: new Map<string, number>() }
        const invalidated: Array<{ person: IPersonConfig, prizeId: string, prizeName: string, prizeTime: string, recordId: string }> = []
        const skippedClaimed: Array<{ person: IPersonConfig, prizeId: string, prizeName: string, recordId: string }> = []
        const prizeCounts = new Map<string, number>()
        const byPerson = new Map<string, Array<{ prizeId: string, prizeIndex?: number, recordId?: string }>>()
        rows.forEach((row) => {
            const key = String(row.personId)
            if (!byPerson.has(key))
                byPerson.set(key, [])
            byPerson.get(key)!.push({ prizeId: String(row.prizeId), prizeIndex: row.prizeIndex, recordId: row.recordId })
        })
        const updateTasks: Array<Promise<any>> = []
        const now = dayjs(new Date()).format('YYYY-MM-DD HH:mm:ss')
        const invalidatedTargets = new Map<string, Array<{ recordId: string }>>()
        byPerson.forEach((targets, personKey) => {
            const person = personConfig.value.allPersonList.find((item: IPersonConfig) => String(item.id) === personKey)
            if (!person)
                return
            const meta = ensureWinnerSlotMeta(person)
            const marks: Array<{ recordId: string }> = []
            targets.forEach((target) => {
                let idx = -1
                if (target.recordId)
                    idx = meta.prizeRecordId.findIndex(id => String(id) === String(target.recordId))
                if (idx < 0 && target.prizeIndex != null && target.prizeIndex >= 0 && meta.prizeId[target.prizeIndex] === target.prizeId)
                    idx = target.prizeIndex
                if (idx < 0)
                    idx = meta.prizeId.findIndex((id, i) => id === target.prizeId && !meta.prizeVoid[i])
                if (idx < 0 || meta.prizeVoid[idx])
                    return
                // 已领取奖品的名额不能再作废
                if (meta.prizeClaimed[idx]) {
                    skippedClaimed.push({
                        person,
                        prizeId: meta.prizeId[idx],
                        prizeName: meta.prizeName[idx] || target.prizeId,
                        recordId: meta.prizeRecordId[idx],
                    })
                    return
                }
                const recordId = meta.prizeRecordId[idx]
                meta.prizeVoid[idx] = true
                meta.prizeVoidTime[idx] = now
                invalidated.push({
                    person,
                    prizeId: meta.prizeId[idx],
                    prizeName: meta.prizeName[idx] || target.prizeId,
                    prizeTime: meta.prizeTime[idx] || '',
                    recordId,
                })
                marks.push({ recordId })
                prizeCounts.set(meta.prizeId[idx], (prizeCounts.get(meta.prizeId[idx]) || 0) + 1)
            })
            recomputePersonWinState(person)
            invalidatedTargets.set(personKey, marks)
            updateTasks.push(Promise.resolve(personDb.updateData('allPersonList', toRaw(person))))
        })
        await Promise.all(updateTasks)
        // 同步在中奖明细上写入作废标记（保留记录，便于后台看清作废项）
        const detailTasks: Array<Promise<any>> = []
        personConfig.value.alreadyPersonList.forEach((record: IPersonConfig) => {
            const personKey = String(record.id)
            const marks = invalidatedTargets.get(personKey)
            if (!marks || !marks.length)
                return
            const meta = ensureWinnerSlotMeta(record)
            let changed = false
            marks.forEach(({ recordId }) => {
                let idx = meta.prizeRecordId.findIndex(id => String(id) === String(recordId))
                if (idx < 0 && invalidated.length) {
                    const hit = invalidated.find(item => String(item.person.id) === personKey && item.recordId === recordId)
                    if (hit) {
                        idx = meta.prizeId.findIndex((id, i) => id === hit.prizeId && !meta.prizeVoid[i])
                    }
                }
                if (idx >= 0 && !meta.prizeVoid[idx]) {
                    meta.prizeVoid[idx] = true
                    meta.prizeVoidTime[idx] = now
                    changed = true
                }
            })
            if (changed) {
                recomputePersonWinState(record)
                detailTasks.push(Promise.resolve(personDb.updateData('alreadyPersonList', toRaw(record))))
            }
        })
        await Promise.all(detailTasks)

        // 更新奖项已抽人数，并重新开放对应奖项供补抽（只扣减有效作废名额）
        const prizeStore = usePrizeConfig()
        const allPrizes: IPrizeConfig[] = [
            ...(prizeStore.prizeConfig.prizeList || []),
            ...(prizeStore.prizeConfig.temporaryPrize?.isShow ? [prizeStore.prizeConfig.temporaryPrize] : []),
        ]
        // 根据剩余有效名额和作废标记统一重算奖项进度与轮次（不再手工扣减，避免轮次错位）
        prizeCounts.forEach((_, prizeId) => {
            const prize = allPrizes.find((item: IPrizeConfig) => String(item.id) === String(prizeId))
            if (!prize)
                return
            reconcilePrizeRounds(prize, personConfig.value.allPersonList)
            prizeStore.syncPrizeProgress(prize)
            if (String(prizeStore.prizeConfig.currentPrize?.id) === String(prize.id)) {
                prizeStore.setCurrentPrize(prize)
            }
        })
        const firstInvalidatedPrize = allPrizes.find((item: IPrizeConfig) => {
            const count = prizeCounts.get(String(item.id)) || 0
            return count > 0 && !item.isUsed
        })
        // 补抽模式下不自动切换当前奖项，保持「作废名额补抽」
        if (firstInvalidatedPrize && options.switchCurrentPrize !== false) {
            prizeStore.setCurrentPrize(firstInvalidatedPrize)
        }
        return { invalidated, skippedClaimed, prizeCounts }
    }

    /**
     * 标记中奖名额为已领取（本地模式兜底；服务端模式由 /api/claim 接口完成）。
     * 已作废或已领取的名额会被跳过。
     */
    async function claimWinnerSlots(rows: Array<{ personId: number | string, prizeId: string, prizeIndex?: number, recordId?: string }>, photo = '') {
        const claimed: Array<{ person: IPersonConfig, prizeId: string, prizeName: string, recordId: string }> = []
        const skipped: Array<{ person: IPersonConfig, prizeId: string, prizeName: string, recordId: string }> = []
        const now = dayjs(new Date()).format('YYYY-MM-DD HH:mm:ss')
        const byPerson = new Map<string, Array<{ prizeId: string, prizeIndex?: number, recordId?: string }>>()
        rows.forEach((row) => {
            const key = String(row.personId)
            if (!byPerson.has(key))
                byPerson.set(key, [])
            byPerson.get(key)!.push({ prizeId: String(row.prizeId), prizeIndex: row.prizeIndex, recordId: row.recordId })
        })
        const updateTasks: Array<Promise<any>> = []
        byPerson.forEach((targets, personKey) => {
            const person = personConfig.value.allPersonList.find((item: IPersonConfig) => String(item.id) === personKey)
            if (!person)
                return
            const meta = ensureWinnerSlotMeta(person)
            targets.forEach((target) => {
                let idx = -1
                if (target.recordId) {
                    idx = meta.prizeRecordId.findIndex(id => String(id) === String(target.recordId))
                }
                if (idx < 0 && target.prizeIndex != null && target.prizeIndex >= 0 && meta.prizeId[target.prizeIndex] === target.prizeId) {
                    idx = target.prizeIndex
                }
                if (idx < 0) {
                    idx = meta.prizeId.findIndex((id, i) => id === target.prizeId && !meta.prizeVoid[i] && !meta.prizeClaimed[i])
                }
                if (idx < 0) {
                    return
                }
                if (meta.prizeVoid[idx] || meta.prizeClaimed[idx]) {
                    skipped.push({ person, prizeId: meta.prizeId[idx], prizeName: meta.prizeName[idx] || target.prizeId, recordId: meta.prizeRecordId[idx] })
                    return
                }
                meta.prizeClaimed[idx] = true
                meta.prizeClaimTime[idx] = now
                meta.prizeClaimPhoto[idx] = photo || ''
                claimed.push({ person, prizeId: meta.prizeId[idx], prizeName: meta.prizeName[idx] || target.prizeId, recordId: meta.prizeRecordId[idx] })
            })
            updateTasks.push(Promise.resolve(personDb.updateData('allPersonList', toRaw(person))))
        })
        await Promise.all(updateTasks)
        // 同步中奖明细上的领取状态
        personConfig.value.alreadyPersonList.forEach((record: IPersonConfig) => {
            const meta = ensureWinnerSlotMeta(record)
            let changed = false
            claimed.forEach((item) => {
                if (String(item.person.id) !== String(record.id)) {
                    return
                }
                const idx = meta.prizeRecordId.findIndex(id => String(id) === String(item.recordId))
                if (idx >= 0 && !meta.prizeVoid[idx] && !meta.prizeClaimed[idx]) {
                    meta.prizeClaimed[idx] = true
                    meta.prizeClaimTime[idx] = now
                    meta.prizeClaimPhoto[idx] = photo || ''
                    changed = true
                }
            })
            if (changed) {
                updateTasks.push(Promise.resolve(personDb.updateData('alreadyPersonList', toRaw(record))))
            }
        })
        await Promise.all(updateTasks)
        return { claimed, skipped }
    }

    /** 清除指定奖项的全部中奖记录（用于重启本奖项抽奖） */
    async function resetWinnersByPrize(prizeId: string | number, prizeName?: string) {
        const pid = String(prizeId ?? '')
        const pname = String(prizeName || '')
        const matches = (id: any, name?: string) => {
            if (pid && String(id) === pid)
                return true
            if (!pid && pname && String(name || '') === pname)
                return true
            return false
        }
        let removed = 0
        const slotFields = ['prizeId', 'prizeName', 'prizeTime', 'prizeRecordId', 'prizeVoid', 'prizeVoidTime', 'prizeRound', 'prizeRefillOf', 'prizeClaimed', 'prizeClaimTime', 'prizeClaimPhoto'] as const
        /** 直接从人员对象上删除匹配奖项的全部名额字段（ensureWinnerSlotMeta 返回的是新对象，必须写回人员本身才对持久化生效） */
        const stripSlots = (target: any, countRemoved: boolean) => {
            const meta = ensureWinnerSlotMeta(target)
            const keep: number[] = []
            meta.prizeId.forEach((id, idx) => {
                if (matches(id, meta.prizeName[idx])) {
                    if (countRemoved)
                        removed += 1
                }
                else {
                    keep.push(idx)
                }
            })
            slotFields.forEach((field) => {
                target[field] = keep.map(i => (meta as any)[field][i])
            })
            recomputePersonWinState(target)
            return keep.length
        }
        personConfig.value.allPersonList.forEach((person: IPersonConfig) => {
            stripSlots(person, true)
        })
        const nextDetails: IPersonConfig[] = []
        personConfig.value.alreadyPersonList.forEach((record: IPersonConfig) => {
            const remain = stripSlots(record, false)
            if (remain > 0) {
                nextDetails.push(record)
            }
        })
        personConfig.value.alreadyPersonList = nextDetails
        await personDb.replaceAllData('allPersonList', personConfig.value.allPersonList.map(item => toRaw(item)) as any)
        await personDb.replaceAllData('alreadyPersonList', nextDetails.map(item => toRaw(item)) as any)
        return { removed }
    }

    /** 清空全部中奖记录（用于重启全部抽奖） */
    async function clearAllWinners() {
        const total = personConfig.value.alreadyPersonList.length
        personConfig.value.allPersonList.forEach((item: IPersonConfig) => {
            item.isWin = false
            item.prizeName = []
            item.prizeTime = []
            item.prizeId = []
            item.prizeRecordId = []
            item.prizeVoid = []
            item.prizeVoidTime = []
            item.prizeRound = []
            item.prizeRefillOf = []
            item.prizeClaimed = []
            item.prizeClaimTime = []
            item.prizeClaimPhoto = []
        })
        personConfig.value.alreadyPersonList = []
        await personDb.replaceAllData('allPersonList', personConfig.value.allPersonList.map(item => toRaw(item)) as any)
        await personDb.replaceAllData('alreadyPersonList', [] as any)
        return { total }
    }

    function moveAlreadyToNot(person: IPersonConfig) {
        if (person.id === undefined || person.id == null) {
            return
        }
        const alreadyPersonListLength = personConfig.value.alreadyPersonList.length
        for (let i = 0; i < personConfig.value.allPersonList.length; i++) {
            if (person.id === personConfig.value.allPersonList[i].id) {
                personConfig.value.allPersonList[i].isWin = false
                personConfig.value.allPersonList[i].prizeName = []
                personConfig.value.allPersonList[i].prizeTime = []
                personConfig.value.allPersonList[i].prizeId = []
                personConfig.value.allPersonList[i].prizeRecordId = []
                personConfig.value.allPersonList[i].prizeVoid = []
                personConfig.value.allPersonList[i].prizeVoidTime = []
                personConfig.value.allPersonList[i].prizeRound = []
                personConfig.value.allPersonList[i].prizeRefillOf = []
                personConfig.value.allPersonList[i].prizeClaimed = []
                personConfig.value.allPersonList[i].prizeClaimTime = []
                personConfig.value.allPersonList[i].prizeClaimPhoto = []
                personDb.updateData('allPersonList', toRaw(personConfig.value.allPersonList[i]))
                break
            }
        }
        const alreadyPersonListRaw = toRaw(personConfig.value.alreadyPersonList)
        for (let i = 0; i < alreadyPersonListLength; i++) {
            personConfig.value.alreadyPersonList = alreadyPersonListRaw.filter((item: IPersonConfig) =>
                item.id !== person.id,
            )
        }
        personDb.deleteData('alreadyPersonList', person)
    }
    // 删除指定人员
    function deletePerson(person: IPersonConfig) {
        if (person.id !== undefined || person.id != null) {
            const allPersonListRaw = toRaw(personConfig.value.allPersonList)
            const alreadyPersonListRaw = toRaw(personConfig.value.alreadyPersonList)
            personConfig.value.allPersonList = allPersonListRaw.filter((item: IPersonConfig) => item.id !== person.id)
            personConfig.value.alreadyPersonList = alreadyPersonListRaw.filter((item: IPersonConfig) => item.id !== person.id)
            personDb.deleteData('allPersonList', person)
            personDb.deleteData('alreadyPersonList', person)
        }
    }
    // 删除所有人员
    function deleteAllPerson() {
        personConfig.value.allPersonList = []
        personConfig.value.alreadyPersonList = []
        personDb.deleteAll('allPersonList')
        personDb.deleteAll('alreadyPersonList')
    }

    // 删除所有人员
    function resetPerson() {
        personConfig.value.allPersonList = []
        personConfig.value.alreadyPersonList = []
        personDb.deleteAll('allPersonList')
        personDb.deleteAll('alreadyPersonList')
    }
    // 重置已中奖人员
    function resetAlreadyPerson() {
        // 把已中奖人员合并到未中奖人员，要验证是否已存在
        personConfig.value.allPersonList.forEach((item: IPersonConfig) => {
            item.isWin = false
            item.prizeName = []
            item.prizeTime = []
            item.prizeId = []
            item.prizeRecordId = []
            item.prizeVoid = []
            item.prizeVoidTime = []
            item.prizeRound = []
            item.prizeRefillOf = []
            item.prizeClaimed = []
            item.prizeClaimTime = []
            item.prizeClaimPhoto = []
        })
        personConfig.value.alreadyPersonList = []
        const allPersonListRaw = toRaw(personConfig.value.allPersonList)
        personDb.deleteAll('allPersonList')
        personDb.setAllData('allPersonList', allPersonListRaw)
        personDb.deleteAll('alreadyPersonList')
    }
    function setDefaultPersonList() {
        personConfig.value.allPersonList = defaultPersonList.map((item: any) => {
            item.uuid = uuidv4()
            return item
        })
        personConfig.value.alreadyPersonList = []
        personDb.setAllData('allPersonList', defaultPersonList)
        personDb.deleteAll('alreadyPersonList')
    }
    // 仅恢复内存中的配置（用于草稿页未保存离开时回滚，不写本地库）
    function restorePersonConfig(data: { allPersonList: IPersonConfig[], alreadyPersonList: IPersonConfig[] }) {
        personConfig.value = {
            allPersonList: data?.allPersonList || [],
            alreadyPersonList: data?.alreadyPersonList || [],
        }
    }
    // 重置所有配置
    function reset() {
        personConfig.value = {
            allPersonList: [] as IPersonConfig[],
            alreadyPersonList: [] as IPersonConfig[],
        }
        personDb.deleteAll('allPersonList')
        personDb.deleteAll('alreadyPersonList')
    }
    return {
        personConfig,
        getPersonConfig,
        getAllPersonList,
        getNotThisPrizePersonList,
        getAlreadyPersonList,
        getAlreadyPersonDetail,
        getNotPersonList,
        addNotPersonList,
        addOnePerson,
        addAlreadyPersonList,
        invalidateWinnerPrizes,
        claimWinnerSlots,
        resetWinnersByPrize,
        clearAllWinners,
        moveAlreadyToNot,
        deletePerson,
        deleteAllPerson,
        resetPerson,
        resetAlreadyPerson,
        setDefaultPersonList,
        restorePersonConfig,
        reset,
    }
})
