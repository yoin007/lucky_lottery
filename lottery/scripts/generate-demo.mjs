// 生成 180 人抽奖演示名单：输出 Excel，并可选写入本地服务快照（--seed）
// 用法：node scripts/generate-demo.mjs [--seed]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import crypto from 'node:crypto'
import * as XLSX from 'xlsx'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')
const outXlsx = path.resolve(root, '..', '抽奖Demo-180人.xlsx')

const surnames = '王李张刘陈杨黄赵吴周徐孙马朱胡郭何林罗高郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤'.split('')
const givenNames = [
    '子涵', '雨桐', '浩然', '欣怡', '梓轩', '诗涵', '一诺', '宇航', '思远', '嘉怡',
    '明哲', '晓彤', '文博', '佳宁', '俊杰', '梦琪', '志强', '丽娜', '国庆', '海燕',
    '建军', '秀英', '玉兰', '德明', '立新', '春梅', '伟东', '红梅', '秀娟', '志刚',
    '晓东', '丹丹', '雪梅', '永强', '慧敏', '晓峰', '玉梅', '建华', '晓燕', '文静',
    '子轩', '浩宇', '雨欣', '诗琪', '一鸣', '思琪', '嘉琪', '明轩', '晨曦', '若曦',
    '可馨', '欣妍', '雅静', '梦洁', '雨萱', '诗雨', '佳琪', '梓涵', '可欣', '心怡',
    '语嫣', '思颖', '静雅', '婉婷', '露露', '婷婷', '莉莉', '敏敏', '倩倩', '燕子',
    '小燕', '小丽', '小红', '小芳', '小军', '小强', '小刚', '小敏', '小华', '小明',
    '小龙', '小静', '小娜', '小婷', '小慧', '小玲', '小霞', '小梅', '小兰', '小云',
    '小丹', '小雪', '小蕾', '小菲', '小璇', '晓琳', '晓雯', '晓辉', '晓斌', '晓丽',
]

function buildNames(count) {
    const used = new Set()
    const names = []
    for (let i = 0; names.length < count; i++) {
        const surname = surnames[i % surnames.length]
        const base = givenNames[(i * 7 + Math.floor(i / surnames.length) * 3) % givenNames.length]
        let name = surname + base
        let extra = 2
        while (used.has(name)) {
            name = surname + base + '老师'.slice(0, extra % 2)
            if (used.has(name)) {
                name = surname + givenNames[(i * 11 + extra) % givenNames.length]
            }
            extra++
        }
        if (!used.has(name)) {
            used.add(name)
            names.push(name)
        }
    }
    return names
}

function buildPeople() {
    const names = buildNames(180)
    const gradeDepts = ['语文组', '数学组', '英语组', '理化生组', '政史地组', '艺体技术组']
    const deptSizes = [8, 8, 8, 8, 8, 10]
    const adminPlan = [
        ['办公室', 4, ['主任', '副主任', '干事', '干事']],
        ['教务处', 5, ['主任', '副主任', '干事', '干事', '教务员']],
        ['德育处', 4, ['主任', '副主任', '干事', '干事']],
        ['总务处', 5, ['主任', '采购员', '维修员', '资产管理员', '干事']],
        ['信息技术中心', 5, ['主任', '网络管理员', '电教员', '信息技术教师', '信息技术教师']],
        ['图书馆', 3, ['馆长', '图书管理员', '图书管理员']],
        ['卫生室', 2, ['校医', '校医']],
        ['财务室', 2, ['会计', '出纳']],
    ]
    const remarkPool = ['新入职', '交流教师', '班主任', '社团指导', '竞赛教练', '值班', '骨干教师', '']
    const rows = []
    let idx = 0

    for (const zone of ['高一年级', '高二年级', '高三年级']) {
        let deptIdx = 0
        let posInDept = 0
        for (let k = 0; k < 50; k++) {
            while (k >= deptSizes.slice(0, deptIdx + 1).reduce((a, b) => a + b, 0)) {
                deptIdx++
                posInDept = 0
            }
            const dept = gradeDepts[deptIdx]
            let identity = '教师'
            if (posInDept === 0) {
                identity = '备课组长'
            }
            else if (posInDept === 1) {
                identity = '班主任'
            }
            else if (posInDept === 2) {
                identity = '班主任'
            }
            else if (k === 0) {
                identity = '年级主任'
            }
            let remark = ''
            if (idx % 5 === 0) {
                remark = remarkPool[(idx / 5) % (remarkPool.length - 1)]
            }
            rows.push({
                '编号': String(idx + 1).padStart(3, '0'),
                '姓名': names[idx],
                '头像': '',
                '分区': zone,
                '部门': dept,
                '职务': identity,
                '备注': remark,
            })
            idx++
            posInDept++
        }
    }

    for (const [dept, cnt, roles] of adminPlan) {
        for (let k = 0; k < cnt; k++) {
            const remark = idx % 6 === 0 ? remarkPool[(idx / 6) % (remarkPool.length - 1)] : ''
            rows.push({
                '编号': String(idx + 1).padStart(3, '0'),
                '姓名': names[idx],
                '头像': '',
                '分区': '行政后勤',
                '部门': dept,
                '职务': roles[k] || '干事',
                '备注': remark,
            })
            idx++
        }
    }
    return rows
}

const rows = buildPeople()
if (rows.length !== 180) {
    throw new Error(`期望 180 人，实际 ${rows.length}`)
}
const nameSet = new Set(rows.map(r => r['姓名']))
if (nameSet.size !== 180) {
    throw new Error(`姓名有重复：${nameSet.size}`)
}

// 1) Excel
const ws = XLSX.utils.json_to_sheet(rows)
ws['!cols'] = [{ wch: 8 }, { wch: 12 }, { wch: 18 }, { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 18 }]
const wb = XLSX.utils.book_new()
XLSX.utils.book_append_sheet(wb, ws, '抽奖名单')
XLSX.writeFile(wb, outXlsx)
console.log(`Excel 已生成：${outXlsx}`)

// 2) 可选写入本地服务快照
if (process.argv.includes('--seed')) {
    const dataDir = path.join(root, 'data')
    const stateFile = path.join(dataDir, 'state.json')
    if (!fs.existsSync(stateFile)) {
        throw new Error(`未找到 ${stateFile}，请先启动一次服务`)
    }
    const record = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    const now = new Date()
    const ts = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}:000`
    const allPersonList = rows.map(r => ({
        id: crypto.randomUUID(),
        uuid: crypto.randomUUID(),
        uid: r['编号'],
        name: r['姓名'],
        avatar: r['头像'],
        zone: r['分区'],
        department: r['部门'],
        identity: r['职务'],
        remark: r['备注'],
        isWin: false,
        prizeName: [],
        prizeId: [],
        prizeTime: [],
        createTime: ts,
        updateTime: ts,
    }))
    const prevRev = Number(record.revision) || 0
    const backupDir = path.join(dataDir, 'backups')
    fs.mkdirSync(backupDir, { recursive: true })
    fs.writeFileSync(path.join(backupDir, `state-before-demo-r${prevRev}.json`), JSON.stringify(record, null, 2), 'utf8')
    record.revision = prevRev + 1
    record.updatedAt = now.toISOString()
    record.clientId = 'demo-seed'
    record.state.persons = { allPersonList, alreadyPersonList: [] }
    const tmp = `${stateFile}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(record), 'utf8')
    fs.renameSync(tmp, stateFile)
    console.log(`已写入 180 人演示名单到服务快照：revision ${prevRev} -> ${record.revision}`)
}