import type { BackendMode, ServerHealth } from '@/utils/backendMode'
import Dexie from 'dexie'
import localforage from 'localforage'
import { nextTick, reactive } from 'vue'
import useStore from '@/store'
import { getAuthHeader } from '@/utils/auth'
import { ensureBackendMode, getBackendMode, getServerHealth, refreshServerHealth } from '@/utils/backendMode'
import { reconcilePrizeRounds, syncAlreadyRoundsFromAll } from '@/utils/winnerRecords'

const LS_KEYS = ['globalConfig', 'prizeConfig', 'lotteryLog', 'lotteryLogTs'] as const
const MEDIA_STORES = ['imgStore', 'audioStore'] as const
const META_KEY = 'lotterySyncMeta'
const CLIENT_ID = (() => {
    try {
        return crypto.randomUUID()
    }
    catch {
        return `c-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    }
})()

export const syncState = reactive({
    mode: 'local' as BackendMode,
    serverOnline: false,
    sseConnected: false,
    saving: false,
    lastSavedAt: '',
    revision: 0,
    lastError: '',
    dataDir: '',
    hasAdminPassword: false,
})

export interface Snapshot {
    schema: number
    localStorage: Record<string, string>
    persons: {
        allPersonList: any[]
        alreadyPersonList: any[]
    }
    media: Record<string, { key: string, fileName: string, type: string, data: string }[]>
}

interface SyncMeta {
    revision: number
    updatedAt: string
}

interface MediaCacheItem {
    sig: string
    item: { key: string, fileName: string, type: string, data: string }
}

// ---------------------------------------------------------------- 工具

function readMeta(): SyncMeta | null {
    try {
        const raw = localStorage.getItem(META_KEY)
        if (!raw) {
            return null
        }
        const m = JSON.parse(raw)
        if (m && typeof m.revision === 'number') {
            return m
        }
    }
    catch {}
    return null
}

// 每个页面标签各自记录自己已知的数据版本，避免多标签共享 localStorage 时
// 因写入时序导致“收到别人的保存事件但 meta 已被提前更新”而误判。
let pageRevision = readMeta()?.revision || 0

function writeMeta(revision: number, updatedAt: string) {
    const meta: SyncMeta = { revision, updatedAt }
    localStorage.setItem(META_KEY, JSON.stringify(meta))
    pageRevision = revision
    syncState.revision = revision
}

/** 配置类编辑页面：自动保存但不因别的窗口保存而自动刷新，避免打断输入 */
function isEditingPage(): boolean {
    try {
        const p = window.location.pathname
        // 中奖名单管理页属于实时同步展示页，不拦截远程更新
        if (p.includes('/config/person/already'))
            return false
        return p.includes('/config')
    }
    catch {
        return false
    }
}

async function existsLocalData(): Promise<boolean> {
    if (localStorage.getItem('globalConfig') || localStorage.getItem('prizeConfig')) {
        return true
    }
    try {
        const db = openPersonDb()
        await db.open()
        const count = await db.table('allPersonList').count()
        db.close()
        return count > 0
    }
    catch {
        return false
    }
}

let _db: any = null
function openPersonDb() {
    if (_db) {
        return _db
    }
    const db = new Dexie('person') as any
    db.version(1).stores({
        allPersonList: 'id,dateTime,type,uid,createTime',
        alreadyPersonList: 'id,dateTime,type,uid,createTime',
    })
    _db = db
    return db
}

function base64ToBytes(base64: string): Uint8Array {
    const bin = atob(base64)
    const len = bin.length
    const bytes = new Uint8Array(len)
    for (let i = 0; i < len; i++) {
        bytes[i] = bin.charCodeAt(i)
    }
    return bytes
}

function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const fr = new FileReader()
        fr.onload = () => {
            const s = String(fr.result || '')
            const idx = s.indexOf(',')
            resolve(idx >= 0 ? s.slice(idx + 1) : '')
        }
        fr.onerror = () => reject(fr.error)
        fr.readAsDataURL(blob)
    })
}

const mediaCache = new Map<string, MediaCacheItem>()

// ---------------------------------------------------------------- 采集快照

async function readPersons(): Promise<Snapshot['persons']> {
    try {
        const db = openPersonDb()
        await db.open()
        const all = await db.table('allPersonList').toArray()
        const already = await db.table('alreadyPersonList').toArray()
        return { allPersonList: all, alreadyPersonList: already }
    }
    catch (e) {
        console.warn('[sync] 读取 IndexedDB 人员失败', e)
        return { allPersonList: [], alreadyPersonList: [] }
    }
}

async function serializeMedia(): Promise<Snapshot['media']> {
    const out: Snapshot['media'] = {}
    for (const storeName of MEDIA_STORES) {
        const store = localforage.createInstance({ name: storeName })
        let keys: string[] = []
        try {
            keys = await store.keys()
        }
        catch {
            keys = []
        }
        const arr: Snapshot['media'][string] = []
        for (const key of keys) {
            let val: any = null
            try {
                val = await store.getItem(key)
            }
            catch {}
            if (!val) {
                continue
            }
            const blob: Blob | undefined = val.data
            const fileName = String(val.fileName || key)
            if (!(blob instanceof Blob)) {
                continue
            }
            const sig = `${fileName}|${blob.size}|${blob.type}|${(blob as File).lastModified || 0}`
            const ck = `${storeName}/${key}`
            let cached = mediaCache.get(ck)
            if (!cached || cached.sig !== sig) {
                cached = {
                    sig,
                    item: {
                        key,
                        fileName,
                        type: blob.type || '',
                        data: await blobToBase64(blob),
                    },
                }
                mediaCache.set(ck, cached)
            }
            arr.push(cached.item)
        }
        out[storeName] = arr
    }
    return out
}

function normalizePrizePayload(parsed: any, persons: Snapshot['persons']) {
    if (!parsed || typeof parsed !== 'object') {
        return false
    }
    const before = JSON.stringify({ parsed, persons })
    const pc = parsed.prizeConfig || parsed
    if (!pc || !Array.isArray(pc.prizeList)) {
        return false
    }
    for (const prize of pc.prizeList) {
        reconcilePrizeRounds(prize, persons.allPersonList || [])
    }
    const temp = pc.temporaryPrize
    if (temp && temp.isShow) {
        reconcilePrizeRounds(temp, persons.allPersonList || [])
        pc.temporaryPrize = temp
    }
    syncAlreadyRoundsFromAll(persons.allPersonList || [], persons.alreadyPersonList || [])
    const cur = pc.currentPrize
    if (cur) {
        const curId = String(cur.id ?? '')
        const curIsTemp = !!cur.isTemporary || curId === ''
        if (curIsTemp) {
            if (temp && temp.isShow) {
                pc.currentPrize = JSON.parse(JSON.stringify(temp))
            }
        }
        else {
            const match = pc.prizeList.find((p: any) => String(p.id) === curId)
            if (match) {
                pc.currentPrize = JSON.parse(JSON.stringify(match))
            }
        }
    }
    if (!parsed.prizeConfig && pc !== parsed) {
        // 兼容直接存 prizeConfig 自身的旧结构
        Object.assign(parsed, pc)
    }
    return before !== JSON.stringify({ parsed, persons })
}

async function writePersons(all: any[], already: any[]) {
    const db = openPersonDb()
    await db.open()
    await db.transaction('rw', db.table('allPersonList'), db.table('alreadyPersonList'), async () => {
        if (Array.isArray(all) && all.length) {
            await db.table('allPersonList').bulkPut(all)
        }
        if (Array.isArray(already) && already.length) {
            await db.table('alreadyPersonList').bulkPut(already)
        }
    })
}

/** 启动前修复：根据真实中奖记录给旧数据补齐轮次并重算所有奖项进度，保证前后端统一口径 */
export async function repairPrizeRoundData(): Promise<boolean> {
    const raw = localStorage.getItem('prizeConfig')
    if (!raw) {
        return false
    }
    try {
        const parsed = JSON.parse(raw)
        const persons = await readPersons()
        const beforePrize = raw
        const beforePersons = JSON.stringify(persons)
        normalizePrizePayload(parsed, persons)
        const changed = beforePrize !== JSON.stringify(parsed) || beforePersons !== JSON.stringify(persons)
        if (changed) {
            localStorage.setItem('prizeConfig', JSON.stringify(parsed))
            await writePersons(persons.allPersonList, persons.alreadyPersonList)
        }
        return changed
    }
    catch (e) {
        console.warn('[sync] 修复奖项轮次数据失败', e)
        return false
    }
}

export async function collectSnapshot(): Promise<Snapshot> {
    const ls: Record<string, string> = {}
    for (const k of LS_KEYS) {
        const v = localStorage.getItem(k)
        if (v !== null) {
            ls[k] = v
        }
    }
    const persons = await readPersons()
    // 每次采集快照前统一按中奖名额重算轮次与进度，防止任何页面读到/保存旧进度
    if (ls.prizeConfig) {
        try {
            const parsed = JSON.parse(ls.prizeConfig)
            if (normalizePrizePayload(parsed, persons)) {
                ls.prizeConfig = JSON.stringify(parsed)
            }
        }
        catch {}
    }
    const media = await serializeMedia()
    return {
        schema: 1,
        localStorage: ls,
        persons,
        media,
    }
}

// ---------------------------------------------------------------- 应用快照（恢复）

export async function applySnapshot(state: any): Promise<void> {
    hydrating = true
    try {
        const ls = state?.localStorage || {}
        for (const k of LS_KEYS) {
            if (typeof ls[k] === 'string') {
                localStorage.setItem(k, ls[k])
            }
            else {
                localStorage.removeItem(k)
            }
        }
        const persons = state?.persons || {}
        const db = openPersonDb()
        await db.open()
        await db.transaction('rw', db.table('allPersonList'), db.table('alreadyPersonList'), async () => {
            await db.table('allPersonList').clear()
            await db.table('alreadyPersonList').clear()
            if (Array.isArray(persons.allPersonList) && persons.allPersonList.length > 0) {
                await db.table('allPersonList').bulkAdd(persons.allPersonList)
            }
            if (Array.isArray(persons.alreadyPersonList) && persons.alreadyPersonList.length > 0) {
                await db.table('alreadyPersonList').bulkAdd(persons.alreadyPersonList)
            }
        })
        mediaCache.clear()
        for (const storeName of MEDIA_STORES) {
            const store = localforage.createInstance({ name: storeName })
            try {
                await store.clear()
            }
            catch {}
            const list = state?.media?.[storeName] || []
            for (const item of list) {
                if (!item || !item.data || !item.key) {
                    continue
                }
                try {
                    const bytes = base64ToBytes(item.data)
                    const file = new File([bytes as any], item.fileName || item.key, { type: item.type || 'application/octet-stream' })
                    await store.setItem(item.key, { data: file, fileName: item.fileName || item.key })
                }
                catch (e) {
                    console.warn('[sync] 恢复媒体文件失败', item.key, e)
                }
            }
        }
    }
    finally {
        hydrating = false
    }
}

// ---------------------------------------------------------------- 启动与同步循环

let hydrating = false
let bootstrapped = false
let needInitialSave = false
let lastSavedJson = ''
let pendingJson = ''
let pollTimer: any = null
let saveTimer: any = null
let fastTickTimer: any = null
let ticking = false
let reloading = false
let sse: EventSource | null = null
let retryTimer: any = null
let revisionPollTimer: any = null
// 界面配置页采用“草稿模式”：编辑期间不自动保存，只有点击“保存并刷新抽奖页”才落盘并刷新展示页
let faceDraftBaseline: string | null = null
// 奖项配置页采用“草稿模式”：编辑期间不自动保存、不自动刷新抽奖页，点击保存按钮才生效
let prizeDraftBaseline: string | null = null
let prizeDraftSnapshotProvider: (() => string) | null = null
// 手机遥控：抽奖页注册指令处理回调
let mobileCommandHandler: ((command: any) => void) | null = null

export function setMobileCommandHandler(handler: (command: any) => void) {
    mobileCommandHandler = handler
}

export function clearMobileCommandHandler(handler?: (command: any) => void) {
    if (!handler || mobileCommandHandler === handler) {
        mobileCommandHandler = null
    }
}

function isMobileHomePage(): boolean {
    try {
        return window.location.pathname.includes('/lottery/home')
    }
    catch {
        return false
    }
}

function isFaceConfigPage(): boolean {
    try {
        return window.location.pathname.includes('/config/global/face')
    }
    catch {
        return false
    }
}

/** 进入界面配置页时记录草稿基线；未保存就离开时用于恢复原配置 */
export function beginFaceConfigDraft(snapshot: string) {
    faceDraftBaseline = snapshot
}

/** 离开界面配置页时取出尚未保存的基线（已保存则为null） */
export function takeUnsavedFaceDraft(): string | null {
    const baseline = faceDraftBaseline
    faceDraftBaseline = null
    return baseline
}

/** 进入奖项配置页时记录草稿基线；保存成功后会自动以最新已保存内容刷新基线 */
export function beginPrizeConfigDraft(provider: string | (() => string)) {
    if (typeof provider === 'function') {
        prizeDraftSnapshotProvider = provider
        prizeDraftBaseline = provider()
    }
    else {
        prizeDraftSnapshotProvider = null
        prizeDraftBaseline = provider
    }
}

/** 保存成功后，把草稿基线更新为当前（已保存）状态，便于后续继续编辑再次回滚 */
function refreshPrizeDraftBaseline() {
    if (prizeDraftSnapshotProvider) {
        try {
            prizeDraftBaseline = prizeDraftSnapshotProvider()
            return
        }
        catch {}
    }
    prizeDraftBaseline = null
}

/** 离开奖项配置页时取出尚未保存的基线（无则返回null），并解除页面绑定 */
export function takeUnsavedPrizeDraft(): string | null {
    const baseline = prizeDraftBaseline
    prizeDraftBaseline = null
    prizeDraftSnapshotProvider = null
    return baseline
}

function isPrizeConfigPage(): boolean {
    try {
        return window.location.pathname.includes('/config/prize')
    }
    catch {
        return false
    }
}

function applyHealth(health: ServerHealth | null) {
    if (!health) {
        syncState.serverOnline = false
        return
    }
    syncState.serverOnline = true
    syncState.dataDir = health.dataDir || ''
    syncState.hasAdminPassword = !!health.hasAdminPassword
    syncState.revision = Number(health.stateRevision) || syncState.revision
}

/**
 * 应用启动前调用：探测服务；若服务端已有快照且本地无数据（或服务端更新），先把数据恢复进浏览器。
 */
export async function bootstrapPersistence(): Promise<void> {
    const mode = await ensureBackendMode()
    syncState.mode = mode
    if (mode !== 'server') {
        return
    }
    applyHealth(getServerHealth())
    try {
        const res = await fetch('/api/state', { cache: 'no-store' })
        if (!res.ok) {
            return
        }
        const data = await res.json()
        const meta = readMeta()
        const localHasData = await existsLocalData()
        if (data.exists && data.state) {
            const serverRev = Number(data.revision) || 0
            const localRev = meta?.revision || 0
            if (!localHasData || serverRev >= localRev) {
                // 本地服务是唯一数据源：刷新页面时无条件以服务端最新快照为准，
                // 避免本地缓存因 meta 版本号相同而保留旧配置。
                await applySnapshot(data.state)
                writeMeta(serverRev, data.updatedAt || '')
                syncState.lastSavedAt = data.updatedAt || ''
                needInitialSave = false
            }
            else if (localHasData && localRev > serverRev) {
                needInitialSave = true
            }
        }
        else if (localHasData) {
            // 已有本地数据、服务端为空：首次启动时把本地数据上传落盘
            needInitialSave = true
        }
        pageRevision = Number(data.revision) || 0
        syncState.revision = pageRevision
    }
    catch (e) {
        console.warn('[sync] 初始化读取服务端数据失败', e)
    }
}

/** 应用挂载后调用：启动 SSE 与自动保存轮询 */
export async function startPersistenceLoop(): Promise<void> {
    if (bootstrapped) {
        return
    }
    bootstrapped = true
    if (getBackendMode() !== 'server') {
        syncState.mode = 'local'
        return
    }
    connectSSE()
    if (!needInitialSave) {
        try {
            const snap = await collectSnapshot()
            lastSavedJson = JSON.stringify(snap)
        }
        catch {}
    }
    // 只有配置这类可编辑页面才运行定时自动保存；
    // 抽奖页、中奖名单页属于展示页，只在抽奖确认等动作时显式保存，避免把其他标签的改动重复回写。
    if (isEditingPage()) {
        pollTimer = setInterval(tick, 1500)
        // 后台配置改动后立即采集保存，不再等待定时轮询，前端刷新/同步可马上拿到新配置
        try {
            const { globalConfig, personConfig, prizeConfig } = useStore()
            const scheduleFastTick = () => {
                if (fastTickTimer) {
                    return
                }
                fastTickTimer = setTimeout(() => {
                    fastTickTimer = null
                    tick()
                }, 100)
            }
            globalConfig.$subscribe(scheduleFastTick, { detached: true, deep: true })
            personConfig.$subscribe(scheduleFastTick, { detached: true, deep: true })
            prizeConfig.$subscribe(scheduleFastTick, { detached: true, deep: true })
        }
        catch (e) {
            console.warn('[sync] 启动配置即时保存监听失败', e)
        }
    }
    else {
        // 展示页兜底：SSE 偶发断开或事件丢失时，定时检查服务端版本并同步刷新
        revisionPollTimer = setInterval(checkServerRevision, 2000)
    }
    // 后台点击保存时写入刷新标记，同浏览器其他展示页收到 storage 事件后自动刷新
    window.addEventListener('storage', (e) => {
        if (e.key === 'lotteryRefreshPing' && !isEditingPage()) {
            window.location.reload()
        }
    })
    // 编辑页隐藏/切换前尽量触发一次保存；展示页切回前台时立即检查是否有新配置
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && isEditingPage() && !isFaceConfigPage() && !isPrizeConfigPage()) {
            flushSnapshotNow()
        }
        else if (document.visibilityState === 'visible' && !isEditingPage()) {
            checkServerRevision()
        }
    })
}

/** 展示页同步：发现服务端版本比当前页新，就拉取最新快照并刷新页面 */
async function syncFromServerAndReload(revision: number): Promise<void> {
    if (reloading) {
        return
    }
    reloading = true
    try {
        const res = await fetch('/api/state', { cache: 'no-store' })
        if (res.ok) {
            const j = await res.json()
            if (j.exists && j.state && Number(j.revision) >= revision) {
                await applySnapshot(j.state)
                writeMeta(Number(j.revision) || 0, j.updatedAt || '')
                syncState.lastSavedAt = j.updatedAt || ''
            }
        }
    }
    catch (e) {
        reloading = false
        console.warn('[sync] 拉取服务端最新数据失败', e)
        return
    }
    window.location.reload()
}

async function checkServerRevision(): Promise<void> {
    if (reloading || hydrating || syncState.saving || isEditingPage()) {
        return
    }
    try {
        const res = await fetch('/api/health', { cache: 'no-store' })
        if (!res.ok) {
            return
        }
        const j = await res.json()
        syncState.serverOnline = true
        const rev = Number(j.stateRevision) || 0
        if (rev > pageRevision) {
            await syncFromServerAndReload(rev)
        }
    }
    catch {}
}

function connectSSE() {
    if (typeof EventSource === 'undefined') {
        return
    }
    if (sse) {
        try {
            sse.close()
        }
        catch {}
        sse = null
    }
    try {
        const role = isMobileHomePage() ? 'home' : 'display'
        sse = new EventSource(`/api/events?role=${role}&clientId=${encodeURIComponent(CLIENT_ID)}`)
    }
    catch {
        return
    }
    sse.onopen = () => {
        syncState.sseConnected = true
        if (retryTimer) {
            clearTimeout(retryTimer)
            retryTimer = null
        }
    }
    sse.onerror = () => {
        syncState.sseConnected = false
    }
    sse.addEventListener('state', (ev: any) => {
        handleRemoteState(ev)
    })
    sse.addEventListener('refresh', () => {
        // 后台点击“保存并刷新抽奖页”时，展示页无条件刷新
        if (!isEditingPage()) {
            window.location.reload()
        }
    })
    sse.addEventListener('claim-updated', (ev: any) => {
        // 领奖状态更新不递增数据版本：只有后台中奖名单页需要立即拉取最新领取状态并刷新
        // （抽奖页等其他页面不刷新，避免打断抽奖动画；它们下次保存时服务端会自动合并领取状态）
        try {
            const path = window.location.pathname
            if (!path.includes('/config/person/already')) {
                return
            }
            const data = JSON.parse(ev.data || '{}')
            syncFromServerAndReload(Number(data.revision) || pageRevision)
        }
        catch {}
    })
    sse.addEventListener('mobile-command', (ev: any) => {
        try {
            const command = JSON.parse(ev.data)
            if (mobileCommandHandler) {
                mobileCommandHandler(command)
            }
        }
        catch (e) {
            console.warn('[sync] 解析手机遥控指令失败', e)
        }
    })
    sse.addEventListener('hello', async (ev: any) => {
        try {
            const data = JSON.parse(ev.data)
            const rev = Number(data.revision) || 0
            if (!isEditingPage() && rev > pageRevision) {
                await syncFromServerAndReload(rev)
            }
        }
        catch {}
    })
}

async function handleRemoteState(ev: MessageEvent) {
    try {
        const data = JSON.parse(ev.data)
        if (data.clientId === CLIENT_ID) {
            return
        }
        // 正在编辑配置的页面绝不自动刷新，否则会打断输入并丢失尚未保存的文字
        if (isEditingPage()) {
            return
        }
        if (Number(data.revision) > pageRevision) {
            await syncFromServerAndReload(Number(data.revision))
        }
    }
    catch (e) {
        reloading = false
        console.warn('[sync] 处理远程更新失败', e)
    }
}

async function tick() {
    if (ticking || hydrating || reloading || syncState.saving || !bootstrapped) {
        return
    }
    // 界面配置页不自动保存，避免抽奖页自动刷新；仅在点击保存按钮时由 flushSnapshotNow 保存
    if (isFaceConfigPage()) {
        return
    }
    // 奖项配置页不自动保存，避免抽奖页自动刷新；仅在点击保存按钮时由 flushSnapshotNow 保存
    if (isPrizeConfigPage()) {
        return
    }
    ticking = true
    try {
        const snap = await collectSnapshot()
        const json = JSON.stringify(snap)
        if (json === lastSavedJson) {
            return
        }
        pendingJson = json
        scheduleFlush(isEditingPage() ? 150 : 450)
    }
    catch (e) {
        console.warn('[sync] 采集快照失败', e)
    }
    finally {
        ticking = false
    }
}

function scheduleFlush(delay: number) {
    if (saveTimer) {
        return
    }
    saveTimer = setTimeout(() => {
        saveTimer = null
        flushSnapshotNow(undefined, false)
    }, delay)
}

async function doSave(json: string, authOverride?: string): Promise<{ ok: boolean, conflict?: boolean, message?: string }> {
    const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Client-Id': CLIENT_ID,
    }
    const auth = authOverride || getAuthHeader()
    if (auth) {
        headers.Authorization = auth
    }
    let res: Response
    try {
        res = await fetch('/api/state', {
            method: 'PUT',
            headers,
            body: JSON.stringify({
                baseRevision: pageRevision,
                clientId: CLIENT_ID,
                state: JSON.parse(json),
            }),
        })
    }
    catch (e) {
        return { ok: false, message: '无法连接本地抽奖服务' }
    }
    if (res.ok) {
        const j = await res.json()
        writeMeta(Number(j.revision) || 0, j.updatedAt || '')
        syncState.lastSavedAt = j.updatedAt || new Date().toISOString()
        syncState.lastError = ''
        await refreshServerHealth().then(applyHealth).catch(() => {})
        return { ok: true }
    }
    if (res.status === 409) {
        return { ok: false, conflict: true, message: 'revision conflict' }
    }
    let msg = `保存失败（${res.status}）`
    try {
        const j = await res.json()
        if (j?.message) {
            msg = j.message
        }
    }
    catch {}
    return { ok: false, message: msg }
}

/** 立即保存当前数据到服务端磁盘；authOverride 用于抽奖页敏感操作临时管理员令牌 */
export async function flushSnapshotNow(authOverride?: string, forceFresh = true): Promise<{ ok: boolean, message?: string }> {
    if (getBackendMode() !== 'server') {
        return { ok: false, message: '当前不是服务端模式（请用 启动抽奖.bat 启动）' }
    }
    if (syncState.saving) {
        return { ok: true, message: '正在保存中' }
    }
    if (forceFresh) {
        pendingJson = ''
        // 等待Pinia持久化把最新状态写入localStorage后再采集
        await nextTick()
    }
    let json = pendingJson
    if (!json) {
        try {
            json = JSON.stringify(await collectSnapshot())
        }
        catch (e: any) {
            return { ok: false, message: e?.message || '采集数据失败' }
        }
    }
    if (json === lastSavedJson) {
        faceDraftBaseline = null
        refreshPrizeDraftBaseline()
        return { ok: true, message: '已是最新' }
    }
    syncState.saving = true
    let result = await doSave(json, authOverride)
    if (!result.ok && result.conflict) {
        // 编辑页遇到版本冲突不能自动刷新，否则会丢失正在输入的内容，只提示用户手动处理
        if (isEditingPage()) {
            syncState.saving = false
            syncState.lastError = '其他窗口已保存了更新的数据，请刷新页面确认后再编辑'
            return { ok: false, message: syncState.lastError }
        }
        // 版本冲突：若服务端更新，则恢复并刷新；否则以服务端最新版本为基线重试一次
        try {
            const r2 = await fetch('/api/state', { cache: 'no-store' })
            const j2 = await r2.json()
            if (j2.exists && Number(j2.revision) > pageRevision) {
                reloading = true
                await applySnapshot(j2.state)
                writeMeta(j2.revision, j2.updatedAt || '')
                window.location.reload()
                syncState.saving = false
                return { ok: true, message: '数据已同步更新，页面刷新中' }
            }
            if (j2.exists) {
                writeMeta(Number(j2.revision) || 0, j2.updatedAt || '')
                result = await doSave(json, authOverride)
            }
        }
        catch {}
    }
    syncState.saving = false
    if (result.ok) {
        lastSavedJson = json
        pendingJson = ''
        faceDraftBaseline = null
        refreshPrizeDraftBaseline()
        // 保存期间又有新变化，继续保存
        scheduleFlush(300)
        return { ok: true }
    }
    if (result.message) {
        syncState.lastError = result.message
    }
    return { ok: false, message: result.message || syncState.lastError }
}

// 页面关闭前用 sendBeacon 兜底（不带令牌，只能保存抽奖推进类数据）
window.addEventListener('beforeunload', () => {
    if (getBackendMode() !== 'server' || !pendingJson || pendingJson === lastSavedJson) {
        return
    }
    try {
        const blob = new Blob([JSON.stringify({
            baseRevision: pageRevision,
            clientId: CLIENT_ID,
            state: JSON.parse(pendingJson),
        })], { type: 'application/json' })
        navigator.sendBeacon('/api/state', blob)
    }
    catch {}
})

export function getSyncClientId() {
    return CLIENT_ID
}

/** 强制拉取服务端最新快照并覆盖本地，然后刷新页面 */
export async function restoreFromServerAndReload(): Promise<void> {
    if (getBackendMode() !== 'server') {
        throw new Error('未连接本地服务')
    }
    reloading = true
    try {
        const res = await fetch('/api/state', { cache: 'no-store' })
        if (!res.ok) {
            throw new Error(`读取服务端数据失败（${res.status}）`)
        }
        const j = await res.json()
        if (!j.exists || !j.state) {
            throw new Error('服务端还没有保存过数据')
        }
        await applySnapshot(j.state)
        writeMeta(Number(j.revision) || 0, j.updatedAt || '')
    }
    catch (e) {
        reloading = false
        throw e
    }
    window.location.reload()
}