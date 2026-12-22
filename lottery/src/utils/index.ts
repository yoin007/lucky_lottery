import dayjs from 'dayjs'
import { v4 as uuidv4 } from 'uuid'
/**
 * @description: 处理表格数据，添加x,y,id等信息
 * @param tableData 表格数据
 * @param localRowCount 每一行有多少个元素
 * @returns 处理后的表格数据
 */
export function filterData(tableData: any[], localRowCount: number) {
    const dataLength = tableData.length
    let j = 0
    for (let i = 0; i < dataLength; i++) {
        // 每满一行，行号 +1（y 为行号，x 为该行内列号）
        if (i % localRowCount === 0) {
            j++
        }
        // 仅写入展示用的位置与卡片序号，绝不能改写人员自身的 id（id 是抽奖/中奖数据的唯一身份）
        tableData[i].x = i % localRowCount + 1
        tableData[i].y = j
        tableData[i].cardIndex = i
    }

    return tableData
}

export function addOtherInfo(personList: any[]) {
    const len = personList.length
    for (let i = 0; i < len; i++) {
        personList[i].id = uuidv4()
        personList[i].createTime = dayjs(new Date()).format('YYYY-MM-DD HH:mm:ss:ms')
        personList[i].updateTime = dayjs(new Date()).format('YYYY-MM-DD HH:mm:ss:ms')
        personList[i].prizeName = [] as string[]
        personList[i].prizeTime = [] as string[]
        personList[i].prizeId = []
        personList[i].prizeRecordId = [] as string[]
        personList[i].prizeVoid = [] as boolean[]
        personList[i].prizeVoidTime = [] as string[]
        personList[i].prizeRound = [] as number[]
        personList[i].isWin = false
        personList[i].uuid = uuidv4()
    }

    return personList
}

export function selectCard(cardIndexArr: number[], tableLength: number, personId: number): number {
    let cardIndex = Math.floor(Math.random() * tableLength)
    let guard = 0
    while (cardIndexArr.includes(cardIndex) && guard < tableLength * 2) {
        cardIndex = Math.floor(Math.random() * tableLength)
        guard++
    }

    return cardIndex
}

export function themeChange(theme: string) {
    // 获取根html
    const html = document.querySelectorAll('html')
    if (html) {
        html[0].setAttribute('data-theme', theme)
        localStorage.setItem('theme', theme)
    }
}
