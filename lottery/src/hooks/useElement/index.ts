import type { IPersonConfig } from '@/types/storeType'
import { rgba } from '@/utils/color'

export interface CardDisplayConfig {
    avatar: boolean
    uid: boolean
    name: boolean
    dept: boolean
    identity: boolean
    zone: boolean
}

export const defaultDisplayConfig: CardDisplayConfig = {
    avatar: false,
    uid: true,
    name: true,
    dept: false,
    identity: false,
    zone: false,
}

interface IUseElementStyle {
    element: any
    person: IPersonConfig
    index: number
    patternList: number[]
    patternColor: string
    cardColor: string
    cardSize: { width: number, height: number }
    scale: number
    textSize: number
    mod: 'default' | 'lucky' | 'sphere'
    type?: 'add' | 'change'
    display?: CardDisplayConfig
}

export function useElementStyle(props: IUseElementStyle) {
    const { element, person, index, patternList, patternColor, cardColor, cardSize, scale, textSize, mod, type, display } = props
    const cfg = display || defaultDisplayConfig
    // 只有开启了头像显示且该人员确实设置了头像图片时，才使用带头像的卡片布局
    const hasAvatar = !!(cfg.avatar && person && person.avatar)
    // 图案按人员绑定（person.pattern），兼容旧数据按卡片序号命中
    const hitPattern = (person && person.pattern === true) || (patternList.includes(index + 1) && mod === 'default')
    if (hitPattern && mod !== 'lucky') {
        element.style.backgroundColor = rgba(patternColor, 0.95)
    }
    else if (mod === 'sphere' || mod === 'default') {
        element.style.backgroundColor = rgba(cardColor, Math.random() * 0.5 + 0.25)
    }
    else if (mod === 'lucky') {
        element.style.backgroundColor = rgba(cardColor, 0.8)
    }
    element.style.border = `1px solid ${rgba(cardColor, 0.25)}`
    element.style.boxShadow = `0 0 12px ${rgba(cardColor, 0.5)}`
    element.style.width = `${cardSize.width * scale}px`
    element.style.height = `${cardSize.height * scale}px`
    if (mod === 'lucky') {
        element.className = `lucky-element-card ${hasAvatar ? 'has-avatar' : 'no-avatar'}`
    }
    else {
        element.className = `element-card ${hasAvatar ? 'has-avatar' : 'no-avatar'}`
    }
    if (type === 'add') {
        element.addEventListener('mouseenter', (ev: MouseEvent) => {
            const target = ev.target as HTMLElement
            target.style.border = `1px solid ${rgba(cardColor, 0.75)}`
            target.style.boxShadow = `0 0 12px ${rgba(cardColor, 0.75)}`
        })
        element.addEventListener('mouseleave', (ev: MouseEvent) => {
            const target = ev.target as HTMLElement
            target.style.border = `1px solid ${rgba(cardColor, 0.25)}`
            target.style.boxShadow = `0 0 12px ${rgba(cardColor, 0.5)}`
        })
    }
    // 编号（无头像时作为姓名牌顶部的大号序号）
    element.children[0].style.display = cfg.uid ? '' : 'none'
    element.children[0].style.fontSize = `${textSize * scale * (hasAvatar ? 0.5 : 0.7)}px`
    if (person.uid) {
        element.children[0].textContent = person.uid
    }
    // 姓名（无头像时按卡片宽度自适应放大，4字姓名也不会溢出）
    element.children[1].style.display = cfg.name ? '' : 'none'
    let nameFontSize = textSize * scale
    if (!hasAvatar) {
        const nameLen = Math.max(2, String(person.name || '').length)
        const maxFit = (cardSize.width * scale - 10) / nameLen
        nameFontSize = Math.min(textSize * scale * 1.35, maxFit)
    }
    element.children[1].style.fontSize = `${nameFontSize}px`
    element.children[1].style.lineHeight = hasAvatar ? `${textSize * scale * 1.8}px` : '1.18'
    element.children[1].style.textShadow = `0 0 12px ${rgba(cardColor, 0.95)}`
    if (person.name) {
        element.children[1].textContent = person.name
    }
    // 详情（分区/部门/职务）
    const detailParts: string[] = []
    if (cfg.zone && person.zone) {
        detailParts.push(person.zone)
    }
    if (cfg.dept && person.department) {
        detailParts.push(person.department)
    }
    if (cfg.identity && person.identity) {
        detailParts.push(person.identity)
    }
    element.children[2].style.display = detailParts.length ? '' : 'none'
    element.children[2].style.fontSize = `${textSize * scale * 0.5}px`
    element.children[2].innerHTML = detailParts.join('<br/>')
    // 头像（未设置头像图片时不显示，卡片用无头像的居中姓名牌布局）
    element.children[3].style.display = hasAvatar ? '' : 'none'
    element.children[3].src = hasAvatar ? (person.avatar || '') : ''
    return element
}
interface CardRule {
    [key: number]: {
        maxLine: number
        scale: number
        rule: number[]
        length: number
    }
}
const cardRule: CardRule = {
    1: { maxLine: 5, scale: 2, rule: [1], length: 1 },
    2: { maxLine: 5, scale: 2, rule: [2], length: 1 },
    3: { maxLine: 5, scale: 2, rule: [3], length: 1 },
    4: { maxLine: 5, scale: 2, rule: [4], length: 1 },
    5: { maxLine: 5, scale: 2, rule: [5], length: 1 },
    6: { maxLine: 3, scale: 2, rule: [3, 3], length: 2 },
    7: { maxLine: 4, scale: 2, rule: [3, 4], length: 2 },
    8: { maxLine: 5, scale: 2, rule: [3, 5], length: 2 },
    9: { maxLine: 5, scale: 2, rule: [4, 5], length: 2 },
    10: { maxLine: 5, scale: 2, rule: [5, 5], length: 2 },
    11: { maxLine: 6, scale: 1.8, rule: [5, 6], length: 2 },
    12: { maxLine: 6, scale: 1.8, rule: [6, 6], length: 2 },
    13: { maxLine: 7, scale: 1.6, rule: [6, 7], length: 2 },
    14: { maxLine: 7, scale: 1.6, rule: [7, 7], length: 2 },
    15: { maxLine: 8, scale: 1.5, rule: [7, 8], length: 2 },
    16: { maxLine: 8, scale: 1.5, rule: [8, 8], length: 2 },
    17: { maxLine: 6, scale: 1.6, rule: [5, 6, 6], length: 3 },
    18: { maxLine: 6, scale: 1.6, rule: [6, 6, 6], length: 3 },
    19: { maxLine: 7, scale: 1.6, rule: [6, 6, 7], length: 3 },
    20: { maxLine: 5, scale: 1.6, rule: [6, 7, 7], length: 3 },
    21: { maxLine: 7, scale: 1.6, rule: [7, 7, 7], length: 3 },
    22: { maxLine: 8, scale: 1.5, rule: [7, 7, 8], length: 3 },
    23: { maxLine: 8, scale: 1.5, rule: [7, 8, 8], length: 3 },
    24: { maxLine: 8, scale: 1.5, rule: [8, 8, 8], length: 3 },
    25: { maxLine: 9, scale: 1.3, rule: [8, 8, 9], length: 3 },
    26: { maxLine: 9, scale: 1.3, rule: [8, 9, 9], length: 3 },
    27: { maxLine: 9, scale: 1.3, rule: [9, 9, 9], length: 3 },
    28: { maxLine: 10, scale: 1.2, rule: [9, 9, 10], length: 3 },
    29: { maxLine: 10, scale: 1.2, rule: [9, 10, 10], length: 3 },
    30: { maxLine: 10, scale: 1.2, rule: [10, 10, 10], length: 3 },
}
/**
 * @description 设置抽中卡片的位置
 */
function createRuleForCount(count: number) {
    const len = Math.min(5, Math.max(3, Math.ceil(count / 10)))
    const base = Math.floor(count / len)
    let rem = count % len
    const rule = Array.from({ length: len }).fill(0).map(() => base + (rem > 0 ? (rem--, 1) : 0))
    const scale = Math.max(0.9, 1.2 - (len - 3) * 0.1)
    return { maxLine: Math.min(10, Math.ceil(count / len)), scale, rule, length: len }
}

export function useElementPosition(
    element: any,
    count: number,
    totalCount: number,
    cardSize: { width: number, height: number },
    windowSize: { width: number, height: number },
    cardIndex: number,
): {
    xTable: number
    yTable: number
    scale: number
} {
    let xTable = 0
    let yTable = 0
    const centerPosition = {
        x: 0,
        y: windowSize.height / 2,
    }
    const ruleObj = cardRule[totalCount] ?? createRuleForCount(totalCount)
    const { scale, rule, length } = ruleObj
    const scaledCardWidth = cardSize.width * scale
    const scaledCardHeight = cardSize.height * scale
    let currentRow = 0
    let cardIndexInRow = cardIndex
    let cumulativeCount = 0
    for (let i = 0; i < rule.length; i++) {
        if (cardIndex < cumulativeCount + rule[i]) {
            currentRow = i
            cardIndexInRow = cardIndex - cumulativeCount
            break
        }
        cumulativeCount += rule[i]
    }
    const cardsInCurrentRow = rule[currentRow]
    const verticalSpacing = scaledCardHeight * 1.1
    const totalHeight = (length - 1) * verticalSpacing + scaledCardHeight
    const centerYOffset = -totalHeight / 2
    centerPosition.y = windowSize.height / 2 - totalHeight / 2
    yTable = centerPosition.y + currentRow * verticalSpacing + centerYOffset
    const horizontalSpacing = scaledCardWidth * 1.2
    const rowWidth = (cardsInCurrentRow - 1) * horizontalSpacing
    const offsetX = -rowWidth / 2
    xTable = centerPosition.x + offsetX + cardIndexInRow * horizontalSpacing
    return { xTable, yTable, scale }
}