import * as XLSX from 'xlsx'
import { addOtherInfo } from '@/utils'
// 定义消息类型
interface WorkerMessage {
    type: 'start' | 'stop' | 'reset'
    data: any
    templateData: any
}

let allData: any[] = []

/** 表头别名：英文键名或中文列名都可以 */
const FIELD_ALIASES: Record<string, string[]> = {
    uid: ['uid', '编号', '考号', '工号'],
    name: ['name', '姓名'],
    avatar: ['avatar', '头像', '头像图片'],
    zone: ['zone', '分区', '区域', '年级'],
    department: ['department', '部门'],
    identity: ['identity', '职务', '身份'],
    remark: ['remark', '备注'],
}

function normalizeRows(excelData: any[]) {
    const rows: any[] = []
    for (const raw of excelData) {
        const row: any = {}
        for (const field of Object.keys(FIELD_ALIASES)) {
            const alias = FIELD_ALIASES[field].find(k => Object.prototype.hasOwnProperty.call(raw, k))
            if (alias) {
                row[field] = raw[alias] ?? ''
            }
        }
        if (String(row.uid ?? '').trim() === '' && String(row.name ?? '').trim() === '') {
            continue
        }
        row.uid = String(row.uid ?? '').trim()
        row.name = String(row.name ?? '').trim()
        row.avatar = String(row.avatar ?? '').trim()
        row.zone = String(row.zone ?? '').trim()
        row.department = String(row.department ?? '').trim()
        row.identity = String(row.identity ?? '').trim()
        row.remark = String(row.remark ?? '').trim()
        rows.push(row)
    }
    return rows
}
function hasRequiredHeaders(excelData: any[]) {
    if (!excelData || excelData.length === 0) {
        return false
    }
    const keys = Object.keys(excelData[0])
    const hasUid = FIELD_ALIASES.uid.some(k => keys.includes(k))
    const hasName = FIELD_ALIASES.name.some(k => keys.includes(k))
    return hasUid && hasName
}
// 接收主线程消息
globalThis.onmessage = async (e: MessageEvent<WorkerMessage>) => {
    switch (e.data.type) {
        case 'start':
        {
            const fileData = e.data.data
            try {
                const workBook = XLSX.read(fileData, { type: 'binary', cellDates: true })
                const workSheet = workBook.Sheets[workBook.SheetNames[0]]
                const excelData: any[] = XLSX.utils.sheet_to_json(workSheet)

                if (!hasRequiredHeaders(excelData)) {
                    globalThis.postMessage({
                        type: 'error',
                        data: null,
                        message: 'not right template',
                    })
                    return
                }
                const normalized = normalizeRows(excelData)
                allData = addOtherInfo(normalized)
                globalThis.postMessage({
                    type: 'done',
                    data: allData,
                    message: '读取完成',
                })
            }
            catch (err: any) {
                globalThis.postMessage({
                    type: 'fail',
                    data: null,
                    message: err?.message || '读取失败',
                })
            }
            break
        }
        default:
            globalThis.postMessage({
                type: 'fail',
                data: null,
                message: '读取失败',
            })
            break
    }
}