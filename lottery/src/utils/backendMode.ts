export type BackendMode = 'server' | 'local'

export interface ServerHealth {
    ok: boolean
    name?: string
    serverTime?: string
    dataDir?: string
    hasAdminPassword?: boolean
    stateRevision?: number
    stateUpdatedAt?: string
    clients?: number
    pid?: number
}

let mode: BackendMode | null = null
let detecting: Promise<BackendMode> | null = null
let healthCache: ServerHealth | null = null

async function fetchHealth(timeoutMs = 1800): Promise<ServerHealth | null> {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
        const res = await fetch('/api/health', { cache: 'no-store', signal: ctrl.signal })
        if (!res.ok) {
            return null
        }
        const data = await res.json()
        if (data && data.ok && data.name === 'lucky-lottery-server') {
            return data as ServerHealth
        }
        return null
    }
    catch {
        return null
    }
    finally {
        clearTimeout(timer)
    }
}

/** 探测是否存在本地 Node 服务（/api/health），结果缓存 */
export async function ensureBackendMode(force = false): Promise<BackendMode> {
    if (mode && !force) {
        return mode
    }
    if (detecting && !force) {
        return detecting
    }
    detecting = (async () => {
        const h = await fetchHealth()
        if (h) {
            healthCache = h
            mode = 'server'
        }
        else {
            healthCache = null
            mode = 'local'
        }
        return mode
    })()
    const m = await detecting
    detecting = null
    return m
}

export function getBackendMode(): BackendMode {
    return mode || 'local'
}

export function getServerHealth(): ServerHealth | null {
    return healthCache
}

export async function refreshServerHealth(): Promise<ServerHealth | null> {
    const h = await fetchHealth()
    if (h) {
        healthCache = h
        mode = 'server'
    }
    return h
}