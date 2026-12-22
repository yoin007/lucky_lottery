import { describe, expect, it } from 'vitest'
import {
    computePrizeWinnerStats,
    getNextNormalRoundIndex,
    getNormalRemainingCount,
    getPendingVoidGaps,
    getPrizeRoundSummary,
} from '../src/utils/winnerRecords'

interface SlotInput {
    recordId: string
    round: number
    voided?: boolean
    voidTime?: string
    refillOf?: string
    time?: string
}

function makePerson(id: string, name: string, prizeId: string, prizeName: string, slots: SlotInput[]) {
    return {
        id,
        uid: id,
        uuid: `uuid-${id}`,
        name,
        isWin: true,
        prizeId: slots.map(() => prizeId),
        prizeName: slots.map(() => prizeName),
        prizeTime: slots.map(s => s.time || '2026-12-22 10:00:00'),
        prizeRecordId: slots.map(s => s.recordId),
        prizeVoid: slots.map(s => s.voided === true),
        prizeVoidTime: slots.map(s => s.voidTime || ''),
        prizeRound: slots.map(s => s.round),
        prizeRefillOf: slots.map(s => s.refillOf || ''),
    }
}

/** 三等奖：30名额 / 5轮 / 每轮6人 */
function thirdPrize() {
    return {
        id: '001',
        name: '三等奖',
        count: 30,
        roundCount: 5,
        roundSize: 6,
        separateCount: {
            enable: true,
            countList: [0, 1, 2, 3, 4].map(i => ({ id: String(i), count: 6, isUsedCount: 0 })),
        },
    }
}

describe('作废名额自由补抽口径', () => {
    it('第1轮5有效+1作废：作废缺口不算正常未抽，当前轮次推进到第2轮', () => {
        const people = [
            ...[1, 2, 3, 4, 5].map(i => makePerson(`p${i}`, `人${i}`, '001', '三等奖', [{ recordId: `r${i}`, round: 0 }])),
            makePerson('p6', '人6', '001', '三等奖', [{ recordId: 'r6', round: 0, voided: true, voidTime: '2026-12-22 10:07:09' }]),
        ]
        const summary = getPrizeRoundSummary(thirdPrize(), people)

        expect(summary.drawnCount).toBe(5)
        expect(summary.voidCount).toBe(1)
        expect(summary.pendingVoidCount).toBe(1)
        expect(summary.refilledCount).toBe(0)
        expect(summary.remainingCount).toBe(25)
        expect(summary.normalRemainingCount).toBe(24)
        expect(summary.rounds[0].activeCount).toBe(5)
        expect(summary.rounds[0].pendingVoidCount).toBe(1)
        expect(summary.rounds[0].normalRemaining).toBe(0)
        expect(summary.rounds[0].remaining).toBe(1)
        // 作废缺口交给「作废名额补抽」，正常抽取从第2轮开始
        expect(summary.currentRoundIndex).toBe(1)
        expect(getNextNormalRoundIndex(thirdPrize(), people)).toBe(1)
        expect(getNormalRemainingCount(thirdPrize(), people)).toBe(24)
        expect(getPendingVoidGaps(people)).toHaveLength(1)
        expect(getPendingVoidGaps(people)[0].recordId).toBe('r6')
    })

    it('补抽名额归回原奖项原轮次：缺口填平、总名额不变', () => {
        const people = [
            ...[1, 2, 3, 4, 5].map(i => makePerson(`p${i}`, `人${i}`, '001', '三等奖', [{ recordId: `r${i}`, round: 0 }])),
            makePerson('p6', '人6', '001', '三等奖', [{ recordId: 'r6', round: 0, voided: true, voidTime: '2026-12-22 10:07:09' }]),
            // 补抽产生的新名额：归属第1轮，refillOf 指向原作废名额
            makePerson('p7', '人7', '001', '三等奖', [{ recordId: 'r7', round: 0, refillOf: 'r6', time: '2026-12-22 10:20:00' }]),
        ]
        const summary = getPrizeRoundSummary(thirdPrize(), people)

        expect(summary.drawnCount).toBe(6)
        expect(summary.voidCount).toBe(1)
        expect(summary.pendingVoidCount).toBe(0)
        expect(summary.refilledCount).toBe(1)
        expect(summary.rounds[0].activeCount).toBe(6)
        expect(summary.rounds[0].completed).toBe(true)
        expect(summary.rounds[0].normalRemaining).toBe(0)
        expect(getPendingVoidGaps(people)).toHaveLength(0)
        // 正常抽取不会重复补第1轮
        expect(getNextNormalRoundIndex(thirdPrize(), people)).toBe(1)
    })

    it('补抽名额再次作废：原缺口不再待补，由后继作废作为新缺口', () => {
        const people = [
            ...[1, 2, 3, 4, 5].map(i => makePerson(`p${i}`, `人${i}`, '001', '三等奖', [{ recordId: `r${i}`, round: 0 }])),
            makePerson('p6', '人6', '001', '三等奖', [{ recordId: 'r6', round: 0, voided: true, voidTime: '2026-12-22 10:07:09' }]),
            makePerson('p7', '人7', '001', '三等奖', [{ recordId: 'r7', round: 0, refillOf: 'r6', voided: true, voidTime: '2026-12-22 10:30:00' }]),
        ]
        const summary = getPrizeRoundSummary(thirdPrize(), people)
        const pending = getPendingVoidGaps(people)

        expect(summary.voidCount).toBe(2)
        expect(summary.pendingVoidCount).toBe(1)
        expect(summary.drawnCount).toBe(5)
        expect(pending).toHaveLength(1)
        // 链式：待补缺口是后继（补抽后又被作废的那一个），原缺口已被后继代表
        expect(pending[0].recordId).toBe('r7')
        expect(summary.rounds[0].normalRemaining).toBe(0)
    })

    it('多轮作废缺口可统一补抽：按奖项过滤、按作废时间排序', () => {
        const people = [
            ...[1, 2, 3, 4, 5, 6].map(i => makePerson(`p${i}`, `人${i}`, '001', '三等奖', [{ recordId: `r${i}`, round: 0 }])),
            makePerson('p7', '人7', '001', '三等奖', [{ recordId: 'v1', round: 1, voided: true, voidTime: '2026-12-22 11:00:00' }]),
            makePerson('p8', '人8', '001', '三等奖', [{ recordId: 'v2', round: 2, voided: true, voidTime: '2026-12-22 11:05:00' }]),
            makePerson('p9', '人9', '001', '三等奖', [{ recordId: 'v3', round: 2, voided: true, voidTime: '2026-12-22 11:06:00' }]),
            makePerson('p10', '人10', '002', '二等奖', [{ recordId: 'v4', round: 0, voided: true, voidTime: '2026-12-22 11:10:00' }]),
        ]
        const all = getPendingVoidGaps(people)
        expect(all.map(g => g.recordId)).toEqual(['v1', 'v2', 'v3', 'v4'])
        expect(getPendingVoidGaps(people, '001').map(g => g.recordId)).toEqual(['v1', 'v2', 'v3'])
        expect(getPendingVoidGaps(people, '002').map(g => g.recordId)).toEqual(['v4'])

        const summary = getPrizeRoundSummary(thirdPrize(), people)
        expect(summary.pendingVoidCount).toBe(3)
        expect(summary.drawnCount).toBe(6)
        // 每轮口径：正常未抽 = 名额 - 有效 - 待补作废
        expect(summary.rounds[1].pendingVoidCount).toBe(1)
        expect(summary.rounds[1].normalRemaining).toBe(5)
        expect(summary.rounds[2].pendingVoidCount).toBe(2)
        expect(summary.rounds[2].normalRemaining).toBe(4)
        // 正常抽取仍按顺序走还有“正常未抽”的最早轮次，作废缺口由补抽奖项单独处理
        expect(getNextNormalRoundIndex(thirdPrize(), people)).toBe(1)
    })

    it('中奖人数统计排除作废名额，并区分待补抽与已补抽', () => {
        const people = [
            makePerson('p1', '人1', '001', '三等奖', [{ recordId: 'r1', round: 0 }]),
            makePerson('p2', '人2', '001', '三等奖', [{ recordId: 'r2', round: 0, voided: true, voidTime: '2026-12-22 10:07:09' }]),
            makePerson('p3', '人3', '001', '三等奖', [{ recordId: 'r3', round: 0, refillOf: 'r2' }]),
            makePerson('p4', '人4', '001', '三等奖', [{ recordId: 'r4', round: 1, voided: true, voidTime: '2026-12-22 10:40:00' }]),
        ]
        const stats = computePrizeWinnerStats(people)
        expect(stats).toHaveLength(1)
        expect(stats[0].activeCount).toBe(2)
        expect(stats[0].voidCount).toBe(2)
        expect(stats[0].pendingVoidCount).toBe(1)
        expect(stats[0].refilledCount).toBe(1)
    })

    it('全部轮次仅剩作废缺口时：正常抽取无可抽名额（返回-1）', () => {
        const prize = { id: '003', name: '一等奖', count: 2, roundCount: 2, roundSize: 1, separateCount: { enable: true, countList: [{ id: '0', count: 1, isUsedCount: 0 }, { id: '1', count: 1, isUsedCount: 0 }] } }
        const people = [
            makePerson('p1', '人1', '003', '一等奖', [{ recordId: 'a1', round: 0, voided: true, voidTime: '2026-12-22 09:00:00' }]),
            makePerson('p2', '人2', '003', '一等奖', [{ recordId: 'a2', round: 1, voided: true, voidTime: '2026-12-22 09:10:00' }]),
        ]
        const summary = getPrizeRoundSummary(prize, people)
        expect(summary.pendingVoidCount).toBe(2)
        expect(summary.normalRemainingCount).toBe(0)
        expect(getNextNormalRoundIndex(prize, people)).toBe(-1)
    })
})
