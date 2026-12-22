export type MobileLotteryStatus = 'init' | 'ready' | 'running' | 'end'
export type MobileAction = 'start' | 'draw' | 'continue'

export interface MobileSnapshot {
    ok?: boolean
    online: boolean
    controllerId: string
    status: MobileLotteryStatus
    prizeName: string
    usedCount: number
    count: number
    canOperate: boolean
    ready: boolean
    allDone: boolean
    notice?: string
    updatedAt: number
    serverTime: number
}

export interface HomeMobileReport {
    clientId: string
    status: MobileLotteryStatus
    prizeName: string
    usedCount: number
    count: number
    canOperate: boolean
    ready: boolean
    allDone: boolean
    notice?: string
}

export async function reportMobileStatus(payload: HomeMobileReport): Promise<void> {
    try {
        await fetch('/api/mobile/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            keepalive: true,
        })
    }
    catch {}
}

export async function fetchMobileStatus(): Promise<MobileSnapshot | null> {
    try {
        const res = await fetch('/api/mobile/status', { cache: 'no-store' })
        if (!res.ok) {
            return null
        }
        return await res.json()
    }
    catch {
        return null
    }
}

export interface MobileCommandResult {
    ok: boolean
    status: number
    message?: string
    commandId?: string
    serverTime?: number
}

export async function sendMobileCommand(action: MobileAction, id: string): Promise<MobileCommandResult> {
    try {
        const res = await fetch('/api/mobile/command', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, id }),
        })
        let data: any = null
        try {
            data = await res.json()
        }
        catch {}
        return {
            ok: res.ok,
            status: res.status,
            message: data?.message || '',
            commandId: data?.commandId,
            serverTime: data?.serverTime,
        }
    }
    catch {
        return { ok: false, status: 0, message: '网络连接失败，请检查手机与电脑是否在同一局域网' }
    }
}