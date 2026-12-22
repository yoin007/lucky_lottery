import { getAuthHeader } from '@/utils/auth'

/* ---------------- 领奖授权（手机领奖页专用密码） ---------------- */

const CLAIM_AUTH_KEY = 'lottery_claim_auth'

interface ClaimAuthRecord {
    token: string
    expiresAt: number
}

export function getClaimAuth(): ClaimAuthRecord | null {
    try {
        const raw = window.localStorage.getItem(CLAIM_AUTH_KEY)
        if (!raw) {
            return null
        }
        const data = JSON.parse(raw) as ClaimAuthRecord
        if (!data?.token) {
            return null
        }
        if (data.expiresAt && data.expiresAt <= Date.now()) {
            window.localStorage.removeItem(CLAIM_AUTH_KEY)
            return null
        }
        return data
    }
    catch {
        return null
    }
}

export function clearClaimAuth() {
    window.localStorage.removeItem(CLAIM_AUTH_KEY)
}

/** 领奖接口可用的令牌：优先领奖授权令牌，后台页面则使用后台管理员令牌 */
function getClaimRequestToken(): string {
    const claimAuth = getClaimAuth()
    if (claimAuth?.token) {
        return claimAuth.token
    }
    const adminHeader = getAuthHeader()
    const m = /^Bearer\s+(.+)$/i.exec(adminHeader || '')
    return m ? m[1].trim() : ''
}

/** 给领取照片地址附加令牌，供 <img src> / <a href> 直接访问 */
export function claimPhotoUrl(url: string): string {
    if (!url) {
        return ''
    }
    const token = getClaimRequestToken()
    if (!token) {
        return url
    }
    return `${url}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
}

/** 查询是否已设置领奖授权密码 */
export async function fetchClaimPasswordStatus(): Promise<{ ok: boolean, hasPassword: boolean, message?: string }> {
    try {
        const res = await fetch('/api/auth/status?role=claim', { cache: 'no-store' })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
            return { ok: false, hasPassword: false, message: data?.message || '读取授权状态失败' }
        }
        return { ok: true, hasPassword: !!data?.hasPassword }
    }
    catch {
        return { ok: false, hasPassword: false, message: '无法连接本地抽奖服务，请确认服务已启动' }
    }
}

/** 校验当前保存的领奖授权令牌是否仍然有效 */
export async function validateClaimAuth(): Promise<boolean> {
    const auth = getClaimAuth()
    if (!auth?.token) {
        return false
    }
    try {
        const res = await fetch('/api/auth/session', {
            headers: { Authorization: `Bearer ${auth.token}` },
            cache: 'no-store',
        })
        if (!res.ok) {
            clearClaimAuth()
            return false
        }
        const data = await res.json().catch(() => ({}))
        if (data?.authenticated && data?.role === 'claim') {
            return true
        }
        clearClaimAuth()
        return false
    }
    catch {
        // 服务暂时不可达时保留令牌，由列表请求给出网络错误提示
        return true
    }
}

/** 输入领奖授权密码换取领奖令牌 */
export async function claimLogin(password: string): Promise<{ ok: boolean, message?: string }> {
    if (!password) {
        return { ok: false, message: '请输入领奖授权密码' }
    }
    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: 'claim', password }),
            cache: 'no-store',
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data?.token) {
            return { ok: false, message: data?.message || `验证失败（${res.status}）` }
        }
        const record: ClaimAuthRecord = {
            token: String(data.token),
            expiresAt: Number(data.expiresAt) || 0,
        }
        window.localStorage.setItem(CLAIM_AUTH_KEY, JSON.stringify(record))
        return { ok: true }
    }
    catch {
        return { ok: false, message: '无法连接本地抽奖服务，请检查网络后重试' }
    }
}

/** 退出领奖授权（仅注销本机保存的令牌） */
export async function claimLogout() {
    const auth = getClaimAuth()
    clearClaimAuth()
    if (!auth?.token) {
        return
    }
    try {
        await fetch('/api/auth/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${auth.token}` },
        })
    }
    catch {}
}

export interface ClaimItem {
    recordId: string
    personId: string | number
    uid: string
    name: string
    zone?: string
    department?: string
    identity?: string
    prizeId: string
    prizeName: string
    roundIndex: number
    prizeTime: string
    refillOf?: string
    claimed: boolean
    claimTime: string
    claimPhoto: string
}

export interface ClaimListResult {
    ok: boolean
    items: ClaimItem[]
    revision?: number
    updatedAt?: string
    message?: string
    authRequired?: boolean
}

export interface ClaimSubmitResult {
    ok: boolean
    item?: ClaimItem
    message?: string
    authRequired?: boolean
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...(extra || {}) }
    const token = getClaimRequestToken()
    if (token) {
        headers.Authorization = `Bearer ${token}`
    }
    return headers
}

/** 读取当前有效中奖名额（含领取状态），供手机领奖页与后台领奖使用 */
export async function fetchClaimList(): Promise<ClaimListResult> {
    try {
        const res = await fetch('/api/claim/list', { headers: buildAuthHeaders(), cache: 'no-store' })
        const data = await res.json().catch(() => ({}))
        if (res.status === 401) {
            return { ok: false, items: [], message: data?.message || '请输入领奖授权密码', authRequired: true }
        }
        if (!res.ok) {
            return { ok: false, items: [], message: data?.message || `读取中奖名单失败（${res.status}）` }
        }
        return {
            ok: true,
            items: Array.isArray(data?.items) ? data.items : [],
            revision: Number(data?.revision) || 0,
            updatedAt: String(data?.updatedAt || ''),
        }
    }
    catch {
        return { ok: false, items: [], message: '无法连接本地抽奖服务，请确认服务已启动' }
    }
}

/** 提交领取：将指定中奖名额标记为已领取，photo 为可选的领取照片 dataURL */
export async function submitClaim(recordId: string, photo?: string, source = '奖品领取'): Promise<ClaimSubmitResult> {
    if (!recordId) {
        return { ok: false, message: '缺少中奖名额标识' }
    }
    try {
        const payload: Record<string, any> = { recordId, source }
        if (photo) {
            payload.photo = photo
        }
        const res = await fetch('/api/claim', {
            method: 'POST',
            headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(payload),
        })
        const data = await res.json().catch(() => ({}))
        if (res.status === 401) {
            return { ok: false, message: data?.message || '请输入领奖授权密码', authRequired: true }
        }
        if (!res.ok) {
            return { ok: false, message: data?.message || `领取失败（${res.status}）` }
        }
        return { ok: true, item: data?.item }
    }
    catch {
        return { ok: false, message: '无法连接本地抽奖服务，请检查网络后重试' }
    }
}

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const fr = new FileReader()
        fr.onload = () => resolve(String(fr.result || ''))
        fr.onerror = () => reject(new Error('读取图片失败'))
        fr.readAsDataURL(file)
    })
}

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error('图片解析失败'))
        img.src = src
    })
}

/**
 * 将手机拍照或选择的图片压缩成 JPEG dataURL（最长边不超过 maxDim），
 * 既减小上传体积，也把 HEIC 等浏览器可解码的格式统一转成 jpg。
 * 若浏览器无法解码（例如部分安卓浏览器不支持 HEIC），则退回原图 dataURL（限制大小内）。
 */
export async function compressImageFileToDataUrl(file: File, maxDim = 1280, quality = 0.82): Promise<string> {
    if (!file) {
        throw new Error('未选择图片')
    }
    if (file.type && !file.type.startsWith('image/')) {
        throw new Error('请选择图片文件')
    }
    const raw = await readFileAsDataUrl(file)
    if (!raw) {
        throw new Error('读取图片失败')
    }
    try {
        const img = await loadImage(raw)
        const maxSide = Math.max(img.naturalWidth || img.width || 0, img.naturalHeight || img.height || 0)
        if (!maxSide) {
            throw new Error('图片尺寸异常')
        }
        const scale = Math.min(1, maxDim / maxSide)
        const width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale))
        const height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale))
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
            throw new Error('图片压缩失败')
        }
        // 统一铺白底，避免透明 PNG 转 JPEG 后变黑
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(0, 0, width, height)
        ctx.drawImage(img, 0, 0, width, height)
        return canvas.toDataURL('image/jpeg', quality)
    }
    catch (e) {
        // 浏览器无法解码该图片格式：原图不超过 6MB 时直接上传
        if (file.size > 6 * 1024 * 1024) {
            throw new Error('图片格式不受支持且体积过大，请重新拍照或换一张图片')
        }
        return raw
    }
}