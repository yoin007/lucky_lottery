export interface LotteryLogInput {
    action?: string
    prize: string
    count: number
    names: string[]
    detail?: string
    source?: string
}

export function appendLotteryLog(entry: LotteryLogInput) {
    try {
        const logs = JSON.parse(window.localStorage.getItem('lotteryLog') || '[]')
        const list = Array.isArray(logs) ? logs : []
        list.push({
            time: new Date().toLocaleString('zh-CN', { hour12: false }),
            ...entry,
        })
        window.localStorage.setItem('lotteryLog', JSON.stringify(list))
        window.localStorage.setItem('lotteryLogTs', String(Date.now()))
    }
    catch (e) {
        console.warn('写入抽奖日志失败', e)
    }
}