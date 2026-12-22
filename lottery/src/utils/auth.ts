import FingerprintJS from '@fingerprintjs/fingerprintjs'
import { getBackendMode } from '@/utils/backendMode'

export function getToken() {
    return window.localStorage.getItem('userToken')
}

/**
 * 获取用户浏览器唯一标识
 * @returns {Promise<string>} 唯一标识符
 */
export async function getUniqueSignature() {
    const fp = await FingerprintJS.load()
    const result = await fp.get()
    return result.visitorId
}

// 获取origin url
export function getOriginUrl() {
    return window.location.origin
}

/* ---------------- 密码与登录态 ---------------- */

export type AuthRole = 'admin' | 'claim'

const PWD_KEY_PREFIX = 'auth.'
const SESSION_PREFIX = 'auth_session.'
const TOKEN_KEY_PREFIX = 'auth_token.'
const ITERATIONS = 100000

export class AuthError extends Error {
    code: string
    constructor(message: string, code = 'auth_error') {
        super(message)
        this.name = 'AuthError'
        this.code = code
    }
}

function bufToHex(buf: ArrayBuffer) {
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

function hexToBytes(hex: string) {
    const arr = new Uint8Array(hex.length / 2)
    for (let i = 0; i < arr.length; i++) {
        arr[i] = Number.parseInt(hex.substr(i * 2, 2), 16)
    }
    return arr
}

async function derive(plain: string, saltHex: string) {
    const enc = new TextEncoder()
    const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(plain), 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: ITERATIONS, hash: 'SHA-256' },
        keyMaterial,
        256,
    )
    return bufToHex(bits)
}

function randomSalt() {
    const buf = new Uint8Array(16)
    crypto.getRandomValues(buf)
    return Array.from(buf).map(b => b.toString(16).padStart(2, '0')).join('')
}

/* ---------- 本地（纯浏览器）模式 ---------- */

function hasPasswordLocal(role: AuthRole) {
    return !!window.localStorage.getItem(PWD_KEY_PREFIX + role)
}

async function setPasswordLocal(role: AuthRole, plain: string) {
    const salt = randomSalt()
    const hash = await derive(plain, salt)
    window.localStorage.setItem(PWD_KEY_PREFIX + role, JSON.stringify({ salt, hash }))
}

async function verifyPasswordLocal(role: AuthRole, plain: string) {
    const raw = window.localStorage.getItem(PWD_KEY_PREFIX + role)
    if (!raw) {
        return false
    }
    try {
        const { salt, hash } = JSON.parse(raw)
        const input = await derive(plain, salt)
        return input === hash
    }
    catch {
        return false
    }
}

/* ---------- 服务端模式 ---------- */

interface StoredToken {
    token: string
    expiresAt: number
}

function saveServerToken(role: AuthRole, token: string, expiresAt: number) {
    const data: StoredToken = { token, expiresAt }
    window.localStorage.setItem(TOKEN_KEY_PREFIX + role, JSON.stringify(data))
}

function getServerToken(role: AuthRole): string | null {
    try {
        const raw = window.localStorage.getItem(TOKEN_KEY_PREFIX + role)
        if (!raw) {
            return null
        }
        const data = JSON.parse(raw) as StoredToken
        if (!data?.token) {
            return null
        }
        if (data.expiresAt && data.expiresAt <= Date.now()) {
            window.localStorage.removeItem(TOKEN_KEY_PREFIX + role)
            return null
        }
        return data.token
    }
    catch {
        return null
    }
}

function clearServerToken(role: AuthRole) {
    window.localStorage.removeItem(TOKEN_KEY_PREFIX + role)
}

async function serverAuthRequest<T = any>(url: string, options: RequestInit = {}): Promise<T> {
    let res: Response
    try {
        res = await fetch(url, {
            ...options,
            headers: {
                'Content-Type': 'application/json',
                ...(options.headers || {}),
            },
            cache: 'no-store',
        })
    }
    catch {
        throw new AuthError('无法连接本地服务，请确认抽奖服务窗口仍在运行', 'network')
    }
    let data: any = null
    try {
        data = await res.json()
    }
    catch {}
    if (!res.ok) {
        throw new AuthError(data?.message || `请求失败（${res.status}）`, data?.error || 'server_error')
    }
    return data as T
}

function isServer(): boolean {
    return getBackendMode() === 'server'
}

/** 是否已经设置过密码（异步：服务端模式需询问服务） */
export async function getHasPassword(role: AuthRole): Promise<boolean> {
    if (!isServer()) {
        return hasPasswordLocal(role)
    }
    try {
        const data = await serverAuthRequest<{ hasPassword: boolean }>(`/api/auth/status?role=${role}`)
        return !!data.hasPassword
    }
    catch {
        // 服务异常时退回本地判断，避免登录页卡死
        return hasPasswordLocal(role)
    }
}

/** 首次设置密码并自动登录 */
export async function setupPassword(role: AuthRole, plain: string): Promise<void> {
    if (!isServer()) {
        await setPasswordLocal(role, plain)
        markAuthenticated(role)
        return
    }
    const data = await serverAuthRequest<{ token: string, expiresAt: number }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ role, password: plain }),
    })
    saveServerToken(role, data.token, data.expiresAt)
    markAuthenticated(role)
}

/** 输入密码登录 */
export async function loginPassword(role: AuthRole, plain: string): Promise<void> {
    if (!isServer()) {
        const ok = await verifyPasswordLocal(role, plain)
        if (!ok) {
            throw new AuthError('密码错误', 'bad_password')
        }
        markAuthenticated(role)
        return
    }
    const data = await serverAuthRequest<{ token: string, expiresAt: number }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ role, password: plain }),
    })
    saveServerToken(role, data.token, data.expiresAt)
    markAuthenticated(role)
}

/** 修改密码（需要已登录） */
export async function changePassword(role: AuthRole, oldPlain: string, newPlain: string): Promise<{ reloginRequired: boolean }> {
    if (!isServer()) {
        if (hasPasswordLocal(role)) {
            const ok = await verifyPasswordLocal(role, oldPlain)
            if (!ok) {
                throw new AuthError('原密码错误', 'bad_old_password')
            }
        }
        await setPasswordLocal(role, newPlain)
        return { reloginRequired: false }
    }
    const auth = getAuthHeader()
    if (!auth) {
        throw new AuthError('登录已过期，请重新登录', 'unauthorized')
    }
    const data = await serverAuthRequest<{ reloginRequired: boolean }>('/api/auth/change', {
        method: 'POST',
        headers: { Authorization: auth },
        body: JSON.stringify({ role, oldPassword: oldPlain, newPassword: newPlain }),
    })
    if (data.reloginRequired) {
        logout(role)
    }
    return { reloginRequired: !!data.reloginRequired }
}

/** 兼容旧调用：直接基于原密码校验（本地/服务端通用） */
export async function verifyPassword(role: AuthRole, plain: string) {
    if (!isServer()) {
        return verifyPasswordLocal(role, plain)
    }
    try {
        await serverAuthRequest('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ role, password: plain }),
        })
        return true
    }
    catch {
        return false
    }
}

/** 抽奖页敏感操作前校验管理员密码；服务端模式返回临时 Authorization，仅用于本次保存，结束后立即注销 */
export async function verifyAdminPasswordForAction(plain: string): Promise<{ ok: boolean, authHeader?: string, message?: string }> {
    if (!plain) {
        return { ok: false, message: '请输入管理员密码' }
    }
    if (!isServer()) {
        const ok = await verifyPasswordLocal('admin', plain)
        return ok ? { ok: true } : { ok: false, message: '管理员密码错误' }
    }
    try {
        const data = await serverAuthRequest<{ token: string }>('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ role: 'admin', password: plain }),
        })
        return { ok: true, authHeader: `Bearer ${data.token}` }
    }
    catch (e: any) {
        return { ok: false, message: e?.message || '管理员密码错误' }
    }
}

/** 注销敏感操作用过的临时管理员令牌 */
export async function revokeActionAuthHeader(authHeader?: string) {
    if (!authHeader) {
        return
    }
    try {
        await fetch('/api/auth/logout', {
            method: 'POST',
            headers: { Authorization: authHeader },
        })
    }
    catch {}
}

/** 兼容旧调用：设置新密码（服务端会走修改接口） */
export async function setPassword(role: AuthRole, plain: string) {
    if (!isServer()) {
        await setPasswordLocal(role, plain)
        return
    }
    await changePassword(role, '', plain)
}

export function isAuthenticated(role: AuthRole) {
    const marked = window.sessionStorage.getItem(SESSION_PREFIX + role) === '1'
    if (!marked) {
        return false
    }
    if (isServer()) {
        return !!getServerToken(role)
    }
    return true
}

export function markAuthenticated(role: AuthRole) {
    window.sessionStorage.setItem(SESSION_PREFIX + role, '1')
}

export function logout(role: AuthRole) {
    window.sessionStorage.removeItem(SESSION_PREFIX + role)
    if (isServer()) {
        const token = getServerToken(role)
        if (token) {
            fetch('/api/auth/logout', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
            }).catch(() => {})
        }
        clearServerToken(role)
    }
}

export function clearPassword(role: AuthRole) {
    window.localStorage.removeItem(PWD_KEY_PREFIX + role)
    clearServerToken(role)
}

/** 取当前可用的登录令牌（后台管理），用于保存数据时的服务端校验 */
export function getAuthHeader(): string | null {
    if (isServer()) {
        const token = getServerToken('admin')
        if (token) {
            return `Bearer ${token}`
        }
        return null
    }
    return null
}

export function getAuthRole(): AuthRole | null {
    if (!isServer()) {
        return null
    }
    if (getServerToken('admin')) {
        return 'admin'
    }
    return null
}

/** 向服务端确认会话是否仍然有效（服务重启/改密后旧令牌会失效） */
export async function validateServerSession(role: AuthRole): Promise<boolean> {
    if (!isServer()) {
        return true
    }
    const token = getServerToken(role)
    if (!token) {
        return false
    }
    try {
        const res = await fetch('/api/auth/session', {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
        })
        if (!res.ok) {
            return false
        }
        const data = await res.json()
        return !!data.authenticated && data.role === role
    }
    catch {
        // 服务暂时不可达时不强制踢出，由数据页提示连接异常
        return true
    }
}