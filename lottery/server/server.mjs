#!/usr/bin/env node
/**
 * 本地抽奖服务（零依赖，仅使用 Node 内置模块）
 * 功能：
 *  1. 托管 dist 静态页面（/lottery/*）
 *  2. 服务端密码校验（后台管理密码 / 领奖授权密码，PBKDF2-SHA256）
 *  3. 数据自动落盘 data/state.json（原子写入 + 备份轮转 + 审计日志）
 *  4. SSE 实时通知，多屏/多窗口同步
 *
 * 用法：
 *   node server/server.mjs [--port=2027] [--host=127.0.0.1] [--data=./data]
 *   node server/server.mjs --reset=admin|claim|all
 * 端口优先级：--port 参数 > LOTTERY_PORT 环境变量 > PORT 环境变量 > 上级目录 端口配置.txt > 默认 2027
 */
import crypto from 'node:crypto'
import dgram from 'node:dgram'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')

function parseArgs(argv) {
    const out = {}
    for (const a of argv.slice(2)) {
        const m = /^--([^=]+)(?:=(.*))?$/.exec(a)
        if (m) {
            out[m[1]] = m[2] === undefined ? true : m[2]
        }
    }
    return out
}
const args = parseArgs(process.argv)

const DEFAULT_PORT = 2027

function readConfiguredPort() {
    const candidates = [
        path.resolve(PROJECT_ROOT, '..', '端口配置.txt'),
        path.join(PROJECT_ROOT, '端口配置.txt'),
    ]
    for (const file of candidates) {
        try {
            if (!fs.existsSync(file))
                continue
            const content = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
            const line = content.split(/\r?\n/).map(s => s.trim()).find(Boolean)
            if (!line)
                continue
            const match = /^(\d+)/.exec(line)
            if (match)
                return match[1]
        }
        catch {}
    }
    return ''
}

const rawPort = args.port !== true && args.port
    ? args.port
    : (process.env.LOTTERY_PORT || process.env.PORT || readConfiguredPort() || DEFAULT_PORT)
const PORT = Number(rawPort)
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    console.error(`[server] 端口配置无效：${rawPort}，请填写 1-65535 之间的数字（默认 ${DEFAULT_PORT}）`)
    process.exit(1)
}
// 默认监听所有网卡，便于同一局域网内的手机访问手机遥控页；仅本机使用时可传 --host=127.0.0.1
const HOST = String(args.host || process.env.HOST || '0.0.0.0')
const DIST_DIR = path.resolve(args.dist || process.env.LOTTERY_DIST_DIR || path.join(PROJECT_ROOT, 'dist'))
const STATIC_DIR = path.join(PROJECT_ROOT, 'static')
const MUSIC_DIR = path.join(STATIC_DIR, 'Music')
const DATA_DIR = path.resolve(args.data || process.env.LOTTERY_DATA_DIR || path.join(PROJECT_ROOT, 'data'))
const STATE_FILE = path.join(DATA_DIR, 'state.json')
const AUTH_FILE = path.join(DATA_DIR, 'auth.json')
const SESSION_FILE = path.join(DATA_DIR, 'sessions.json')
const BACKUP_DIR = path.join(DATA_DIR, 'backups')
const LOG_DIR = path.join(DATA_DIR, 'logs')
const CLAIM_PHOTO_DIR = path.join(DATA_DIR, 'claim-photos')

const ITERATIONS = 120000
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000
const MAX_BODY = 200 * 1024 * 1024
const MAX_MUSIC_UPLOAD = 100 * 1024 * 1024
const MAX_CLAIM_PHOTO_SIZE = 10 * 1024 * 1024
const MAX_BACKUPS = 60

// ---------------------------------------------------------------- 工具

function ensureDirSync(dir) {
    fs.mkdirSync(dir, { recursive: true })
}
ensureDirSync(DATA_DIR)
ensureDirSync(BACKUP_DIR)
ensureDirSync(LOG_DIR)

function nowIso() {
    return new Date().toISOString()
}

function pad(n) {
    return String(n).padStart(2, '0')
}

function stamp(d = new Date()) {
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

function sha256(text) {
    return crypto.createHash('sha256').update(text).digest('hex')
}

function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v)
}

function atomicWriteSync(file, content) {
    const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    fs.writeFileSync(tmp, content)
    try {
        fs.renameSync(tmp, file)
    }
    catch {
        try {
            fs.unlinkSync(file)
        }
        catch {}
        fs.renameSync(tmp, file)
    }
}

function appendLog(file, line) {
    try {
        fs.appendFileSync(file, `${line}\n`)
    }
    catch (e) {
        console.error('[log] 写入失败', e)
    }
}

// ---------------------------------------------------------------- 鉴权数据

function loadJson(file, fallback) {
    try {
        if (!fs.existsSync(file)) {
            return fallback
        }
        return JSON.parse(fs.readFileSync(file, 'utf8'))
    }
    catch {
        return fallback
    }
}

let authData = loadJson(AUTH_FILE, {})
if (!isPlainObject(authData)) {
    authData = {}
}

function saveAuthData() {
    atomicWriteSync(AUTH_FILE, JSON.stringify(authData, null, 2))
}

function hashPassword(plain, saltHex, iterations) {
    return crypto.pbkdf2Sync(String(plain), Buffer.from(saltHex, 'hex'), iterations || ITERATIONS, 32, 'sha256').toString('hex')
}

function verifyPasswordHash(role, plain) {
    const rec = authData[role]
    if (!rec || !rec.salt || !rec.hash) {
        return false
    }
    try {
        const input = Buffer.from(hashPassword(plain, rec.salt, rec.iterations), 'hex')
        const target = Buffer.from(rec.hash, 'hex')
        return input.length === target.length && crypto.timingSafeEqual(input, target)
    }
    catch {
        return false
    }
}

function createPasswordRecord(plain) {
    const salt = crypto.randomBytes(16).toString('hex')
    const iterations = ITERATIONS
    return {
        salt,
        iterations,
        hash: hashPassword(plain, salt, iterations),
        updatedAt: nowIso(),
    }
}

function hasPassword(role) {
    return !!(authData[role] && authData[role].hash)
}

/** 角色归一化：admin 后台管理、claim 手机领奖授权 */
function normalizeAuthRole(v) {
    if (v === 'claim') {
        return v
    }
    return 'admin'
}

const AUTH_ROLES = ['admin', 'claim']
const ROLE_LABELS = {
    admin: '后台管理密码',
    claim: '领奖授权密码',
}

/** 校验领奖访问令牌（Authorization: Bearer 或 ?token=），后台管理员与领奖授权均可用 */
function getClaimAccess(req, url) {
    const bearer = readBearer(req)
    const queryToken = url?.searchParams?.get('token') || ''
    const token = bearer || queryToken
    if (!token) {
        return null
    }
    const rec = sessions.get(sha256(token))
    if (!rec || rec.expiresAt <= Date.now()) {
        return null
    }
    if (rec.role !== 'admin' && rec.role !== 'claim') {
        return null
    }
    return { role: rec.role, expiresAt: rec.expiresAt }
}

// 会话：内存 + sessions.json（只存 token 哈希）
let sessions = new Map()
try {
    const saved = loadJson(SESSION_FILE, {})
    for (const [k, v] of Object.entries(saved || {})) {
        if (v && v.role && v.expiresAt > Date.now()) {
            sessions.set(k, v)
        }
    }
}
catch {}

let sessionDirtyTimer = null
function saveSessionsSoon() {
    if (sessionDirtyTimer) {
        return
    }
    sessionDirtyTimer = setTimeout(() => {
        sessionDirtyTimer = null
        const obj = {}
        for (const [k, v] of sessions.entries()) {
            obj[k] = v
        }
        try {
            atomicWriteSync(SESSION_FILE, JSON.stringify(obj))
        }
        catch (e) {
            console.warn('[sessions] 保存失败', e)
        }
    }, 200)
}

function issueToken(role) {
    const token = crypto.randomBytes(24).toString('hex')
    const expiresAt = Date.now() + TOKEN_TTL_MS
    sessions.set(sha256(token), { role, expiresAt, createdAt: Date.now() })
    // 清理过期
    for (const [k, v] of sessions.entries()) {
        if (v.expiresAt <= Date.now()) {
            sessions.delete(k)
        }
    }
    saveSessionsSoon()
    return { token, expiresAt }
}

function readBearer(req) {
    const h = req.headers.authorization || ''
    const m = /^Bearer\s+(.+)$/i.exec(h)
    return m ? m[1].trim() : ''
}

function getTokenInfo(req) {
    const token = readBearer(req)
    if (!token) {
        return null
    }
    const key = sha256(token)
    const rec = sessions.get(key)
    if (!rec) {
        return null
    }
    if (rec.expiresAt <= Date.now()) {
        sessions.delete(key)
        saveSessionsSoon()
        return null
    }
    return { key, role: rec.role, expiresAt: rec.expiresAt }
}

function revokeRoleSessions(role) {
    for (const [k, v] of sessions.entries()) {
        if (v.role === role) {
            sessions.delete(k)
        }
    }
    saveSessionsSoon()
}

// 登录失败限流
const loginAttempts = new Map()
function lockSeconds(key) {
    const a = loginAttempts.get(key)
    if (a && a.until && a.until > Date.now()) {
        return Math.ceil((a.until - Date.now()) / 1000)
    }
    return 0
}
function recordLoginFail(key) {
    const a = loginAttempts.get(key) || { count: 0, until: 0 }
    a.count += 1
    if (a.count >= 5) {
        a.until = Date.now() + 30000
        a.count = 0
    }
    loginAttempts.set(key, a)
}
function clearLoginFail(key) {
    loginAttempts.delete(key)
}

// ---------------------------------------------------------------- 状态快照

let cachedState = null // { revision, updatedAt, clientId, state }
let lastBackupAt = 0
let stateWasNormalizedOnLoad = false

// ---- 轮次与名额统一口径（服务端兜底：始终由真实中奖记录反推奖项进度） ----
function ensurePersonSlotMetaServer(person) {
    if (!person || typeof person !== 'object') {
        return null
    }
    const ids = Array.isArray(person.prizeId) ? person.prizeId.map(v => String(v ?? '')) : []
    const len = ids.length
    const arr = (v, fill) => Array.isArray(v) ? v.slice(0, len) : []
    const names = arr(person.prizeName, '')
    const times = arr(person.prizeTime, '')
    const recordIds = arr(person.prizeRecordId, '')
    const voids = arr(person.prizeVoid, false)
    const voidTimes = arr(person.prizeVoidTime, '')
    const rounds = arr(person.prizeRound, -1)
    const refillOfs = arr(person.prizeRefillOf, '')
    const claimeds = arr(person.prizeClaimed, false)
    const claimTimes = arr(person.prizeClaimTime, '')
    const claimPhotos = arr(person.prizeClaimPhoto, '')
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
            recordIds[i] = `legacy:${String(person.id ?? '')}:${i}:${ids[i]}`
        }
        voids[i] = voids[i] === true
        if (!voids[i]) {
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
    return { ids, names, times, recordIds, voids, voidTimes, rounds, refillOfs, claimeds, claimTimes, claimPhotos }
}

function ensurePrizeRoundListServer(prize) {
    if (!prize || typeof prize !== 'object') {
        return []
    }
    if (!prize.separateCount || typeof prize.separateCount !== 'object') {
        prize.separateCount = { enable: true, countList: [] }
    }
    let list = prize.separateCount.countList
    if (!Array.isArray(list) || list.length === 0) {
        const total = Math.max(0, Number(prize.count) || 0)
        list = []
        if (total > 0) {
            const M = Math.max(1, Number(prize.roundCount) || 1)
            const N = Math.max(1, Number(prize.roundSize) || total)
            let remain = total
            for (let i = 0; i < M && remain > 0; i++) {
                const c = Math.min(N, remain)
                list.push({ id: String(i), count: c, isUsedCount: 0 })
                remain -= c
            }
        }
        prize.separateCount.countList = list
    }
    prize.separateCount.enable = true
    list.forEach((r, i) => {
        r.id = String(r?.id ?? i)
        r.count = Math.max(0, Number(r?.count) || 0)
        r.isUsedCount = Math.max(0, Number(r?.isUsedCount) || 0)
    })
    return list
}

function reconcilePrizeRoundsServer(prize, allPeople) {
    const rounds = ensurePrizeRoundListServer(prize)
    const pid = String(prize?.id ?? '')
    const refs = []
    for (const person of allPeople || []) {
        const ids = Array.isArray(person?.prizeId) ? person.prizeId.map(v => String(v ?? '')) : []
        if (!ids.includes(pid)) {
            continue
        }
        const meta = ensurePersonSlotMetaServer(person)
        meta.ids.forEach((id, i) => {
            if (id === pid) {
                refs.push({
                    person,
                    index: i,
                    voided: meta.voids[i] === true,
                    time: meta.times[i] || '',
                    recordId: meta.recordIds[i] || '',
                    roundIndex: meta.rounds[i],
                    roundsRef: meta.rounds,
                })
            }
        })
    }
    const occupancy = new Array(rounds.length).fill(0)
    const missing = []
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
            continue
        }
        let target = rounds.findIndex((_, i) => occupancy[i] < Math.max(1, Number(rounds[i].count) || 0))
        if (target < 0) {
            target = rounds.length - 1
        }
        ref.roundIndex = target
        ref.roundsRef[ref.index] = target
        occupancy[target] += 1
    }
    const active = new Array(rounds.length).fill(0)
    for (const ref of refs) {
        if (ref.roundIndex >= 0 && ref.roundIndex < rounds.length && !ref.voided) {
            active[ref.roundIndex] += 1
        }
    }
    rounds.forEach((r, i) => {
        r.isUsedCount = active[i] || 0
    })
    const totalActive = active.reduce((a, b) => a + b, 0)
    prize.isUsedCount = totalActive
    prize.isUsed = Number(prize.count) > 0 && totalActive >= Number(prize.count)
    return totalActive
}

function syncAlreadyRoundsServer(allPeople, alreadyPeople) {
    const map = new Map()
    const claimMap = new Map()
    for (const person of allPeople || []) {
        const ids = Array.isArray(person?.prizeId) ? person.prizeId : []
        if (!ids.length) {
            continue
        }
        const meta = ensurePersonSlotMetaServer(person)
        meta.recordIds.forEach((recordId, i) => {
            if (meta.rounds[i] >= 0) {
                map.set(String(recordId), meta.rounds[i])
            }
            if (!claimMap.has(String(recordId))) {
                claimMap.set(String(recordId), {
                    claimed: meta.claimeds[i] === true,
                    claimTime: meta.claimTimes[i] || '',
                    claimPhoto: meta.claimPhotos[i] || '',
                })
            }
        })
    }
    for (const person of alreadyPeople || []) {
        const ids = Array.isArray(person?.prizeId) ? person.prizeId : []
        if (!ids.length) {
            continue
        }
        const meta = ensurePersonSlotMetaServer(person)
        meta.recordIds.forEach((recordId, i) => {
            const mapped = map.get(String(recordId))
            if (mapped !== undefined) {
                meta.rounds[i] = mapped
            }
            const claim = claimMap.get(String(recordId))
            if (claim) {
                meta.claimeds[i] = claim.claimed
                meta.claimTimes[i] = claim.claimed ? claim.claimTime : ''
                meta.claimPhotos[i] = claim.claimed ? claim.claimPhoto : ''
            }
        })
    }
}

function normalizeRoundState(state) {
    if (!state || !state.localStorage || typeof state.localStorage.prizeConfig !== 'string' || !state.persons) {
        return false
    }
    try {
        const beforeRaw = state.localStorage.prizeConfig
        const parsed = JSON.parse(beforeRaw)
        const pc = parsed?.prizeConfig || parsed
        if (!pc || !Array.isArray(pc.prizeList)) {
            return false
        }
        const all = Array.isArray(state.persons.allPersonList) ? state.persons.allPersonList : []
        const already = Array.isArray(state.persons.alreadyPersonList) ? state.persons.alreadyPersonList : []
        const beforePersons = JSON.stringify({ all, already })
        for (const prize of pc.prizeList) {
            reconcilePrizeRoundsServer(prize, all)
        }
        const temp = pc.temporaryPrize
        if (temp && temp.isShow) {
            reconcilePrizeRoundsServer(temp, all)
        }
        syncAlreadyRoundsServer(all, already)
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
                const match = pc.prizeList.find(p => String(p.id) === curId)
                if (match) {
                    pc.currentPrize = JSON.parse(JSON.stringify(match))
                }
            }
        }
        if (!parsed.prizeConfig && pc !== parsed) {
            Object.assign(parsed, pc)
        }
        const nextRaw = JSON.stringify(parsed)
        const changed = nextRaw !== beforeRaw || JSON.stringify({ all, already }) !== beforePersons
        if (nextRaw !== beforeRaw) {
            state.localStorage.prizeConfig = nextRaw
        }
        return changed
    }
    catch {
        return false
    }
}

function loadStateFromDisk() {
    try {
        if (!fs.existsSync(STATE_FILE)) {
            cachedState = null
            return
        }
        const obj = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
        if (obj && obj.state) {
            stateWasNormalizedOnLoad = normalizeRoundState(obj.state)
            cachedState = {
                revision: Number(obj.revision) || 1,
                updatedAt: obj.updatedAt || nowIso(),
                clientId: obj.clientId || '',
                state: obj.state,
            }
        }
    }
    catch (e) {
        console.error('[state] 读取 state.json 失败', e)
        cachedState = null
    }
}
loadStateFromDisk()

function validateSnapshot(state) {
    if (!isPlainObject(state)) {
        return 'state 必须是对象'
    }
    if (!isPlainObject(state.localStorage)) {
        return '缺少 localStorage'
    }
    for (const k of Object.keys(state.localStorage)) {
        if (typeof state.localStorage[k] !== 'string') {
            return `localStorage.${k} 必须是字符串`
        }
    }
    if (!isPlainObject(state.persons) || !Array.isArray(state.persons.allPersonList) || !Array.isArray(state.persons.alreadyPersonList)) {
        return 'persons 格式错误'
    }
    if (state.media !== undefined && !isPlainObject(state.media)) {
        return 'media 格式错误'
    }
    return null
}

function parsePrizeStore(state) {
    const raw = state?.localStorage?.prizeConfig
    if (!raw) {
        return null
    }
    try {
        const obj = JSON.parse(raw)
        return obj.prizeConfig || obj
    }
    catch {
        return null
    }
}

function stripPrizeStatic(p) {
    const c = JSON.parse(JSON.stringify(p || {}))
    delete c.isUsedCount
    delete c.isUsed
    if (c.separateCount && Array.isArray(c.separateCount.countList)) {
        c.separateCount = {
            ...c.separateCount,
            countList: c.separateCount.countList.map((item) => {
                const { isUsedCount, ...rest } = item || {}
                return rest
            }),
        }
    }
    return c
}

/** 没有后台令牌时，只允许“抽奖结果向前推进”，杜绝回退/改配置 */
function checkDrawOnlyAdvance(prevState, nextState) {
    const pPrev = prevState.localStorage || {}
    const pNext = nextState.localStorage || {}
    const allowedKeys = new Set(['prizeConfig', 'lotteryLog', 'lotteryLogTs'])
    for (const k of new Set([...Object.keys(pPrev), ...Object.keys(pNext)])) {
        if (!allowedKeys.has(k) && pPrev[k] !== pNext[k]) {
            return '界面或规则配置发生变化，需要后台登录令牌'
        }
    }
    // 审计日志只能追加
    try {
        const prevLog = pPrev.lotteryLog ? JSON.parse(pPrev.lotteryLog) : []
        const nextLog = pNext.lotteryLog ? JSON.parse(pNext.lotteryLog) : []
        if (!Array.isArray(nextLog) || nextLog.length < prevLog.length) {
            return '审计日志不能减少'
        }
        for (let i = 0; i < prevLog.length; i++) {
            if (JSON.stringify(prevLog[i]) !== JSON.stringify(nextLog[i])) {
                return '审计日志被篡改'
            }
        }
    }
    catch {
        return '审计日志格式错误'
    }
    if (JSON.stringify(prevState.media || {}) !== JSON.stringify(nextState.media || {})) {
        return '图片/音频资源发生变化，需要后台登录令牌'
    }
    // ---- 人员中奖名额校验：记录只允许追加，作废只允许把 false 改成 true，且不可撤销 ---
    const newlyVoidedByPrize = new Map()
    const addNewlyVoided = (prizeId) => {
        const key = String(prizeId ?? '')
        newlyVoidedByPrize.set(key, (newlyVoidedByPrize.get(key) || 0) + 1)
    }
    const voidedCountOf = (prizeId) => newlyVoidedByPrize.get(String(prizeId ?? '')) || 0
    const prevAll = prevState.persons.allPersonList || []
    const nextAll = nextState.persons.allPersonList || []
    const nextMap = new Map(nextAll.map(p => [String(p.id), p]))
    for (const p of prevAll) {
        const n = nextMap.get(String(p.id))
        if (!n) {
            return `人员「${p.name}」不能删除`
        }
        const prevIds = (p.prizeId || []).map(String)
        const nextIds = (n.prizeId || []).map(String)
        const prevNames = Array.isArray(p.prizeName) ? p.prizeName : []
        const nextNames = Array.isArray(n.prizeName) ? n.prizeName : []
        const prevTimes = Array.isArray(p.prizeTime) ? p.prizeTime : []
        const nextTimes = Array.isArray(n.prizeTime) ? n.prizeTime : []
        const prevVoid = Array.isArray(p.prizeVoid) ? p.prizeVoid : []
        const nextVoid = Array.isArray(n.prizeVoid) ? n.prizeVoid : []
        if (nextIds.length < prevIds.length) {
            return `人员「${p.name}」中奖记录不能删除`
        }
        for (let i = 0; i < prevIds.length; i++) {
            if (nextIds[i] !== prevIds[i]) {
                return `人员「${p.name}」中奖记录被修改`
            }
            if (String(prevNames[i] ?? '') !== String(nextNames[i] ?? '') || String(prevTimes[i] ?? '') !== String(nextTimes[i] ?? '')) {
                return `人员「${p.name}」中奖记录被篡改`
            }
            const wasVoid = prevVoid[i] === true
            const nowVoid = nextVoid[i] === true
            if (wasVoid && !nowVoid) {
                return `人员「${p.name}」的作废标记不能被撤销`
            }
            if (!wasVoid && nowVoid) {
                addNewlyVoided(prevIds[i])
            }
        }
        const hasActive = nextIds.some((_, i) => nextVoid[i] !== true)
        if (!!n.isWin !== hasActive) {
            return `人员「${p.name}」中奖状态与有效名额不一致`
        }
    }
    // 已中奖明细记录保留（含作废名额），只允许追加名额或写入作废标记
    const prevAlready = prevState.persons.alreadyPersonList || []
    const nextAlready = nextState.persons.alreadyPersonList || []
    const nextAlreadyMap = new Map(nextAlready.map(p => [String(p.id), p]))
    for (const a of prevAlready) {
        const b = nextAlreadyMap.get(String(a.id))
        if (!b) {
            return '中奖记录被删除或篡改'
        }
        const aIds = (a.prizeId || []).map(String)
        const bIds = (b.prizeId || []).map(String)
        if (bIds.length < aIds.length || aIds.some((id, i) => bIds[i] !== id)) {
            return '中奖记录被删除或篡改'
        }
        const aNames = Array.isArray(a.prizeName) ? a.prizeName : []
        const bNames = Array.isArray(b.prizeName) ? b.prizeName : []
        const aTimes = Array.isArray(a.prizeTime) ? a.prizeTime : []
        const bTimes = Array.isArray(b.prizeTime) ? b.prizeTime : []
        const aVoid = Array.isArray(a.prizeVoid) ? a.prizeVoid : []
        const bVoid = Array.isArray(b.prizeVoid) ? b.prizeVoid : []
        for (let i = 0; i < aIds.length; i++) {
            if (String(aNames[i] ?? '') !== String(bNames[i] ?? '') || String(aTimes[i] ?? '') !== String(bTimes[i] ?? '')) {
                return '中奖记录被篡改'
            }
            if (aVoid[i] === true && bVoid[i] !== true) {
                return '中奖作废标记不能被撤销'
            }
        }
    }

    const pcPrev = parsePrizeStore(prevState)
    const pcNext = parsePrizeStore(nextState)
    if (!pcPrev || !pcNext) {
        return '奖项配置缺失'
    }
    const listPrev = pcPrev.prizeList || []
    const listNext = pcNext.prizeList || []
    if (listPrev.length !== listNext.length) {
        return '奖项数量不能变化'
    }
    for (const p of listPrev) {
        const n = listNext.find(x => String(x.id) === String(p.id))
        if (!n) {
            return `奖项「${p.name}」缺失`
        }
        const voided = voidedCountOf(p.id)
        const prevUsed = Number(p.isUsedCount) || 0
        const nextUsed = Number(n.isUsedCount) || 0
        const totalCount = Number(n.count) || 0
        if (nextUsed < prevUsed - voided) {
            return `奖项「${p.name}」已抽人数回退超过作废名额`
        }
        if (nextUsed > totalCount) {
            return `奖项「${p.name}」超过设定名额`
        }
        if (p.isUsed && !n.isUsed && !(voided > 0 && nextUsed < totalCount)) {
            return `奖项「${p.name}」完成状态不能回退`
        }
        const cPrev = p.separateCount?.countList || []
        const cNext = n.separateCount?.countList || []
        if (cPrev.length !== cNext.length) {
            return `奖项「${p.name}」轮次被修改`
        }
        let roundDecrease = 0
        for (let i = 0; i < cPrev.length; i++) {
            const prevRound = Number(cPrev[i].isUsedCount) || 0
            const used = Number(cNext[i].isUsedCount) || 0
            if (used < prevRound) {
                roundDecrease += prevRound - used
            }
            if (used > (Number(cNext[i].count) || 0)) {
                return `奖项「${p.name}」轮次进度异常`
            }
        }
        if (roundDecrease > voided) {
            return `奖项「${p.name}」轮次进度回退超过作废名额`
        }
        if (JSON.stringify(stripPrizeStatic(p)) !== JSON.stringify(stripPrizeStatic(n))) {
            return `奖项「${p.name}」配置被修改`
        }
    }
    const tempPrev = pcPrev.temporaryPrize || {}
    const tempNext = pcNext.temporaryPrize || {}
    const tempVoided = voidedCountOf('')
    const prevTempUsed = Number(tempPrev.isUsedCount) || 0
    const nextTempUsed = Number(tempNext.isUsedCount) || 0
    const tempCount = Number(tempNext.count) || 0
    if (nextTempUsed < prevTempUsed - tempVoided) {
        return '临时奖项进度回退超过作废名额'
    }
    if (nextTempUsed > tempCount) {
        return '临时奖项超过设定名额'
    }
    if (tempPrev.isUsed && !tempNext.isUsed && !(tempVoided > 0 && nextTempUsed < tempCount)) {
        return '临时奖项完成状态不能回退'
    }
    return null
}

// ---------------------------------------------------------------- 奖品领取（已领取的名额不能作废）

/** 从快照中收集所有中奖名额的领取状态：recordId -> { claimed, claimTime, claimPhoto } */
function claimMapFromState(state) {
    const map = new Map()
    const lists = [state?.persons?.allPersonList, state?.persons?.alreadyPersonList]
    for (const list of lists) {
        for (const person of list || []) {
            const ids = Array.isArray(person?.prizeId) ? person.prizeId : []
            if (!ids.length) {
                continue
            }
            const meta = ensurePersonSlotMetaServer(person)
            meta.recordIds.forEach((recordId, i) => {
                const key = String(recordId)
                const cur = {
                    claimed: meta.claimeds[i] === true,
                    claimTime: meta.claimTimes[i] || '',
                    claimPhoto: meta.claimPhotos[i] || '',
                }
                const prev = map.get(key)
                if (!prev || (!prev.claimed && cur.claimed)) {
                    map.set(key, cur)
                }
            })
        }
    }
    return map
}

/**
 * 领取状态以服务端为准：PUT 状态快照前，把服务端已记录的领取状态合并进客户端提交的快照。
 * 这样即使其他页面（抽奖页、配置页）持着领取前的旧快照保存，也不会把已领取记录冲掉。
 */
function applyServerClaimsToIncomingState(prevState, incomingState) {
    if (!prevState || !incomingState?.persons) {
        return
    }
    const claims = claimMapFromState(prevState)
    if (claims.size === 0) {
        return
    }
    for (const listName of ['allPersonList', 'alreadyPersonList']) {
        for (const person of incomingState.persons?.[listName] || []) {
            const ids = Array.isArray(person?.prizeId) ? person.prizeId : []
            if (!ids.length) {
                continue
            }
            const meta = ensurePersonSlotMetaServer(person)
            meta.recordIds.forEach((recordId, i) => {
                const c = claims.get(String(recordId))
                if (!c) {
                    return
                }
                meta.claimeds[i] = c.claimed === true
                meta.claimTimes[i] = c.claimed ? (c.claimTime || '') : ''
                meta.claimPhotos[i] = c.claimed ? (c.claimPhoto || '') : ''
            })
        }
    }
}

/** 校验领取状态不被篡改：已领取的名额不能作废、不能撤销领取或修改领奖记录；领取只能走 /api/claim */
function checkClaimInvariants(prevState, nextState) {
    const prevClaims = claimMapFromState(prevState)
    for (const listName of ['allPersonList', 'alreadyPersonList']) {
        for (const person of nextState?.persons?.[listName] || []) {
            const ids = Array.isArray(person?.prizeId) ? person.prizeId : []
            if (!ids.length) {
                continue
            }
            const meta = ensurePersonSlotMetaServer(person)
            for (let i = 0; i < meta.recordIds.length; i++) {
                const prev = prevClaims.get(String(meta.recordIds[i]))
                const claimed = meta.claimeds[i] === true
                const claimTime = meta.claimTimes[i] || ''
                const claimPhoto = meta.claimPhotos[i] || ''
                if (prev && prev.claimed) {
                    if (meta.voids[i] === true) {
                        return `人员「${person.name || ''}」已领取奖品，不能作废`
                    }
                    if (!claimed) {
                        return `人员「${person.name || ''}」已领取奖品的状态不能撤销`
                    }
                    if (claimTime !== prev.claimTime || claimPhoto !== prev.claimPhoto) {
                        return `人员「${person.name || ''}」的领奖记录不能篡改`
                    }
                }
                else if (claimed) {
                    return '领奖状态只能通过奖品领取接口变更'
                }
            }
        }
    }
    return null
}

function writeAuditEntry(entry) {
    try {
        const d = new Date()
        const file = path.join(LOG_DIR, `audit-${d.getFullYear()}-${pad(d.getMonth() + 1)}.jsonl`)
        appendLog(file, JSON.stringify({ savedAt: nowIso(), ...entry }))
    }
    catch {}
}

/** 汇总当前有效中奖名额（含已领取），按奖项配置顺序排序，供手机领奖页与后台使用 */
function collectClaimItems(state) {
    const items = []
    const orderMap = new Map()
    const pc = parsePrizeStore(state)
    ;(pc?.prizeList || []).forEach((p, i) => orderMap.set(String(p.id), i))
    if (pc?.temporaryPrize?.isShow) {
        orderMap.set(String(pc.temporaryPrize.id ?? ''), orderMap.size)
    }
    const allPeople = state?.persons?.allPersonList || []
    for (const person of allPeople) {
        const ids = Array.isArray(person?.prizeId) ? person.prizeId : []
        if (!ids.length) {
            continue
        }
        const meta = ensurePersonSlotMetaServer(person)
        meta.ids.forEach((prizeId, i) => {
            if (meta.voids[i] === true) {
                return
            }
            const order = orderMap.has(prizeId) ? orderMap.get(prizeId) : 9999
            items.push({
                recordId: meta.recordIds[i],
                personId: person.id,
                uid: person.uid || '',
                name: person.name || '',
                zone: person.zone || '',
                department: person.department || '',
                identity: person.identity || '',
                prizeId,
                prizeName: meta.names[i] || '',
                roundIndex: meta.rounds[i],
                prizeTime: meta.times[i] || '',
                refillOf: meta.refillOfs[i] || '',
                claimed: meta.claimeds[i] === true,
                claimTime: meta.claimTimes[i] || '',
                claimPhoto: meta.claimPhotos[i] || '',
                _order: order,
                _round: meta.rounds[i],
                _sn: i,
            })
        })
    }
    items.sort((a, b) => {
        if (a._order !== b._order) {
            return a._order - b._order
        }
        if (a._round !== b._round) {
            return a._round - b._round
        }
        const ta = a.prizeTime || ''
        const tb = b.prizeTime || ''
        if (ta !== tb) {
            return ta < tb ? -1 : 1
        }
        return a._sn - b._sn
    })
    return items.map(({ _order, _round, _sn, ...rest }) => rest)
}

/** 把上传的领取照片（dataURL/base64）保存到 data/claim-photos，返回访问地址 */
function saveClaimPhoto(dataUrl, recordId) {
    if (!dataUrl) {
        return { ok: true, url: '' }
    }
    const raw = String(dataUrl)
    let mime = 'image/jpeg'
    let b64 = raw
    const m = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,(.+)$/i.exec(raw)
    if (m) {
        mime = m[1].toLowerCase()
        b64 = m[2]
    }
    const extMap = {
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif',
        'image/heic': 'heic',
        'image/heif': 'heif',
    }
    const ext = extMap[mime]
    if (!ext) {
        return { ok: false, status: 400, error: '领取照片仅支持 jpg、png、webp 图片' }
    }
    let buf = null
    try {
        buf = Buffer.from(b64, 'base64')
    }
    catch {
        buf = null
    }
    if (!buf || !buf.length) {
        return { ok: false, status: 400, error: '领取照片内容为空' }
    }
    if (buf.length > MAX_CLAIM_PHOTO_SIZE) {
        return { ok: false, status: 413, error: '领取照片不能超过10MB' }
    }
    try {
        ensureDirSync(CLAIM_PHOTO_DIR)
        const safeId = String(recordId).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80)
        const fileName = `claim-${safeId}-${Date.now()}.${ext}`
        fs.writeFileSync(path.join(CLAIM_PHOTO_DIR, fileName), buf)
        return { ok: true, url: `/api/claim/photo/${fileName}` }
    }
    catch (e) {
        return { ok: false, status: 500, error: `保存领取照片失败：${e.message}` }
    }
}

/** 查找指定中奖名额在 allPersonList / alreadyPersonList 中的所有命中位置，并给出不可领取原因 */
function findClaimTargets(state, recordId) {
    const rid = String(recordId || '')
    const hits = []
    let reason = ''
    if (!rid) {
        return { hits, reason: '缺少中奖名额标识' }
    }
    for (const listName of ['allPersonList', 'alreadyPersonList']) {
        for (const person of state?.persons?.[listName] || []) {
            const ids = Array.isArray(person?.prizeId) ? person.prizeId : []
            if (!ids.length) {
                continue
            }
            const meta = ensurePersonSlotMetaServer(person)
            const idx = meta.recordIds.findIndex(id => String(id) === rid)
            if (idx < 0) {
                continue
            }
            if (meta.voids[idx] === true) {
                reason = reason || '该名额已作废，不能领取奖品'
                continue
            }
            if (meta.claimeds[idx] === true) {
                reason = reason || '该奖品已领取，不能重复领取'
                continue
            }
            hits.push({ person, meta, idx, listName })
        }
    }
    return { hits, reason }
}

/** 在快照中把指定中奖名额标记为已领取（同步 allPersonList 与 alreadyPersonList 两份数据） */
function applyClaimToState(state, recordId, claimPhotoUrl) {
    const rid = String(recordId || '')
    const { hits, reason } = findClaimTargets(state, rid)
    if (reason) {
        return { ok: false, status: 409, error: reason }
    }
    if (hits.length === 0) {
        return { ok: false, status: 404, error: '未找到对应的中奖名额' }
    }
    const claimTime = dayjsLikeNow()
    let item = null
    for (const hit of hits) {
        const { person, meta, idx } = hit
        meta.claimeds[idx] = true
        meta.claimTimes[idx] = claimTime
        meta.claimPhotos[idx] = claimPhotoUrl || ''
        person.prizeClaimed = meta.claimeds
        person.prizeClaimTime = meta.claimTimes
        person.prizeClaimPhoto = meta.claimPhotos
        if (!item) {
            item = {
                recordId: rid,
                personId: person.id,
                uid: person.uid || '',
                name: person.name || '',
                prizeId: meta.ids[idx],
                prizeName: meta.names[idx] || '',
                roundIndex: meta.rounds[idx],
                prizeTime: meta.times[idx] || '',
                claimed: true,
                claimTime,
                claimPhoto: claimPhotoUrl || '',
            }
        }
    }
    return { ok: true, status: 200, item, claimTime }
}

function dayjsLikeNow() {
    const d = new Date()
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

function securityLog(event, detail) {
    const d = new Date()
    const file = path.join(LOG_DIR, `security-${d.getFullYear()}-${pad(d.getMonth() + 1)}.jsonl`)
    appendLog(file, JSON.stringify({ time: nowIso(), event, ...detail }))
}

function recordAuditDiff(prevState, nextState) {
    try {
        const prevLog = prevState?.localStorage?.lotteryLog ? JSON.parse(prevState.localStorage.lotteryLog) : []
        const nextLog = nextState?.localStorage?.lotteryLog ? JSON.parse(nextState.localStorage.lotteryLog) : []
        if (Array.isArray(nextLog) && nextLog.length > (Array.isArray(prevLog) ? prevLog.length : 0)) {
            const d = new Date()
            const file = path.join(LOG_DIR, `audit-${d.getFullYear()}-${pad(d.getMonth() + 1)}.jsonl`)
            const added = nextLog.slice(Array.isArray(prevLog) ? prevLog.length : 0)
            for (const item of added) {
                appendLog(file, JSON.stringify({ savedAt: nowIso(), ...item }))
            }
        }
    }
    catch {}
}

function writeBackup(record) {
    const file = path.join(BACKUP_DIR, `state-${stamp()}-r${record.revision}.json`)
    try {
        atomicWriteSync(file, JSON.stringify(record))
        pruneBackups()
    }
    catch (e) {
        console.warn('[backup] 写入失败', e)
    }
}
function pruneBackups() {
    try {
        const files = fs.readdirSync(BACKUP_DIR).filter(f => /^state-.*\.json$/.test(f)).sort()
        while (files.length > MAX_BACKUPS) {
            const f = files.shift()
            try {
                fs.unlinkSync(path.join(BACKUP_DIR, f))
            }
            catch {}
        }
    }
    catch {}
}

function persistState(state, clientId, opts = {}) {
    const prev = cachedState
    // keepRevision：仅领取状态变化时沿用当前版本号，避免正在抽奖/编辑的页面因版本冲突被打断；
    // 这些页面下次保存时服务端会自动合并领取状态（见 applyServerClaimsToIncomingState）。
    const revision = opts.keepRevision ? (prev?.revision || 1) : ((prev?.revision || 0) + 1)
    const updatedAt = nowIso()
    const record = {
        schema: 1,
        revision,
        updatedAt,
        clientId: clientId || '',
        state,
    }
    atomicWriteSync(STATE_FILE, JSON.stringify(record))
    cachedState = record
    recordAuditDiff(prev?.state, state)
    const now = Date.now()
    if (opts.forceBackup || now - lastBackupAt > 60000 || !prev) {
        lastBackupAt = now
        writeBackup(record)
    }
    broadcast(opts.event || 'state', { revision, updatedAt, clientId: clientId || '', ...(opts.extra || {}) })
    return record
}

// ---------------------------------------------------------------- SSE

const sseClients = new Set()
function broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
    for (const res of sseClients) {
        try {
            res.write(payload)
        }
        catch {}
    }
}
setInterval(() => {
    for (const res of sseClients) {
        try {
            res.write(': ping\n\n')
        }
        catch {}
    }
}, 15000).unref()

// ---------------------------------------------------------------- 手机遥控

const MOBILE_ACTIONS = new Set(['start', 'draw', 'continue'])
const MOBILE_STATUS_VALUES = new Set(['init', 'ready', 'running', 'end'])
const MOBILE_CLIENT_TIMEOUT = 20000
const mobileState = {
    online: false,
    controllerId: '',
    status: 'init',
    prizeName: '',
    usedCount: 0,
    count: 0,
    canOperate: true,
    ready: false,
    allDone: false,
    notice: '',
    updatedAt: 0,
}

function isHomeClientFresh(res) {
    return !!res && !res.writableEnded && res._role === 'home' && !!res._clientId
        && (Date.now() - Number(res._lastSeen || 0) < MOBILE_CLIENT_TIMEOUT)
}

function pickMobileController(preferredId = '') {
    const homes = [...sseClients].filter(isHomeClientFresh)
    if (homes.length === 0) {
        mobileState.online = false
        mobileState.controllerId = ''
        return null
    }
    let controller = homes.find(res => res._clientId === mobileState.controllerId)
    if (!controller && preferredId) {
        controller = homes.find(res => res._clientId === preferredId)
    }
    if (!controller) {
        controller = homes[0]
    }
    mobileState.online = true
    mobileState.controllerId = controller._clientId
    return controller
}

function getMobileSnapshot() {
    pickMobileController()
    return {
        online: mobileState.online,
        controllerId: mobileState.controllerId,
        status: mobileState.status,
        prizeName: mobileState.prizeName,
        usedCount: mobileState.usedCount,
        count: mobileState.count,
        canOperate: mobileState.canOperate,
        ready: mobileState.ready,
        allDone: mobileState.allDone,
        notice: mobileState.notice,
        updatedAt: mobileState.updatedAt,
        serverTime: Date.now(),
    }
}

function broadcastMobileStatus() {
    broadcast('mobile-status', getMobileSnapshot())
}

/** 获取当前默认路由对应的局域网IPv4地址（用于生成手机扫码地址） */
function getPrimaryLanIp() {
    const fallbackIp = () => {
        const candidates = []
        try {
            for (const list of Object.values(os.networkInterfaces())) {
                for (const net of list || []) {
                    if (net && net.family === 'IPv4' && !net.internal) {
                        candidates.push(net.address)
                    }
                }
            }
        }
        catch {}
        const preferred = candidates.find(ip => ip.startsWith('192.168.') || ip.startsWith('10.'))
            || candidates.find(ip => /^172\.(1[6-9]|2\d|3[01])\./.test(ip))
            || candidates[0]
        return preferred || '127.0.0.1'
    }
    return new Promise((resolve) => {
        let done = false
        const finish = (ip) => {
            if (done) {
                return
            }
            done = true
            resolve(ip && ip !== '0.0.0.0' ? ip : fallbackIp())
        }
        try {
            const socket = dgram.createSocket('udp4')
            const timer = setTimeout(() => {
                try {
                    socket.close()
                }
                catch {}
                finish('')
            }, 800)
            socket.on('error', () => {
                clearTimeout(timer)
                try {
                    socket.close()
                }
                catch {}
                finish('')
            })
            socket.connect(53, '8.8.8.8', () => {
                clearTimeout(timer)
                let address = ''
                try {
                    address = socket.address().address
                    socket.close()
                }
                catch {}
                finish(address)
            })
        }
        catch {
            finish('')
        }
    })
}

// ---------------------------------------------------------------- HTTP 辅助

function sendJson(res, status, obj) {
    const body = JSON.stringify(obj)
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    })
    res.end(body)
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = []
        let size = 0
        req.on('data', (chunk) => {
            size += chunk.length
            if (size > MAX_BODY) {
                reject(Object.assign(new Error('请求体过大'), { status: 413 }))
                req.destroy()
                return
            }
            chunks.push(chunk)
        })
        req.on('end', () => {
            if (chunks.length === 0) {
                resolve({})
                return
            }
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
            }
            catch {
                reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }))
            }
        })
        req.on('error', reject)
    })
}

function clientIp(req) {
    return req.socket.remoteAddress || 'unknown'
}

// ---------------------------------------------------------------- API 路由

async function handleApi(req, res, url) {
    const pathname = url.pathname
    const method = req.method || 'GET'

    // ---- 奖品领取：手机领奖页 / 后台中奖名单读取有效中奖名额列表（需领奖授权或后台管理员登录）
    if (pathname === '/api/claim/list' && method === 'GET') {
        if (!getClaimAccess(req, url)) {
            return sendJson(res, 401, { error: 'claim_auth_required', message: '请输入领奖授权密码' })
        }
        const state = cachedState?.state || null
        return sendJson(res, 200, {
            ok: true,
            revision: cachedState?.revision || 0,
            updatedAt: cachedState?.updatedAt || '',
            items: state ? collectClaimItems(state) : [],
        })
    }

    // ---- 奖品领取：标记指定中奖名额为已领取（可带一张领取照片 dataURL，非必须）
    if (pathname === '/api/claim' && method === 'POST') {
        if (!getClaimAccess(req, url)) {
            return sendJson(res, 401, { error: 'claim_auth_required', message: '请输入领奖授权密码' })
        }
        const body = await readBody(req)
        const recordId = String(body?.recordId || '')
        const state = cachedState?.state || null
        if (!state) {
            return sendJson(res, 404, { error: 'empty', message: '服务端还没有抽奖数据，请先在电脑上打开抽奖页' })
        }
        const pre = findClaimTargets(state, recordId)
        if (pre.reason) {
            return sendJson(res, 409, { error: 'conflict', message: pre.reason })
        }
        if (pre.hits.length === 0) {
            return sendJson(res, 404, { error: 'not_found', message: '未找到对应的中奖名额，可能已被重启或被作废' })
        }
        let photoUrl = ''
        if (body?.photo) {
            const saved = saveClaimPhoto(body.photo, recordId)
            if (!saved.ok) {
                return sendJson(res, saved.status || 400, { error: 'bad_request', message: saved.error })
            }
            photoUrl = saved.url || ''
        }
        const claimResult = applyClaimToState(state, recordId, photoUrl)
        if (!claimResult.ok) {
            if (photoUrl) {
                try {
                    fs.rmSync(path.join(CLAIM_PHOTO_DIR, path.basename(photoUrl)), { force: true })
                }
                catch {}
            }
            return sendJson(res, claimResult.status || 400, { error: 'bad_request', message: claimResult.error })
        }
        const record = persistState(state, 'claim', { keepRevision: true, event: 'claim-updated' })
        const item = claimResult.item || {}
        writeAuditEntry({
            action: 'claim',
            prize: item.prizeName || '',
            uid: item.uid || '',
            name: item.name || '',
            recordId,
            hasPhoto: !!photoUrl,
            source: String(body?.source || '奖品领取'),
            detail: `领取奖品：${item.uid || ''}${item.name || ''} 领取「${item.prizeName || ''}」${photoUrl ? '（已上传领取照片）' : ''}`,
        })
        securityLog('claim', { recordId, prize: item.prizeName || '', hasPhoto: !!photoUrl, ip: clientIp(req) })
        return sendJson(res, 200, { ok: true, revision: record.revision, updatedAt: record.updatedAt, item })
    }

    // ---- 奖品领取照片访问（data/claim-photos，需领奖授权或后台管理员登录）
    if (pathname.startsWith('/api/claim/photo/') && method === 'GET') {
        if (!getClaimAccess(req, url)) {
            return sendJson(res, 401, { error: 'claim_auth_required', message: '请输入领奖授权密码' })
        }
        const fileName = decodeURIComponent(pathname.slice('/api/claim/photo/'.length))
        if (!/^[A-Za-z0-9_.-]+$/.test(fileName) || fileName.includes('..')) {
            return sendJson(res, 400, { error: 'bad_request', message: '非法文件名' })
        }
        const filePath = path.resolve(CLAIM_PHOTO_DIR, fileName)
        if (path.dirname(filePath) !== path.resolve(CLAIM_PHOTO_DIR) || !fs.existsSync(filePath)) {
            return sendJson(res, 404, { error: 'not_found', message: '领取照片不存在' })
        }
        sendLocalFile(req, res, filePath)
        return
    }

    // ---- 奖品领取：手机领奖页访问地址（用于后台生成二维码，需管理员登录）
    if (pathname === '/api/claim/info' && method === 'GET') {
        const info = getTokenInfo(req)
        if (info?.role !== 'admin') {
            return sendJson(res, 401, { error: 'unauthorized', message: '需要后台管理登录' })
        }
        const hostName = String(req.headers.host || '').split(':')[0]
        let ip = ''
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostName) && hostName !== '127.0.0.1') {
            ip = hostName
        }
        if (!ip) {
            ip = await getPrimaryLanIp()
        }
        const lanEnabled = HOST === '0.0.0.0' || HOST === '::' || HOST === ip
        return sendJson(res, 200, {
            ok: true,
            ip,
            port: PORT,
            lanEnabled,
            hasClaimPassword: hasPassword('claim'),
            url: `http://${ip}:${PORT}/lottery/claim`,
        })
    }

    // ---- 上传音乐到 static/Music（需后台管理员登录）
    if (pathname === '/api/music/upload' && method === 'POST') {
        return await handleMusicUpload(req, res, url)
    }

    // ---- 强制刷新展示页（后台保存按钮调用）
    if (pathname === '/api/refresh' && method === 'POST') {
        const info = getTokenInfo(req)
        if (info?.role !== 'admin') {
            return sendJson(res, 401, { error: 'unauthorized', message: '需要后台管理登录' })
        }
        broadcast('refresh', { at: Date.now(), by: 'admin' })
        return sendJson(res, 200, { ok: true, clients: sseClients.size })
    }

    // ---- 手机遥控：获取手机端访问地址与二维码所需信息（需后台管理员登录）
    if (pathname === '/api/mobile/info' && method === 'GET') {
        const info = getTokenInfo(req)
        if (info?.role !== 'admin') {
            return sendJson(res, 401, { error: 'unauthorized', message: '需要后台管理登录' })
        }
        const hostName = String(req.headers.host || '').split(':')[0]
        let ip = ''
        if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostName) && hostName !== '127.0.0.1') {
            ip = hostName
        }
        if (!ip) {
            ip = await getPrimaryLanIp()
        }
        const lanEnabled = HOST === '0.0.0.0' || HOST === '::' || HOST === ip
        const candidates = []
        try {
            for (const list of Object.values(os.networkInterfaces())) {
                for (const net of list || []) {
                    if (net && net.family === 'IPv4' && !net.internal) {
                        candidates.push(net.address)
                    }
                }
            }
        }
        catch {}
        const url = `http://${ip}:${PORT}/lottery/mobile`
        return sendJson(res, 200, {
            ok: true,
            ip,
            port: PORT,
            url,
            lanEnabled,
            candidates: Array.from(new Set(candidates)),
        })
    }

    // ---- 手机遥控：读取当前抽奖页状态
    if (pathname === '/api/mobile/status' && method === 'GET') {
        return sendJson(res, 200, { ok: true, ...getMobileSnapshot() })
    }

    // ---- 手机遥控：抽奖页上报状态（连接初始化 / 状态变化 / 心跳）
    if (pathname === '/api/mobile/status' && method === 'POST') {
        const body = await readBody(req)
        const clientId = String(body?.clientId || '')
        const homeRes = [...sseClients].find(r => r._role === 'home' && r._clientId === clientId)
        if (!homeRes) {
            return sendJson(res, 404, { error: 'not_registered', message: '抽奖页尚未注册到服务端' })
        }
        homeRes._lastSeen = Date.now()
        const controller = pickMobileController(clientId)
        if (controller && controller._clientId === clientId) {
            let nextStatus = body?.status
            if (typeof nextStatus === 'number') {
                nextStatus = ['init', 'ready', 'running', 'end'][nextStatus] || 'init'
            }
            nextStatus = String(nextStatus || 'init')
            mobileState.status = MOBILE_STATUS_VALUES.has(nextStatus) ? nextStatus : 'init'
            mobileState.prizeName = String(body?.prizeName || '')
            mobileState.usedCount = Number(body?.usedCount) || 0
            mobileState.count = Number(body?.count) || 0
            mobileState.canOperate = body?.canOperate !== false
            mobileState.ready = body?.ready === true
            mobileState.allDone = body?.allDone === true
            mobileState.notice = String(body?.notice || '')
            mobileState.online = true
            mobileState.updatedAt = Date.now()
            broadcastMobileStatus()
        }
        return sendJson(res, 200, { ok: true, online: mobileState.online, controllerId: mobileState.controllerId })
    }

    // ---- 手机遥控：发送开始/抽取幸运儿/继续指令
    if (pathname === '/api/mobile/command' && method === 'POST') {
        const body = await readBody(req)
        const action = String(body?.action || '')
        if (!MOBILE_ACTIONS.has(action)) {
            return sendJson(res, 400, { error: 'bad_action', message: '无效的操作指令' })
        }
        const controller = pickMobileController()
        if (!controller) {
            return sendJson(res, 409, { error: 'offline', message: '抽奖大屏未连接，请先在电脑上打开抽奖页' })
        }
        const snap = getMobileSnapshot()
        if (!snap.ready) {
            return sendJson(res, 409, { error: 'not_ready', message: '抽奖页正在加载，请稍候再试' })
        }
        if (!snap.canOperate) {
            return sendJson(res, 409, { error: 'busy', message: '抽奖页正在处理上一步，请稍候' })
        }
        if (action === 'start') {
            if (snap.allDone) {
                return sendJson(res, 409, { error: 'all_done', message: '当前奖项已抽完，请在后台切换到其他奖项' })
            }
            if (snap.status !== 'init' && snap.status !== 'ready') {
                return sendJson(res, 409, { error: 'invalid_state', message: '当前状态不能点击开始' })
            }
        }
        else if (action === 'draw') {
            if (snap.status !== 'running') {
                return sendJson(res, 409, { error: 'invalid_state', message: '当前还没有开始抽取，请先点击开始' })
            }
        }
        else if (action === 'continue') {
            if (snap.status !== 'end') {
                return sendJson(res, 409, { error: 'invalid_state', message: '当前还没有抽出幸运儿' })
            }
        }
        const command = {
            id: String(body?.id || crypto.randomUUID()),
            action,
            targetClientId: controller._clientId,
            at: Date.now(),
        }
        broadcast('mobile-command', command)
        return sendJson(res, 202, { ok: true, commandId: command.id, targetClientId: command.targetClientId, serverTime: Date.now() })
    }

    // ---- 目录音乐列表（静态音乐目录 static/Music）
    if (pathname === '/api/music/list' && method === 'GET') {
        return sendJson(res, 200, {
            ok: true,
            start: listMusicFiles(path.join(MUSIC_DIR, 'Start'), 'Start'),
            end: listMusicFiles(path.join(MUSIC_DIR, 'end'), 'end'),
            bg: listMusicFiles(MUSIC_DIR, ''),
        })
    }

    // ---- 健康检查
    if (pathname === '/api/health' && method === 'GET') {
        return sendJson(res, 200, {
            ok: true,
            name: 'lucky-lottery-server',
            serverTime: nowIso(),
            dataDir: DATA_DIR,
            hasAdminPassword: hasPassword('admin'),
            hasClaimPassword: hasPassword('claim'),
            stateRevision: cachedState?.revision || 0,
            stateUpdatedAt: cachedState?.updatedAt || '',
            clients: sseClients.size,
            pid: process.pid,
        })
    }

    // ---- SSE
    if (pathname === '/api/events' && method === 'GET') {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no',
        })
        res.write('retry: 3000\n\n')
        res.write(`event: hello\ndata: ${JSON.stringify({ revision: cachedState?.revision || 0 })}\n\n`)
        res._clientId = String(url.searchParams.get('clientId') || '')
        res._role = String(url.searchParams.get('role') || 'display')
        res._lastSeen = Date.now()
        sseClients.add(res)
        if (res._role === 'home' && res._clientId) {
            pickMobileController(res._clientId)
            broadcastMobileStatus()
        }
        req.on('close', () => {
            sseClients.delete(res)
            if (res._role === 'home') {
                const wasController = res._clientId && res._clientId === mobileState.controllerId
                const next = pickMobileController()
                if (!next) {
                    mobileState.online = false
                    mobileState.controllerId = ''
                    broadcastMobileStatus()
                }
                else if (wasController) {
                    broadcastMobileStatus()
                }
            }
        })
        return
    }

    // ---- 密码状态
    if (pathname === '/api/auth/status' && method === 'GET') {
        const role = normalizeAuthRole(url.searchParams.get('role'))
        return sendJson(res, 200, { role, hasPassword: hasPassword(role) })
    }

    // ---- 首次设置密码
    if (pathname === '/api/auth/setup' && method === 'POST') {
        const body = await readBody(req)
        const role = normalizeAuthRole(body.role)
        const password = String(body.password || '')
        if (password.length < 4) {
            return sendJson(res, 400, { error: 'bad_request', message: '密码长度至少4位' })
        }
        if (password.length > 128) {
            return sendJson(res, 400, { error: 'bad_request', message: '密码长度不能超过128位' })
        }
        if (hasPassword(role)) {
            return sendJson(res, 409, { error: 'exists', message: '密码已设置，请直接登录' })
        }
        for (const other of AUTH_ROLES) {
            if (other !== role && hasPassword(other) && verifyPasswordHash(other, password)) {
                return sendJson(res, 400, { error: 'same_password', message: `${ROLE_LABELS[role]}不能与${ROLE_LABELS[other]}相同` })
            }
        }
        // 领奖授权密码只能由后台管理员登录后设置，避免未登录者抢先设定
        if (role === 'claim') {
            return sendJson(res, 403, { error: 'forbidden', message: '领奖授权密码需由管理员在后台「密码与安全」中设置' })
        }
        authData[role] = createPasswordRecord(password)
        saveAuthData()
        const { token, expiresAt } = issueToken(role)
        securityLog('password-setup', { role, ip: clientIp(req) })
        return sendJson(res, 201, { ok: true, role, token, expiresAt })
    }

    // ---- 登录
    if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readBody(req)
        const role = normalizeAuthRole(body.role)
        const password = String(body.password || '')
        const lockKey = `${role}|${clientIp(req)}`
        const locked = lockSeconds(lockKey)
        if (locked > 0) {
            return sendJson(res, 429, { error: 'locked', message: `密码错误次数过多，请${locked}秒后再试` })
        }
        if (!hasPassword(role)) {
            return sendJson(res, 404, { error: 'no_password', message: '尚未设置密码' })
        }
        if (!verifyPasswordHash(role, password)) {
            recordLoginFail(lockKey)
            securityLog('login-failed', { role, ip: clientIp(req) })
            return sendJson(res, 401, { error: 'bad_password', message: '密码错误' })
        }
        clearLoginFail(lockKey)
        const { token, expiresAt } = issueToken(role)
        securityLog('login-ok', { role, ip: clientIp(req) })
        return sendJson(res, 200, { ok: true, role, token, expiresAt })
    }

    // ---- 会话校验
    if (pathname === '/api/auth/session' && method === 'GET') {
        const info = getTokenInfo(req)
        if (!info) {
            return sendJson(res, 401, { authenticated: false })
        }
        return sendJson(res, 200, { authenticated: true, role: info.role, expiresAt: info.expiresAt })
    }

    // ---- 退出
    if (pathname === '/api/auth/logout' && method === 'POST') {
        const info = getTokenInfo(req)
        if (info) {
            sessions.delete(info.key)
            saveSessionsSoon()
        }
        return sendJson(res, 200, { ok: true })
    }

    // ---- 修改密码
    if (pathname === '/api/auth/change' && method === 'POST') {
        const caller = getTokenInfo(req)
        if (!caller) {
            return sendJson(res, 401, { error: 'unauthorized', message: '登录已过期，请重新登录' })
        }
        const body = await readBody(req)
        const targetRole = normalizeAuthRole(body.role)
        if (caller.role !== 'admin' && caller.role !== targetRole) {
            return sendJson(res, 403, { error: 'forbidden', message: '无权修改该密码' })
        }
        const oldPassword = String(body.oldPassword || '')
        const newPassword = String(body.newPassword || '')
        if (newPassword.length < 4) {
            return sendJson(res, 400, { error: 'bad_request', message: '新密码长度至少4位' })
        }
        if (newPassword.length > 128) {
            return sendJson(res, 400, { error: 'bad_request', message: '密码长度不能超过128位' })
        }
        if (hasPassword(targetRole) && !verifyPasswordHash(targetRole, oldPassword)) {
            return sendJson(res, 400, { error: 'bad_old_password', message: '原密码错误' })
        }
        for (const other of AUTH_ROLES) {
            if (other !== targetRole && hasPassword(other) && verifyPasswordHash(other, newPassword)) {
                return sendJson(res, 400, { error: 'same_password', message: `${ROLE_LABELS[targetRole]}不能与${ROLE_LABELS[other]}相同` })
            }
        }
        authData[targetRole] = createPasswordRecord(newPassword)
        saveAuthData()
        revokeRoleSessions(targetRole)
        securityLog('password-changed', { targetRole, by: caller.role, ip: clientIp(req) })
        return sendJson(res, 200, { ok: true, reloginRequired: targetRole === caller.role })
    }

    // ---- 读取快照（展示屏启动时也能读取，无需登录）
    if (pathname === '/api/state' && method === 'GET') {
        return sendJson(res, 200, {
            exists: !!cachedState,
            revision: cachedState?.revision || 0,
            updatedAt: cachedState?.updatedAt || '',
            state: cachedState?.state || null,
        })
    }

    // ---- 保存快照
    if (pathname === '/api/state' && method === 'PUT') {
        const body = await readBody(req)
        const state = body.state
        const err = validateSnapshot(state)
        if (err) {
            return sendJson(res, 400, { error: 'bad_request', message: err })
        }
        const prev = cachedState
        // 领取状态以服务端为准：先合并服务端已记录的领取状态，避免旧快照覆盖领奖结果
        if (prev) {
            applyServerClaimsToIncomingState(prev.state, state)
        }
        normalizeRoundState(state)
        const tokenInfo = getTokenInfo(req)
        const clientId = String(body.clientId || '')
        const baseRevision = body.baseRevision
        if (prev) {
            // 所有角色都必须遵守：已领取的名额不能作废，领取状态只能通过 /api/claim 变更
            const claimErr = checkClaimInvariants(prev.state, state)
            if (claimErr) {
                securityLog('reject-claim-put', { ip: clientIp(req), reason: claimErr })
                return sendJson(res, 403, { error: 'forbidden', message: `${claimErr}（请刷新页面后重试）` })
            }
            if (tokenInfo?.role === 'admin') {
                // 管理令牌允许任意修改（含重置、导入）
            }
            else {
                const msg = checkDrawOnlyAdvance(prev.state, state)
                if (msg) {
                    securityLog('reject-draw-put', { ip: clientIp(req), reason: msg })
                    return sendJson(res, 403, { error: 'forbidden', message: `${msg}（请先登录后台管理）` })
                }
            }
            if (baseRevision !== undefined && baseRevision !== null && Number(baseRevision) !== prev.revision) {
                return sendJson(res, 409, { error: 'conflict', revision: prev.revision, updatedAt: prev.updatedAt })
            }
        }
        const record = persistState(state, clientId)
        return sendJson(res, 200, { ok: true, revision: record.revision, updatedAt: record.updatedAt })
    }

    // ---- 直接导入快照（管理员）
    if (pathname === '/api/state/import' && method === 'POST') {
        if (getTokenInfo(req)?.role !== 'admin') {
            return sendJson(res, 401, { error: 'unauthorized', message: '需要后台管理登录' })
        }
        const body = await readBody(req)
        const state = body.state?.state || body.state
        const err = validateSnapshot(state)
        if (err) {
            return sendJson(res, 400, { error: 'bad_request', message: err })
        }
        normalizeRoundState(state)
        const record = persistState(state, 'import', { forceBackup: true })
        securityLog('state-imported', { ip: clientIp(req), revision: record.revision })
        return sendJson(res, 200, { ok: true, revision: record.revision, updatedAt: record.updatedAt })
    }

    // ---- 备份列表
    if (pathname === '/api/backups' && method === 'GET') {
        if (getTokenInfo(req)?.role !== 'admin') {
            return sendJson(res, 401, { error: 'unauthorized', message: '需要后台管理登录' })
        }
        let list = []
        try {
            list = fs.readdirSync(BACKUP_DIR)
                .filter(f => /^state-.*\.json$/.test(f))
                .map((f) => {
                    const st = fs.statSync(path.join(BACKUP_DIR, f))
                    return { name: f, size: st.size, mtime: st.mtime.toISOString() }
                })
                .sort((a, b) => b.name.localeCompare(a.name))
        }
        catch {}
        return sendJson(res, 200, { backups: list, dataDir: DATA_DIR, currentRevision: cachedState?.revision || 0, currentUpdatedAt: cachedState?.updatedAt || '' })
    }

    // ---- 从备份恢复
    if (pathname === '/api/state/restore' && method === 'POST') {
        if (getTokenInfo(req)?.role !== 'admin') {
            return sendJson(res, 401, { error: 'unauthorized', message: '需要后台管理登录' })
        }
        const body = await readBody(req)
        const name = String(body.name || '')
        if (!/^state-[A-Za-z0-9._-]+\.json$/.test(name)) {
            return sendJson(res, 400, { error: 'bad_request', message: '备份文件名不合法' })
        }
        const file = path.join(BACKUP_DIR, name)
        if (!fs.existsSync(file)) {
            return sendJson(res, 404, { error: 'not_found', message: '备份不存在' })
        }
        try {
            const obj = JSON.parse(fs.readFileSync(file, 'utf8'))
            const state = obj.state || obj
            const err = validateSnapshot(state)
            if (err) {
                return sendJson(res, 400, { error: 'bad_request', message: `备份内容损坏：${err}` })
            }
            // 恢复前先备份当前状态
            if (cachedState) {
                writeBackup(cachedState)
            }
            const record = persistState(state, 'restore', { forceBackup: true })
            securityLog('state-restored', { ip: clientIp(req), from: name, revision: record.revision })
            return sendJson(res, 200, { ok: true, revision: record.revision, updatedAt: record.updatedAt })
        }
        catch (e) {
            return sendJson(res, 500, { error: 'internal', message: `读取备份失败：${e.message}` })
        }
    }

    // ---- 导出完整快照
    if (pathname === '/api/state/export' && method === 'GET') {
        if (getTokenInfo(req)?.role !== 'admin') {
            return sendJson(res, 401, { error: 'unauthorized', message: '需要后台管理登录' })
        }
        if (!cachedState) {
            return sendJson(res, 404, { error: 'empty', message: '服务器还没有保存过数据' })
        }
        const body = JSON.stringify({ exportedAt: nowIso(), revision: cachedState.revision, updatedAt: cachedState.updatedAt, state: cachedState.state })
        res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="lottery-backup-${stamp()}.json"`,
            'Cache-Control': 'no-store',
        })
        return res.end(body)
    }

    // ---- 审计日志
    if (pathname === '/api/audit' && method === 'GET') {
        const info = getTokenInfo(req)
        if (!info) {
            return sendJson(res, 401, { error: 'unauthorized', message: '需要登录' })
        }
        const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit')) || 200))
        const lines = []
        try {
            const files = fs.readdirSync(LOG_DIR).filter(f => /^audit-.*\.jsonl$/.test(f)).sort()
            for (const f of files) {
                const content = fs.readFileSync(path.join(LOG_DIR, f), 'utf8')
                for (const line of content.split('\n')) {
                    if (line.trim()) {
                        lines.push(line)
                    }
                }
            }
        }
        catch {}
        const out = lines.slice(-limit).map((l) => {
            try {
                return JSON.parse(l)
            }
            catch {
                return { raw: l }
            }
        })
        return sendJson(res, 200, { logs: out, total: lines.length })
    }

    return sendJson(res, 404, { error: 'not_found', message: '接口不存在' })
}

// ---------------------------------------------------------------- 静态资源

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.heic': 'image/heic',
    '.heif': 'image/heif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.mp4': 'video/mp4',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.wasm': 'application/wasm',
}

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac'])

async function handleMusicUpload(req, res, url) {
    const info = getTokenInfo(req)
    if (info?.role !== 'admin') {
        return sendJson(res, 401, { error: 'unauthorized', message: '需要后台管理登录后才能上传音乐' })
    }
    const category = String(url.searchParams.get('category') || '')
    const dirMap = {
        start: path.join(MUSIC_DIR, 'Start'),
        end: path.join(MUSIC_DIR, 'end'),
        bg: MUSIC_DIR,
    }
    const targetDir = dirMap[category]
    if (!targetDir) {
        return sendJson(res, 400, { error: 'bad_request', message: '上传目录无效，只能是 start / end / bg' })
    }
    let rawName = ''
    try {
        rawName = decodeURIComponent(String(req.headers['x-file-name'] || ''))
    }
    catch {
        rawName = String(req.headers['x-file-name'] || '')
    }
    let fileName = path.basename(rawName).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim()
    if (!fileName) {
        return sendJson(res, 400, { error: 'bad_request', message: '缺少文件名' })
    }
    const ext = path.extname(fileName).toLowerCase()
    if (!AUDIO_EXTENSIONS.has(ext)) {
        return sendJson(res, 400, { error: 'bad_request', message: '仅支持 mp3、wav、ogg、m4a、flac、aac 音频文件' })
    }
    ensureDirSync(targetDir)
    const finalPath = path.resolve(targetDir, fileName)
    if (path.dirname(finalPath) !== path.resolve(targetDir)) {
        return sendJson(res, 403, { error: 'forbidden', message: '非法文件名' })
    }
    if (fs.existsSync(finalPath)) {
        return sendJson(res, 409, { error: 'exists', message: `文件“${fileName}”已存在，请重命名后再上传` })
    }
    const tmpPath = `${finalPath}.uploading-${Date.now()}`
    const out = fs.createWriteStream(tmpPath)
    let size = 0
    try {
        for await (const chunk of req) {
            size += chunk.length
            if (size > MAX_MUSIC_UPLOAD) {
                throw Object.assign(new Error('音乐文件不能超过100MB'), { status: 413 })
            }
            if (!out.write(chunk)) {
                await new Promise(resolve => out.once('drain', resolve))
            }
        }
        if (size === 0) {
            throw Object.assign(new Error('上传的音乐文件为空'), { status: 400 })
        }
        await new Promise((resolve, reject) => {
            out.on('error', reject)
            out.end(resolve)
        })
        fs.renameSync(tmpPath, finalPath)
        const rel = category === 'bg' ? fileName : `${category === 'start' ? 'Start' : 'end'}/${fileName}`
        const encodedRel = rel.split('/').map(encodeURIComponent).join('/')
        securityLog('music-uploaded', { category, fileName, size, ip: clientIp(req) })
        return sendJson(res, 200, {
            ok: true,
            category,
            item: {
                id: rel,
                name: fileName,
                url: `/lottery/static/Music/${encodedRel}`,
            },
        })
    }
    catch (e) {
        try {
            out.destroy()
        }
        catch {}
        try {
            fs.rmSync(tmpPath, { force: true })
        }
        catch {}
        if (e.status) {
            return sendJson(res, e.status, { error: 'bad_request', message: e.message })
        }
        throw e
    }
}

function listMusicFiles(dir, relativePrefix) {
    try {
        if (!fs.existsSync(dir))
            return []
        return fs.readdirSync(dir, { withFileTypes: true })
            .filter(entry => entry.isFile() && AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
            .map((entry) => {
                const rel = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name
                const encodedRel = rel.split('/').map(encodeURIComponent).join('/')
                return {
                    id: rel,
                    name: entry.name,
                    url: `/lottery/static/Music/${encodedRel}`,
                }
            })
            .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
    }
    catch {
        return []
    }
}

function sendLocalFile(req, res, filePath) {
    const ext = path.extname(filePath).toLowerCase()
    const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600',
    }
    let stat = null
    try {
        stat = fs.statSync(filePath)
    }
    catch {}
    if (!stat || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not Found')
        return
    }
    const range = req.headers.range
    if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(range))
        if (m) {
            const start = m[1] ? Number(m[1]) : 0
            const end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1
            if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < stat.size) {
                headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`
                headers['Content-Length'] = end - start + 1
                res.writeHead(206, headers)
                fs.createReadStream(filePath, { start, end }).pipe(res)
                return
            }
        }
    }
    headers['Content-Length'] = stat.size
    res.writeHead(200, headers)
    fs.createReadStream(filePath).pipe(res)
}

function serveStatic(req, res, url) {
    const pathname = decodeURIComponent(url.pathname)
    if (pathname.startsWith('/lottery/static/')) {
        const rel = pathname.slice('/lottery/static/'.length)
        const filePath = path.resolve(STATIC_DIR, rel)
        const staticRoot = path.resolve(STATIC_DIR)
        if (filePath !== staticRoot && !filePath.startsWith(staticRoot + path.sep)) {
            res.writeHead(403)
            res.end('Forbidden')
            return
        }
        sendLocalFile(req, res, filePath)
        return
    }
    if (pathname === '/' || pathname === '/lottery' || pathname === '/lottery/') {
        res.writeHead(302, { Location: '/lottery/home' })
        res.end()
        return
    }
    const prefix = '/lottery/'
    if (!pathname.startsWith(prefix)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not Found')
        return
    }
    let rel = pathname.slice(prefix.length)
    if (!rel) {
        rel = 'index.html'
    }
    // 防目录穿越
    const filePath = path.resolve(DIST_DIR, rel)
    if (!filePath.startsWith(path.resolve(DIST_DIR))) {
        res.writeHead(403)
        res.end('Forbidden')
        return
    }
    let stat = null
    try {
        stat = fs.statSync(filePath)
    }
    catch {}
    let target = null
    if (stat && stat.isFile()) {
        target = filePath
    }
    else if (!path.extname(rel)) {
        // SPA 路由回退
        target = path.join(DIST_DIR, 'index.html')
    }
    if (!target || !fs.existsSync(target)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not Found')
        return
    }
    const ext = path.extname(target).toLowerCase()
    const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': target.endsWith('index.html') ? 'no-cache' : (target.includes(`${path.sep}assets${path.sep}`) || target.includes(`${path.sep}js${path.sep}`) || target.includes(`${path.sep}css${path.sep}`) || target.includes(`${path.sep}img${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'),
    }
    const acceptGzip = String(req.headers['accept-encoding'] || '').includes('gzip')
    let sendFile = target
    if (acceptGzip && fs.existsSync(`${target}.gz`)) {
        sendFile = `${target}.gz`
        headers['Content-Encoding'] = 'gzip'
        headers['Vary'] = 'Accept-Encoding'
    }
    try {
        const buf = fs.readFileSync(sendFile)
        headers['Content-Length'] = buf.length
        res.writeHead(200, headers)
        res.end(buf)
    }
    catch {
        res.writeHead(500)
        res.end('Internal Server Error')
    }
}

// ---------------------------------------------------------------- 服务启动

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
        if (url.pathname.startsWith('/api/')) {
            await handleApi(req, res, url)
            return
        }
        serveStatic(req, res, url)
    }
    catch (e) {
        if (!res.headersSent) {
            sendJson(res, e.status || 500, { error: 'internal', message: e.message || '服务器内部错误' })
        }
        else {
            try {
                res.end()
            }
            catch {}
        }
        if (!e.status) {
            console.error('[server] 请求异常', e)
        }
    }
})

// ---------------------------------------------------------------- 命令行参数：重置密码

if (args.reset) {
    const target = String(args.reset)
    const roles = target === 'all' ? ['admin', 'claim'] : (target === 'admin' || target === 'claim' ? [target] : [])
    if (roles.length === 0) {
        console.error('用法：node server/server.mjs --reset=admin|claim|all')
        process.exit(1)
    }
    for (const r of roles) {
        delete authData[r]
    }
    saveAuthData()
    for (const [k, v] of sessions.entries()) {
        if (roles.includes(v.role)) {
            sessions.delete(k)
        }
    }
    saveSessionsSoon()
    console.log(`已重置密码：${roles.join('、')}。下次访问对应登录页会重新要求设置密码。`)
    process.exit(0)
}

if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.error(`[server] 未找到 ${path.join(DIST_DIR, 'index.html')}，请先执行 npm run build`)
    process.exit(1)
}

// 启动时若修复了历史轮次/名额数据，立即落盘并更新版本
if (cachedState && stateWasNormalizedOnLoad) {
    try {
        persistState(cachedState.state, 'normalize-round')
        stateWasNormalizedOnLoad = false
    }
    catch (e) {
        console.warn('[state] 保存轮次修复数据失败', e)
    }
}

server.listen(PORT, HOST, () => {
    console.log('==============================================')
    console.log('  本地抽奖服务已启动')
    console.log(`  抽奖页：   http://127.0.0.1:${PORT}/lottery/home`)
    console.log(`  中奖名单： http://127.0.0.1:${PORT}/lottery/winners`)
    console.log(`  后台管理： http://127.0.0.1:${PORT}/lottery/login`)
    if (HOST === '0.0.0.0' || HOST === '::') {
        try {
            for (const list of Object.values(os.networkInterfaces())) {
                for (const net of list || []) {
                    if (net && net.family === 'IPv4' && !net.internal) {
                        console.log(`  手机遥控： http://${net.address}:${PORT}/lottery/mobile`)
                    }
                }
            }
        }
        catch {}
    }
    else if (HOST !== '127.0.0.1' && HOST !== 'localhost') {
        console.log(`  手机遥控： http://${HOST}:${PORT}/lottery/mobile`)
    }
    console.log(`  数据目录： ${DATA_DIR}`)
    console.log(`  后台密码： ${hasPassword('admin') ? '已设置（服务端校验）' : '未设置（首次登录时设置）'}`)
    console.log('  关闭本窗口即停止服务，数据已自动保存到 data 目录')
    console.log('==============================================')
})

server.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
        console.error(`[server] 端口 ${PORT} 已被占用，可能已经启动过一个抽奖服务。请关闭旧窗口后重试。`)
    }
    else {
        console.error('[server] 启动失败', e)
    }
    process.exit(1)
})

process.on('SIGINT', () => {
    console.log('\n正在停止服务...')
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 800)
})
process.on('SIGTERM', () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 800)
})