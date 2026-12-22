import type { IPersonConfig } from '@/types/storeType'
import { v4 as uuidv4 } from 'uuid'

export interface WinnerSlot {
    index: number
    recordId: string
    prizeId: string
    prizeName: string
    prizeTime: string
    voided: boolean
    voidTime: string
    /** 所属抽奖轮次索引（从0开始；-1 表示旧数据尚未分配） */
    roundIndex: number
    /** 补抽来源：指向被填补的原作废名额 recordId；空字符串表示正常抽取 */
    refillOf: string
    /** 奖品是否已领取（已领取的名额不能作废） */
    claimed: boolean
    /** 奖品领取时间 */
    claimTime: string
    /** 奖品领取照片地址（可为空） */
    claimPhoto: string
}

export interface PrizeWinnerStat {
    prizeId: string
    prizeName: string
    activeCount: number
    voidCount: number
    /** 待补抽的作废缺口数 */
    pendingVoidCount: number
    /** 已补抽产生的有效名额数 */
    refilledCount: number
}

export interface WinnerSummary {
    activeSlots: number
    voidSlots: number
    activePeople: number
}

function legacyRecordId(person: any, index: number, prizeId: string) {
    return `legacy:${String(person?.id ?? '')}:${index}:${String(prizeId ?? '')}`
}

/**
 * 统一补齐中奖名额的伴随字段，保证 prizeId / prizeName / prizeTime / prizeRecordId / prizeVoid / prizeVoidTime 等长。
 * 老数据没有作废标记时默认全部为有效中奖。
 */
export function ensureWinnerSlotMeta(person: any): {
    prizeId: string[]
    prizeName: string[]
    prizeTime: string[]
    prizeRecordId: string[]
    prizeVoid: boolean[]
    prizeVoidTime: string[]
    prizeRound: number[]
    prizeRefillOf: string[]
    prizeClaimed: boolean[]
    prizeClaimTime: string[]
    prizeClaimPhoto: string[]
} {
    if (!person || typeof person !== 'object') {
        return { prizeId: [], prizeName: [], prizeTime: [], prizeRecordId: [], prizeVoid: [], prizeVoidTime: [], prizeRound: [], prizeRefillOf: [], prizeClaimed: [], prizeClaimTime: [], prizeClaimPhoto: [] }
    }
    const ids = Array.isArray(person.prizeId) ? person.prizeId.map((id: any) => String(id ?? '')) : []
    const len = ids.length
    const names = Array.isArray(person.prizeName) ? person.prizeName.slice(0, len) : []
    const times = Array.isArray(person.prizeTime) ? person.prizeTime.slice(0, len) : []
    const recordIds = Array.isArray(person.prizeRecordId) ? person.prizeRecordId.slice(0, len) : []
    const voids = Array.isArray(person.prizeVoid) ? person.prizeVoid.slice(0, len) : []
    const voidTimes = Array.isArray(person.prizeVoidTime) ? person.prizeVoidTime.slice(0, len) : []
    const rounds = Array.isArray(person.prizeRound) ? person.prizeRound.slice(0, len) : []
    const refillOfs = Array.isArray(person.prizeRefillOf) ? person.prizeRefillOf.slice(0, len) : []
    const claimeds = Array.isArray(person.prizeClaimed) ? person.prizeClaimed.slice(0, len) : []
    const claimTimes = Array.isArray(person.prizeClaimTime) ? person.prizeClaimTime.slice(0, len) : []
    const claimPhotos = Array.isArray(person.prizeClaimPhoto) ? person.prizeClaimPhoto.slice(0, len) : []
    while (names.length < len) names.push('')
    while (times.length < len) times.push('')
    while (recordIds.length < len) recordIds.push('')
    while (voids.length < len) voids.push(false)
    while (voidTimes.length < len) voidTimes.push('')
    while (rounds.length < len) rounds.push(-1)
    while (refillOfs.length < len) refillOfs.push('')
    while (claimeds.length < len) claimeds.push(false)
    while (claimTimes.length < len) claimTimes.push('')
    while (claimPhotos.length < len) claimPhotos.push('')
    for (let i = 0; i < len; i++) {
        if (!recordIds[i]) {
            recordIds[i] = legacyRecordId(person, i, ids[i])
        }
        voids[i] = voids[i] === true
        if (!voids[i] && voidTimes[i]) {
            voidTimes[i] = ''
        }
        const r = Number(rounds[i])
        rounds[i] = Number.isInteger(r) && r >= 0 ? r : -1
        refillOfs[i] = refillOfs[i] ? String(refillOfs[i]) : ''
        // 已作废的名额不能处于已领取状态
        claimeds[i] = claimeds[i] === true && !voids[i]
        claimTimes[i] = claimeds[i] ? String(claimTimes[i] || '') : ''
        claimPhotos[i] = claimeds[i] ? String(claimPhotos[i] || '') : ''
    }
    person.prizeId = ids
    person.prizeName = names
    person.prizeTime = times
    person.prizeRecordId = recordIds
    person.prizeVoid = voids
    person.prizeVoidTime = voidTimes
    person.prizeRound = rounds
    person.prizeRefillOf = refillOfs
    person.prizeClaimed = claimeds
    person.prizeClaimTime = claimTimes
    person.prizeClaimPhoto = claimPhotos
    return {
        prizeId: ids,
        prizeName: names,
        prizeTime: times,
        prizeRecordId: recordIds,
        prizeVoid: voids,
        prizeVoidTime: voidTimes,
        prizeRound: rounds,
        prizeRefillOf: refillOfs,
        prizeClaimed: claimeds,
        prizeClaimTime: claimTimes,
        prizeClaimPhoto: claimPhotos,
    }
}

export function createWinnerRecordId() {
    return uuidv4()
}

/** 获取一个人的全部中奖名额（含已作废），统一读取作废标记 */
export function getWinnerSlots(person: IPersonConfig | any): WinnerSlot[] {
    if (!person) {
        return []
    }
    const ids: any[] = Array.isArray(person.prizeId) ? person.prizeId : []
    const names: string[] = Array.isArray(person.prizeName) ? person.prizeName : []
    const times: string[] = Array.isArray(person.prizeTime) ? person.prizeTime : []
    const recordIds: string[] = Array.isArray(person.prizeRecordId) ? person.prizeRecordId : []
    const voids: boolean[] = Array.isArray(person.prizeVoid) ? person.prizeVoid : []
    const voidTimes: string[] = Array.isArray(person.prizeVoidTime) ? person.prizeVoidTime : []
    const rounds: number[] = Array.isArray(person.prizeRound) ? person.prizeRound : []
    const refillOfs: string[] = Array.isArray(person.prizeRefillOf) ? person.prizeRefillOf : []
    const claimeds: boolean[] = Array.isArray(person.prizeClaimed) ? person.prizeClaimed : []
    const claimTimes: string[] = Array.isArray(person.prizeClaimTime) ? person.prizeClaimTime : []
    const claimPhotos: string[] = Array.isArray(person.prizeClaimPhoto) ? person.prizeClaimPhoto : []
    return ids.map((id, index) => {
        const prizeId = String(id ?? '')
        const roundValue = Number(rounds[index])
        const voided = voids[index] === true
        const claimed = claimeds[index] === true && !voided
        return {
            index,
            recordId: recordIds[index] || legacyRecordId(person, index, prizeId),
            prizeId,
            prizeName: names[index] || '',
            prizeTime: times[index] || '',
            voided,
            voidTime: voidTimes[index] || '',
            roundIndex: Number.isInteger(roundValue) && roundValue >= 0 ? roundValue : -1,
            refillOf: refillOfs[index] ? String(refillOfs[index]) : '',
            claimed,
            claimTime: claimed ? String(claimTimes[index] || '') : '',
            claimPhoto: claimed ? String(claimPhotos[index] || '') : '',
        }
    })
}

/** 仅返回有效中奖名额（统计、展示中奖名单、候选池判断统一使用） */
export function getActiveWinnerSlots(person: IPersonConfig | any): WinnerSlot[] {
    return getWinnerSlots(person).filter(slot => !slot.voided)
}

export function getVoidedWinnerSlots(person: IPersonConfig | any): WinnerSlot[] {
    return getWinnerSlots(person).filter(slot => slot.voided)
}

export function hasActiveWin(person: IPersonConfig | any): boolean {
    return getActiveWinnerSlots(person).length > 0
}

export function hasActivePrizeSlot(person: IPersonConfig | any, prizeId: string | number): boolean {
    const target = String(prizeId ?? '')
    return getActiveWinnerSlots(person).some(slot => slot.prizeId === target)
}

/** 该人员是否在本奖项存在作废名额（作废即取消本奖项资格，补抽不再抽到本人） */
export function hasVoidedPrizeSlot(person: IPersonConfig | any, prizeId: string | number): boolean {
    const target = String(prizeId ?? '')
    return getWinnerSlots(person).some(slot => slot.prizeId === target && slot.voided)
}

// ---------------------------------------------------------------- 作废名额与自由补抽

/** 虚拟奖项「作废名额补抽」的固定内部 id（不写入奖项列表、不占用任何奖项名额） */
export const VOID_REFILL_PRIZE_ID = '__void_refill__'

export interface VoidGap {
    /** 缺口唯一键（原作废名额的 recordId） */
    recordId: string
    prizeId: string
    prizeName: string
    roundIndex: number
    prizeTime: string
    voidTime: string
    personId: string
    personUid: string
    personName: string
    /** 是否已被补抽名额填补 */
    filled: boolean
    /** 填补该缺口的补抽名额 recordId */
    filledByRecordId: string
}

/** 补抽关系索引：原作废 recordId -> 补抽产生的名额（无论该补抽名额本身是否又作废） */
export function buildRefillIndex(people: Array<any>): Map<string, { person: any, slot: WinnerSlot }> {
    const map = new Map<string, { person: any, slot: WinnerSlot }>()
    for (const person of people || []) {
        for (const slot of getWinnerSlots(person)) {
            if (slot.refillOf && !map.has(slot.refillOf)) {
                map.set(slot.refillOf, { person, slot })
            }
        }
    }
    return map
}

/**
 * 全部作废名额（含已被补抽填补的）。
 * 链式规则：一个作废名额若已有补抽后继，则该缺口由后继代表（后继若又作废，会作为新的缺口出现）。
 */
export function collectVoidGaps(people: Array<any>): VoidGap[] {
    const refillIndex = buildRefillIndex(people)
    const gaps: VoidGap[] = []
    for (const person of people || []) {
        for (const slot of getWinnerSlots(person)) {
            if (!slot.voided) {
                continue
            }
            const successor = refillIndex.get(slot.recordId)
            gaps.push({
                recordId: slot.recordId,
                prizeId: slot.prizeId,
                prizeName: slot.prizeName || '',
                roundIndex: slot.roundIndex,
                prizeTime: slot.prizeTime || '',
                voidTime: slot.voidTime || '',
                personId: String(person?.id ?? ''),
                personUid: String(person?.uid ?? ''),
                personName: String(person?.name ?? ''),
                filled: !!successor,
                filledByRecordId: successor?.slot.recordId || '',
            })
        }
    }
    gaps.sort((a, b) => {
        const ta = a.voidTime || a.prizeTime
        const tb = b.voidTime || b.prizeTime
        if (ta !== tb) {
            return ta < tb ? -1 : 1
        }
        return a.recordId < b.recordId ? -1 : (a.recordId > b.recordId ? 1 : 0)
    })
    return gaps
}

/** 待补抽的作废缺口（作废且尚未被补抽填补） */
export function getPendingVoidGaps(people: Array<any>, prizeId?: string | number): VoidGap[] {
    const target = prizeId == null ? '' : String(prizeId)
    return collectVoidGaps(people).filter(gap => !gap.filled && (!target || gap.prizeId === target))
}

/** 作废与补抽汇总统计 */
export function summarizeVoidGaps(people: Array<any>) {
    const gaps = collectVoidGaps(people)
    let refilled = 0
    for (const person of people || []) {
        for (const slot of getWinnerSlots(person)) {
            if (slot.refillOf && !slot.voided) {
                refilled += 1
            }
        }
    }
    return {
        voidTotal: gaps.length,
        pending: gaps.filter(gap => !gap.filled).length,
        refilled,
    }
}

/** 根据有效名额重新计算 isWin，避免只保留作废记录的人仍被当成中奖者 */
export function recomputePersonWinState(person: any) {
    if (!person) {
        return false
    }
    person.isWin = hasActiveWin(person)
    return person.isWin
}

/** 中奖人数/名额统计（所有地方共用，自动排除作废名额；已抽进度与有效中奖人数保持一致） */
export function computePrizeWinnerStats(people: Array<IPersonConfig | any>): PrizeWinnerStat[] {
    const map = new Map<string, PrizeWinnerStat>()
    const refillIndex = buildRefillIndex(people)
    for (const person of people || []) {
        for (const slot of getWinnerSlots(person)) {
            let stat = map.get(slot.prizeId)
            if (!stat) {
                stat = { prizeId: slot.prizeId, prizeName: slot.prizeName || '未知奖项', activeCount: 0, voidCount: 0, pendingVoidCount: 0, refilledCount: 0 }
                map.set(slot.prizeId, stat)
            }
            if (!stat.prizeName && slot.prizeName) {
                stat.prizeName = slot.prizeName
            }
            if (slot.voided) {
                stat.voidCount += 1
                if (!refillIndex.has(slot.recordId)) {
                    stat.pendingVoidCount += 1
                }
            }
            else {
                stat.activeCount += 1
                if (slot.refillOf) {
                    stat.refilledCount += 1
                }
            }
        }
    }
    return Array.from(map.values())
}

export function summarizeWinnerRecords(people: Array<IPersonConfig | any>): WinnerSummary {
    let activeSlots = 0
    let voidSlots = 0
    let activePeople = 0
    for (const person of people || []) {
        const slots = getWinnerSlots(person)
        const active = slots.filter(slot => !slot.voided).length
        activeSlots += active
        voidSlots += slots.length - active
        if (active > 0) {
            activePeople += 1
        }
    }
    return { activeSlots, voidSlots, activePeople }
}

// ---------------------------------------------------------------- 轮次与名额统一口径

export interface PrizeRoundDetail {
    index: number
    roundNo: number
    count: number
    activeCount: number
    /** 历史作废总数（含已被补抽填补的） */
    voidCount: number
    /** 待补抽的作废缺口数 */
    pendingVoidCount: number
    /** 已补抽产生的有效名额数 */
    refilledCount: number
    /** 正常未抽 = 名额 - 有效 - 待补作废（正常抽取只抽这部分） */
    normalRemaining: number
    /** 剩余 = 名额 - 有效（含待补作废缺口） */
    remaining: number
    started: boolean
    completed: boolean
}

export interface PrizeRoundSummary {
    prizeId: string
    prizeName: string
    totalRounds: number
    completedRounds: number
    startedRounds: number
    unstartedRounds: number
    inProgressRound: number | null
    currentRoundIndex: number | null
    totalCount: number
    drawnCount: number
    remainingCount: number
    voidCount: number
    pendingVoidCount: number
    refilledCount: number
    normalRemainingCount: number
    rounds: PrizeRoundDetail[]
}

function makeRoundsFromPrize(prize: any): Array<{ id: string, count: number, isUsedCount?: number }> {
    const source = prize?.separateCount?.countList
    if (Array.isArray(source) && source.length > 0) {
        return source.map((r: any, i: number) => ({
            ...r,
            id: String(r?.id ?? i),
            count: Math.max(0, Number(r?.count) || 0),
            isUsedCount: Math.max(0, Number(r?.isUsedCount) || 0),
        }))
    }
    const total = Math.max(0, Number(prize?.count) || 0)
    if (total <= 0) {
        return []
    }
    const M = Math.max(1, Number(prize?.roundCount) || 1)
    const N = Math.max(1, Number(prize?.roundSize) || total)
    const list: Array<{ id: string, count: number, isUsedCount: number }> = []
    let remain = total
    for (let i = 0; i < M && remain > 0; i++) {
        const c = Math.min(N, remain)
        list.push({ id: String(i), count: c, isUsedCount: 0 })
        remain -= c
    }
    return list
}

/** 确保奖项拥有可写的轮次列表（缺少时按总名额/轮数/每轮人数生成） */
export function ensurePrizeRoundList(prize: any) {
    if (!prize) {
        return [] as Array<{ id: string, count: number, isUsedCount?: number }>
    }
    if (!prize.separateCount || typeof prize.separateCount !== 'object') {
        prize.separateCount = { enable: true, countList: [] }
    }
    if (!Array.isArray(prize.separateCount.countList) || prize.separateCount.countList.length === 0) {
        prize.separateCount.countList = makeRoundsFromPrize({ ...prize, separateCount: undefined })
    }
    prize.separateCount.enable = true
    prize.separateCount.countList.forEach((r: any, i: number) => {
        r.id = String(r?.id ?? i)
        r.count = Math.max(0, Number(r?.count) || 0)
        r.isUsedCount = Math.max(0, Number(r?.isUsedCount) || 0)
    })
    return prize.separateCount.countList
}

function collectPrizeSlotRefs(prizeId: string, people: Array<any>, ensureMeta = false) {
    const refs: Array<{ person: any, index: number, voided: boolean, time: string, recordId: string, roundIndex: number, refillOf: string }> = []
    for (const person of people || []) {
        const slots = getWinnerSlots(person)
        const matched = slots.filter(slot => slot.prizeId === prizeId)
        if (!matched.length) {
            continue
        }
        let meta: any = null
        if (ensureMeta) {
            meta = ensureWinnerSlotMeta(person)
        }
        matched.forEach((slot) => {
            const roundIndex = meta && Number.isInteger(meta.prizeRound[slot.index])
                ? meta.prizeRound[slot.index]
                : slot.roundIndex
            refs.push({
                person,
                index: slot.index,
                voided: slot.voided,
                time: slot.prizeTime || '',
                recordId: slot.recordId,
                roundIndex: Number.isInteger(roundIndex) ? roundIndex : -1,
                refillOf: slot.refillOf || '',
            })
        })
    }
    return refs
}

function assignRoundsForRefs(rounds: Array<{ count: number }>, refs: Array<{ roundIndex: number, voided: boolean, time: string, person: any, index: number, recordId: string }>, mutate: boolean) {
    const occupancy = new Array(rounds.length).fill(0)
    const missing: typeof refs = []
    for (const ref of refs) {
        if (ref.roundIndex >= 0 && ref.roundIndex < rounds.length) {
            occupancy[ref.roundIndex] += 1
        }
        else {
            missing.push(ref)
        }
    }
    missing.sort((a, b) => {
        if (a.time !== b.time) {
            return a.time < b.time ? -1 : 1
        }
        const ak = `${String(a.person?.id ?? '')}:${a.index}:${a.recordId}`
        const bk = `${String(b.person?.id ?? '')}:${b.index}:${b.recordId}`
        return ak < bk ? -1 : (ak > bk ? 1 : 0)
    })
    for (const ref of missing) {
        if (!rounds.length) {
            ref.roundIndex = 0
            continue
        }
        let target = rounds.findIndex((_, i) => occupancy[i] < Math.max(1, Number(rounds[i].count) || 0))
        if (target < 0) {
            target = rounds.length - 1
        }
        ref.roundIndex = target
        occupancy[target] += 1
        if (mutate && ref.person) {
            const meta = ensureWinnerSlotMeta(ref.person)
            meta.prizeRound[ref.index] = target
        }
    }
}

function buildRoundSummary(prize: any, roundsInput: Array<{ id?: string, count: number }>, refs: Array<{ roundIndex: number, voided: boolean, recordId?: string, refillOf?: string }>, refillIndex?: Map<string, { person: any, slot: WinnerSlot }>): PrizeRoundSummary {
    const rounds: PrizeRoundDetail[] = roundsInput.map((r, i) => ({
        index: i,
        roundNo: i + 1,
        count: Math.max(0, Number(r.count) || 0),
        activeCount: 0,
        voidCount: 0,
        pendingVoidCount: 0,
        refilledCount: 0,
        normalRemaining: Math.max(0, Number(r.count) || 0),
        remaining: Math.max(0, Number(r.count) || 0),
        started: false,
        completed: false,
    }))
    for (const ref of refs) {
        if (ref.roundIndex < 0 || ref.roundIndex >= rounds.length) {
            continue
        }
        const round = rounds[ref.roundIndex]
        if (ref.voided) {
            round.voidCount += 1
            // 只有尚无补抽后继的作废名额才算待补缺口
            if (!refillIndex || !refillIndex.has(String(ref.recordId ?? ''))) {
                round.pendingVoidCount += 1
            }
        }
        else {
            round.activeCount += 1
            if (ref.refillOf) {
                round.refilledCount += 1
            }
        }
    }
    rounds.forEach((r) => {
        r.remaining = Math.max(0, r.count - r.activeCount)
        r.normalRemaining = Math.max(0, r.count - r.activeCount - r.pendingVoidCount)
        r.started = r.activeCount > 0 || r.voidCount > 0
        r.completed = r.count > 0 && r.activeCount >= r.count
    })
    const totalCount = rounds.reduce((sum, r) => sum + r.count, 0) || Math.max(0, Number(prize?.count) || 0)
    const drawnCount = rounds.reduce((sum, r) => sum + r.activeCount, 0)
    const voidCount = rounds.reduce((sum, r) => sum + r.voidCount, 0)
    const pendingVoidCount = rounds.reduce((sum, r) => sum + r.pendingVoidCount, 0)
    const refilledCount = rounds.reduce((sum, r) => sum + r.refilledCount, 0)
    const normalRemainingCount = rounds.reduce((sum, r) => sum + r.normalRemaining, 0)
    const completedRounds = rounds.filter(r => r.completed).length
    const startedRounds = rounds.filter(r => r.started).length
    const unstartedRounds = rounds.filter(r => !r.started).length
    const inProgress = rounds.find(r => r.started && !r.completed)
    // 当前轮次：优先取还有“正常未抽”名额的轮次，作废缺口交给「作废名额补抽」处理
    const current = rounds.find(r => r.normalRemaining > 0) || rounds.find(r => !r.completed && r.remaining > 0)
    return {
        prizeId: String(prize?.id ?? ''),
        prizeName: prize?.name || '',
        totalRounds: rounds.length,
        completedRounds,
        startedRounds,
        unstartedRounds,
        inProgressRound: inProgress ? inProgress.roundNo : null,
        currentRoundIndex: current ? current.index : null,
        totalCount,
        drawnCount,
        remainingCount: Math.max(0, totalCount - drawnCount),
        voidCount,
        pendingVoidCount,
        refilledCount,
        normalRemainingCount,
        rounds,
    }
}

/** 只读计算奖项轮次与名额统计（不修改数据），前后端展示统一使用此口径 */
export function getPrizeRoundSummary(prize: any, people: Array<any>): PrizeRoundSummary {
    const rounds = makeRoundsFromPrize(prize)
    const refs = collectPrizeSlotRefs(String(prize?.id ?? ''), people, false)
    assignRoundsForRefs(rounds, refs, false)
    return buildRoundSummary(prize, rounds, refs, buildRefillIndex(people))
}

/** 将旧数据/进度与真实中奖名额对齐，并把轮次进度回写到奖项配置 */
export function reconcilePrizeRounds(prize: any, people: Array<any>): PrizeRoundSummary {
    const rounds = ensurePrizeRoundList(prize)
    const refs = collectPrizeSlotRefs(String(prize?.id ?? ''), people, true)
    assignRoundsForRefs(rounds, refs, true)
    const summary = buildRoundSummary(prize, rounds, refs, buildRefillIndex(people))
    rounds.forEach((r: any, i: number) => {
        r.isUsedCount = summary.rounds[i]?.activeCount || 0
    })
    prize.isUsedCount = summary.drawnCount
    prize.isUsed = summary.totalCount > 0 && summary.drawnCount >= summary.totalCount
    return summary
}

/** 把 allPersonList 上分配好的轮次与领取状态同步到 alreadyPersonList（两边 recordId 相同） */
export function syncAlreadyRoundsFromAll(allPeople: Array<any>, alreadyPeople: Array<any>) {
    const map = new Map<string, number>()
    const claimMap = new Map<string, { claimed: boolean, claimTime: string, claimPhoto: string }>()
    for (const person of allPeople || []) {
        for (const slot of getWinnerSlots(person)) {
            if (slot.roundIndex >= 0) {
                map.set(slot.recordId, slot.roundIndex)
            }
            if (!claimMap.has(slot.recordId)) {
                claimMap.set(slot.recordId, { claimed: slot.claimed, claimTime: slot.claimTime, claimPhoto: slot.claimPhoto })
            }
        }
    }
    for (const person of alreadyPeople || []) {
        const slots = getWinnerSlots(person)
        if (!slots.length) {
            continue
        }
        const meta = ensureWinnerSlotMeta(person)
        let changed = false
        slots.forEach((slot) => {
            const mapped = map.get(slot.recordId)
            if (mapped != null && meta.prizeRound[slot.index] !== mapped) {
                meta.prizeRound[slot.index] = mapped
                changed = true
            }
            const claim = claimMap.get(slot.recordId)
            if (claim) {
                if (meta.prizeClaimed[slot.index] !== claim.claimed) {
                    meta.prizeClaimed[slot.index] = claim.claimed
                    changed = true
                }
                if (claim.claimed) {
                    if (meta.prizeClaimTime[slot.index] !== claim.claimTime) {
                        meta.prizeClaimTime[slot.index] = claim.claimTime
                        changed = true
                    }
                    if (meta.prizeClaimPhoto[slot.index] !== claim.claimPhoto) {
                        meta.prizeClaimPhoto[slot.index] = claim.claimPhoto
                        changed = true
                    }
                }
            }
        })
        if (changed) {
            person.updateTime = person.updateTime || ''
        }
    }
}

/** 判断某奖项当前应写入的轮次索引（用于点击抽取幸运儿时记录本轮名额） */
export function getActiveRoundIndex(prize: any, people: Array<any>): number {
    const summary = getPrizeRoundSummary(prize, people)
    if (summary.currentRoundIndex != null) {
        return summary.currentRoundIndex
    }
    return Math.max(0, summary.totalRounds - 1)
}

/** 下一个还有“正常未抽”名额的轮次索引；没有则返回 -1（作废缺口需通过「作废名额补抽」处理） */
export function getNextNormalRoundIndex(prize: any, people: Array<any>): number {
    const summary = getPrizeRoundSummary(prize, people)
    const round = summary.rounds.find(r => r.normalRemaining > 0)
    return round ? round.index : -1
}

/** 奖项当前轮次的“正常未抽”名额数（作废缺口不计入，正常抽取不会自动补作废名额） */
export function getNormalRemainingCount(prize: any, people: Array<any>): number {
    return getPrizeRoundSummary(prize, people).normalRemainingCount
}