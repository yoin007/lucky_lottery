import QRCode from 'qrcode'
import { storeToRefs } from 'pinia'
import { computed, ref } from 'vue'
import { useToast } from 'vue-toast-notification'
import useStore from '@/store'
import { getAuthHeader } from '@/utils/auth'
import { getBackendMode } from '@/utils/backendMode'
import { claimPhotoUrl, compressImageFileToDataUrl, submitClaim } from '@/utils/claim'
import { appendLotteryLog } from '@/utils/lotteryLog'
import { flushSnapshotNow, restoreFromServerAndReload } from '@/utils/persistence'
import { getPendingVoidGaps, getWinnerSlots, summarizeWinnerRecords } from '@/utils/winnerRecords'

export interface WinnerRow {
    key: string
    personId: number | string
    uid: string
    name: string
    avatar?: string
    zone?: string
    department?: string
    identity?: string
    prizeId: string
    prizeName: string
    prizeTime: string
    prizeIndex: number
    recordId: string
    voided: boolean
    voidTime: string
    /** 所属轮次索引（0 开始，-1 表示未分配） */
    roundIndex: number
    /** 补抽来源（指向被填补的原作废名额 recordId），空表示正常抽取 */
    refillOf: string
    /** 来源说明：正常抽取 / 补抽（填补 XXX 的作废名额） */
    sourceText: string
    /** 奖品是否已领取（已领取的名额不能作废） */
    claimed: boolean
    /** 领取时间 */
    claimTime: string
    /** 领取照片地址（可为空） */
    claimPhoto: string
}

export function useViewModel() {
    const store = useStore()
    const personConfigStore = store.personConfig
    // 后台中奖名单需要展示全部记录（含仅剩作废名额的人员），作废记录保留并显示标记
    const { getAlreadyPersonDetail: alreadyPersonList } = storeToRefs(personConfigStore)
    const toast = useToast()
    const keyword = ref('')
    const prizeFilter = ref('')
    const selectedKeys = ref<string[]>([])

    const winnerRows = computed<WinnerRow[]>(() => {
        const rows: WinnerRow[] = []
        // 记录 recordId -> 名额归属，用于展示补抽名额填补的是谁的作废名额
        const slotOwner = new Map<string, { uid: string, name: string, roundIndex: number }>()
        alreadyPersonList.value.forEach((person: any) => {
            getWinnerSlots(person).forEach((slot) => {
                if (!slotOwner.has(slot.recordId)) {
                    slotOwner.set(slot.recordId, {
                        uid: String(person.uid || ''),
                        name: String(person.name || ''),
                        roundIndex: slot.roundIndex,
                    })
                }
            })
        })
        alreadyPersonList.value.forEach((person: any) => {
            getWinnerSlots(person).forEach((slot) => {
                const from = slot.refillOf ? slotOwner.get(slot.refillOf) : undefined
                rows.push({
                    key: slot.recordId || `${person.id}-${slot.prizeId}-${slot.index}`,
                    personId: person.id,
                    uid: person.uid || '',
                    name: person.name || '',
                    avatar: person.avatar || '',
                    zone: person.zone || '',
                    department: person.department || '',
                    identity: person.identity || '',
                    prizeId: String(slot.prizeId),
                    prizeName: slot.prizeName || '',
                    prizeTime: slot.prizeTime || '',
                    prizeIndex: slot.index,
                    recordId: slot.recordId,
                    voided: slot.voided,
                    voidTime: slot.voidTime,
                    roundIndex: slot.roundIndex,
                    refillOf: slot.refillOf || '',
                    sourceText: slot.refillOf
                        ? `补抽（填补${from ? `${from.uid}${from.name}` : '原作废名额'}${from && from.roundIndex >= 0 ? ` 第${from.roundIndex + 1}轮` : ''}）`
                        : '正常抽取',
                    claimed: slot.claimed,
                    claimTime: slot.claimTime,
                    claimPhoto: slot.claimPhoto ? claimPhotoUrl(slot.claimPhoto) : '',
                })
            })
        })
        return rows
    })

    /** 奖项筛选项（按中奖记录里出现的奖项去重） */
    const prizeOptions = computed(() => {
        const map = new Map<string, { id: string, name: string, count: number }>()
        winnerRows.value.forEach((row) => {
            if (!map.has(row.prizeId)) {
                map.set(row.prizeId, { id: row.prizeId, name: row.prizeName || '未知奖项', count: 0 })
            }
            if (!row.voided) {
                map.get(row.prizeId)!.count += 1
            }
        })
        return Array.from(map.values())
    })

    /** 中奖统计统一口径：有效名额和作废名额分开统计，人数只统计有效名额 */
    const summary = computed(() => summarizeWinnerRecords(alreadyPersonList.value))
    /** 待补抽的作废缺口（可到「作废名额补抽」临时奖项中自由补抽） */
    const pendingVoidGaps = computed(() => getPendingVoidGaps(personConfigStore.personConfig.allPersonList || []))
    const activeRows = computed(() => winnerRows.value.filter(row => !row.voided))
    const voidRows = computed(() => winnerRows.value.filter(row => row.voided))
    /** 已领取的有效名额数 */
    const claimedCount = computed(() => activeRows.value.filter(row => row.claimed).length)
    /** 未领取的有效名额数 */
    const unclaimedCount = computed(() => activeRows.value.filter(row => !row.claimed).length)

    const filteredRows = computed(() => {
        let rows = winnerRows.value
        if (prizeFilter.value) {
            rows = rows.filter(row => row.prizeId === prizeFilter.value)
        }
        const kw = keyword.value.trim().toLowerCase()
        if (!kw) {
            return rows
        }
        return rows.filter(row =>
            [
                row.uid,
                row.name,
                row.zone,
                row.department,
                row.identity,
                row.prizeName,
                row.voided ? '已作废' : (row.claimed ? '已领取' : '未领取'),
                row.claimTime,
            ].some(v => String(v || '').toLowerCase().includes(kw)),
        )
    })

    /** 可勾选作废的行：有效且未领取（已领取的不能再作废） */
    const selectableFilteredRows = computed(() => filteredRows.value.filter(row => !row.voided && !row.claimed))
    const allSelected = computed(() => selectableFilteredRows.value.length > 0 && selectableFilteredRows.value.every(row => selectedKeys.value.includes(row.key)))
    const selectedCount = computed(() => selectedKeys.value.filter(key => activeRows.value.some(row => row.key === key && !row.claimed)).length)

    function toggleRow(key: string) {
        const row = winnerRows.value.find(item => item.key === key)
        if (!row || row.voided || row.claimed) {
            return
        }
        if (selectedKeys.value.includes(key)) {
            selectedKeys.value = selectedKeys.value.filter(k => k !== key)
        }
        else {
            selectedKeys.value = [...selectedKeys.value, key]
        }
    }

    function toggleAll() {
        if (allSelected.value) {
            const visibleKeys = new Set(selectableFilteredRows.value.map(r => r.key))
            selectedKeys.value = selectedKeys.value.filter(k => !visibleKeys.has(k))
        }
        else {
            const keys = selectableFilteredRows.value.map(r => r.key)
            selectedKeys.value = Array.from(new Set([...selectedKeys.value, ...keys]))
        }
    }

    function buildSelection(keys: string[]) {
        const keySet = new Set(keys)
        return activeRows.value.filter(row => keySet.has(row.key) && !row.claimed)
    }

    async function invalidate(keys: string[]) {
        const targets = buildSelection(keys)
        if (!targets.length) {
            return 0
        }
        const result = await personConfigStore.invalidateWinnerPrizes(targets.map(row => ({
            personId: row.personId,
            prizeId: row.prizeId,
            prizeIndex: row.prizeIndex,
            recordId: row.recordId,
        })))
        if (result.invalidated.length > 0) {
            const grouped = new Map<string, { prizeName: string, names: string[], count: number }>()
            result.invalidated.forEach((item) => {
                const key = item.prizeId
                if (!grouped.has(key)) {
                    grouped.set(key, { prizeName: item.prizeName, names: [], count: 0 })
                }
                const g = grouped.get(key)!
                g.count += 1
                g.names.push(`${item.person.uid || ''}${item.person.name}`)
            })
            grouped.forEach((g) => {
                appendLotteryLog({
                    action: 'invalidate',
                    prize: g.prizeName,
                    count: g.count,
                    names: g.names,
                    detail: `后台作废${g.count}个中奖名额并写入作废标记（记录保留，不计入中奖人数），对应奖项已开放补抽${g.count}人`,
                    source: '中奖名单管理',
                })
            })
            selectedKeys.value = selectedKeys.value.filter(k => !keys.includes(k))
            flushSnapshotNow()
            toast.open({
                message: `已作废${result.invalidated.length}个中奖名额并保留作废标记，相应奖项下次只补抽${result.invalidated.length}人`,
                type: 'success',
                position: 'top-right',
                duration: 6000,
            })
        }
        if (result.skippedClaimed?.length) {
            toast.open({
                message: `有${result.skippedClaimed.length}个名额已领取奖品，不能作废，已跳过`,
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
        }
        return result.invalidated.length
    }

    async function invalidateSelected() {
        if (!selectedCount.value) {
            return 0
        }
        const count = selectedCount.value
        if (!window.confirm(`确认作废选中的${count}个中奖名额？作废后会保留作废标记且不计入中奖人数，对应奖项下次只补抽${count}人。`)) {
            return 0
        }
        return await invalidate([...selectedKeys.value])
    }

    async function invalidateOne(row: WinnerRow) {
        if (row.voided) {
            return 0
        }
        if (row.claimed) {
            toast.open({
                message: `【${row.name}】的【${row.prizeName}】已领取奖品，不能作废`,
                type: 'warning',
                position: 'top-right',
                duration: 5000,
            })
            return 0
        }
        if (!window.confirm(`确认作废【${row.name}】的【${row.prizeName}】中奖名额？作废后会保留作废标记且不计入中奖人数。`)) {
            return 0
        }
        return await invalidate([row.key])
    }

    // ---------------------------------------------------------------- 奖品领取

    const claimTarget = ref<WinnerRow | null>(null)
    const claimPhotoDataUrl = ref('')
    const claimPhotoName = ref('')
    const claimPhotoLoading = ref(false)
    const claimSubmitting = ref(false)
    const claimError = ref('')

    function openClaim(row: WinnerRow) {
        if (row.voided) {
            return
        }
        if (row.claimed) {
            toast.open({
                message: `【${row.name}】的【${row.prizeName}】已领取，领取时间：${row.claimTime || '-'}`,
                type: 'info',
                position: 'top-right',
                duration: 4000,
            })
            return
        }
        claimError.value = ''
        claimPhotoDataUrl.value = ''
        claimPhotoName.value = ''
        claimTarget.value = row
    }

    function closeClaim() {
        if (claimSubmitting.value) {
            return
        }
        claimTarget.value = null
        claimError.value = ''
    }

    async function onClaimPhotoChange(ev: Event) {
        const input = ev.target as HTMLInputElement
        const file = input.files?.[0]
        input.value = ''
        if (!file) {
            return
        }
        claimPhotoLoading.value = true
        claimError.value = ''
        try {
            claimPhotoDataUrl.value = await compressImageFileToDataUrl(file)
            claimPhotoName.value = file.name || '领取照片'
        }
        catch (e: any) {
            claimError.value = e?.message || '图片处理失败，请重新选择'
        }
        finally {
            claimPhotoLoading.value = false
        }
    }

    function clearClaimPhoto() {
        claimPhotoDataUrl.value = ''
        claimPhotoName.value = ''
    }

    async function confirmClaim() {
        const target = claimTarget.value
        if (!target || claimSubmitting.value) {
            return
        }
        claimSubmitting.value = true
        claimError.value = ''
        try {
            if (getBackendMode() === 'server') {
                const res = await submitClaim(target.recordId, claimPhotoDataUrl.value || undefined, '后台中奖名单')
                if (!res.ok) {
                    claimError.value = res.message || '领取失败，请重试'
                    return
                }
                claimTarget.value = null
                toast.open({
                    message: `已确认【${target.name}】领取【${target.prizeName}】${claimPhotoDataUrl.value ? '（已保存领取照片）' : ''}`,
                    type: 'success',
                    position: 'top-right',
                    duration: 3000,
                })
                // 短暂停留让提示可见，再拉取服务端最新数据并刷新页面（已标记为已领取，不能再作废）
                await new Promise(resolve => setTimeout(resolve, 500))
                await restoreFromServerAndReload()
            }
            else {
                const result = await personConfigStore.claimWinnerSlots([{
                    personId: target.personId,
                    prizeId: target.prizeId,
                    prizeIndex: target.prizeIndex,
                    recordId: target.recordId,
                }], claimPhotoDataUrl.value || '')
                if (!result.claimed.length) {
                    claimError.value = result.skipped.length ? '该名额已作废或已领取，不能领取' : '未找到对应的中奖名额'
                    return
                }
                appendLotteryLog({
                    action: 'claim',
                    prize: target.prizeName,
                    count: 1,
                    names: [`${target.uid}${target.name}`],
                    detail: `确认${target.uid}${target.name}领取「${target.prizeName}」${claimPhotoDataUrl.value ? '（已上传领取照片）' : ''}`,
                    source: '中奖名单管理',
                })
                claimTarget.value = null
                toast.open({
                    message: `已确认【${target.name}】领取【${target.prizeName}】`,
                    type: 'success',
                    position: 'top-right',
                    duration: 3000,
                })
                await flushSnapshotNow()
            }
        }
        catch (e: any) {
            claimError.value = e?.message || '领取失败，请重试'
        }
        finally {
            claimSubmitting.value = false
        }
    }

    // ---------------------------------------------------------------- 手机领奖二维码

    const claimQrVisible = ref(false)
    const claimQrUrl = ref('')
    const claimQrData = ref('')
    const claimQrLoading = ref(false)
    const claimQrError = ref('')
    const claimQrHasPwd = ref(true)

    async function openClaimQr() {
        claimQrVisible.value = true
        if (claimQrData.value) {
            // 已有二维码时也刷新一次授权状态，避免设置密码后仍显示旧提示
        }
        claimQrLoading.value = true
        claimQrError.value = ''
        try {
            let url = ''
            const headers: Record<string, string> = {}
            const auth = getAuthHeader()
            if (auth) {
                headers.Authorization = auth
            }
            const res = await fetch('/api/claim/info', { headers, cache: 'no-store' })
            if (res.ok) {
                const data = await res.json()
                url = String(data?.url || '')
                claimQrHasPwd.value = data?.hasClaimPassword !== false
            }
            if (!url) {
                url = `${window.location.origin}/lottery/claim`
            }
            claimQrUrl.value = url
            claimQrData.value = await QRCode.toDataURL(url, {
                width: 420,
                margin: 1,
                errorCorrectionLevel: 'M',
                color: { dark: '#111827', light: '#ffffff' },
            })
        }
        catch (e: any) {
            claimQrError.value = e?.message || '二维码生成失败'
        }
        finally {
            claimQrLoading.value = false
        }
    }

    function closeClaimQr() {
        claimQrVisible.value = false
    }

    return {
        keyword,
        prizeFilter,
        prizeOptions,
        winnerRows,
        filteredRows,
        activeRows,
        voidRows,
        claimedCount,
        unclaimedCount,
        summary,
        pendingVoidGaps,
        selectedKeys,
        allSelected,
        selectedCount,
        toggleRow,
        toggleAll,
        invalidateSelected,
        invalidateOne,
        claimTarget,
        claimPhotoDataUrl,
        claimPhotoName,
        claimPhotoLoading,
        claimSubmitting,
        claimError,
        openClaim,
        closeClaim,
        onClaimPhotoChange,
        clearClaimPhoto,
        confirmClaim,
        claimQrVisible,
        claimQrUrl,
        claimQrData,
        claimQrHasPwd,
        claimQrLoading,
        claimQrError,
        openClaimQr,
        closeClaimQr,
    }
}