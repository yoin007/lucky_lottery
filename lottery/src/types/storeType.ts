export interface IPersonConfig {
    id: number
    uid: string
    uuid: string
    name: string
    department: string
    identity: string
    avatar: string
    /** 分区，如"高一年级""行政后勤" */
    zone?: string
    /** 备注 */
    remark?: string
    /** 是否命中背景图案（按人员绑定） */
    pattern?: boolean
    isWin: boolean
    x: number
    y: number
    createTime: string
    updateTime: string
    prizeName: string[]
    prizeId: string[]
    prizeTime: string[]
    /** 中奖名额唯一标识（与 prizeId 等长，用于作废/补抽精确定位本轮名额） */
    prizeRecordId?: string[]
    /** 中奖名额作废标记（与 prizeId 等长，true 表示已作废，不计入中奖人数） */
    prizeVoid?: boolean[]
    /** 作废时间（与 prizeId 等长） */
    prizeVoidTime?: string[]
    /** 所属抽奖轮次索引（从0开始，与 prizeId 等长） */
    prizeRound?: number[]
    /** 补抽来源：指向被填补的原作废名额 recordId（与 prizeId 等长，空字符串表示正常抽取） */
    prizeRefillOf?: string[]
    /** 奖品是否已领取（与 prizeId 等长；已领取的名额不能作废） */
    prizeClaimed?: boolean[]
    /** 奖品领取时间（与 prizeId 等长） */
    prizeClaimTime?: string[]
    /** 奖品领取照片地址（与 prizeId 等长，空字符串表示未上传照片） */
    prizeClaimPhoto?: string[]
}
export interface Separate {
    id: string
    count: number
    isUsedCount: number
}
export type DrawScope = 'notWin' | 'all'
export interface IPrizeConfig {
    id: number | string
    name: string
    sort: number
    /** @deprecated 已由 allowRepeat 替代，保留兼容旧数据 */
    isAll?: boolean
    /** 是否允许已中奖者重复中奖，默认 false */
    allowRepeat?: boolean
    count: number
    isUsedCount: number
    /** 总轮数 M */
    roundCount?: number
    /** 每轮人数 N */
    roundSize?: number
    /** 临时奖项抽取范围：未中奖人员 / 全员参与 */
    drawScope?: DrawScope
    /** 是否临时奖项 */
    isTemporary?: boolean
    /** 是否为「作废名额补抽」虚拟奖项（不占用任何奖项名额） */
    isVoidRefill?: boolean
    picture: {
        id: string
        name: string
        url: string | Blob | ArrayBuffer
    }
    separateCount: {
        enable: boolean
        countList: Separate[]
    }
    desc: string
    isShow: boolean
    isUsed: boolean
    frequency: number
}

export interface IMusic {
    id: string
    name: string
    url: string | Blob | ArrayBuffer
}

export interface IImage {
    id: string
    name: string
    url: string | Blob | ArrayBuffer
}

export interface WsMsgData { data: string, id: string, dateTime: string }
export interface ServerType {
    id: string
    name: string
    value: string
    host: string
}