import type { Material, Object3D } from 'three'
import type { TargetType } from './type'
import type { IPersonConfig, IPrizeConfig } from '@/types/storeType'
import * as TWEEN from '@tweenjs/tween.js'
import { storeToRefs } from 'pinia'
import { PerspectiveCamera, Scene } from 'three'
import { CSS3DObject, CSS3DRenderer } from 'three-css3d'
import { TrackballControls } from 'three/examples/jsm/controls/TrackballControls.js'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useToast } from 'vue-toast-notification'
import { CONFETTI_FIRE_MAX_COUNT, SINGLE_TIME_MAX_PERSON_COUNT } from '@/constant/config'
import { useElementPosition, useElementStyle } from '@/hooks/useElement'
import i18n from '@/locales/i18n'
import useStore from '@/store'
import { selectCard } from '@/utils'
import { rgba } from '@/utils/color'
import { appendLotteryLog } from '@/utils/lotteryLog'
import { revokeActionAuthHeader, verifyAdminPasswordForAction } from '@/utils/auth'
import { getBackendMode } from '@/utils/backendMode'
import { playEffectMusic, stopEffectMusic } from '@/utils/musicPlayer'
import { clearMobileCommandHandler, flushSnapshotNow, getSyncClientId, setMobileCommandHandler } from '@/utils/persistence'
import { reportMobileStatus } from '@/utils/mobileControl'
import { LotteryStatus } from './type'
import type { VoidGap } from '@/utils/winnerRecords'
import { getActiveRoundIndex, getNextNormalRoundIndex, getPendingVoidGaps, getPrizeRoundSummary, hasVoidedPrizeSlot, reconcilePrizeRounds, VOID_REFILL_PRIZE_ID } from '@/utils/winnerRecords'
import { confettiFire, createSphereVertices, createTableVertices, getRandomElements, initTableData } from './utils'

export function useViewModel() {
    const toast = useToast()
    // store里面存储的值
    const { personConfig, globalConfig, prizeConfig } = useStore()
    const {
        getAllPersonList: allPersonList,
        getNotPersonList: notPersonList,
    } = storeToRefs(personConfig)
    const { getCurrentPrize: currentPrize } = storeToRefs(prizeConfig)
    const { getGlobalConfig: globalConfigData } = storeToRefs(globalConfig)
    /** 卡片显示开关（默认只显示姓名和编号） */
    function getDisplayConfig() {
        const c = globalConfigData.value
        return {
            avatar: !!c.poolShowAvatar,
            uid: c.poolShowUid !== false,
            name: c.poolShowName !== false,
            dept: !!c.poolShowDept,
            identity: !!c.poolShowIdentity,
            zone: !!c.poolShowZone,
        }
    }
    /** 抽奖页显示的名单池：按分区过滤 + 是否显示已中奖者 */
    const ballPool = computed<IPersonConfig[]>(() => {
        let list = [...allPersonList.value]
        const zf = globalConfigData.value.zoneFilter || []
        if (zf.length > 0) {
            list = list.filter(p => zf.includes(p.zone || ''))
        }
        if (!globalConfigData.value.showWinnerInPool) {
            const notWin = list.filter(p => !p.isWin)
            if (notWin.length > 0) {
                list = notWin
            }
        }
        return list
    })
    const {
        getCardColor: cardColor,
        getPatterColor: patternColor,
        getPatternList: patternList,
        getTextColor: textColor,
        getLuckyColor: luckyColor,
        getCardSize: cardSize,
        getTextSize: textSize,
        getRowCount: rowCount,
        getIsShowAvatar: isShowAvatar,
        getTitleFont: titleFont,
        getTitleFontSyncGlobal: titleFontSyncGlobal,
        getDefiniteTime: definiteTime,
    } = storeToRefs(globalConfig)
    // three初始值
    const ballRotationY = ref(0)
    const containerRef = ref<HTMLElement>()
    const canOperate = ref(true)
    const cameraZ = ref(3000)
    const scene = ref()
    const camera = ref()
    const renderer = ref()
    const controls = ref()
    const objects = ref<any[]>([])
    const targets: TargetType = {
        grid: [],
        helix: [],
        table: [],
        sphere: [],
    }
    // 页面数据初始值
    const currentStatus = ref<LotteryStatus>(LotteryStatus.init) // 0为初始状态， 1为抽奖准备状态，2为抽奖中状态，3为抽奖结束状态
    const tableData = ref<any[]>([])
    const luckyTargets = ref<any[]>([])
    const luckyCardList = ref<number[]>([])
    const luckyCount = ref(10)
    const personPool = ref<IPersonConfig[]>([])
    /** 本轮作废重抽时被剔除的人员（例如抽中但不在场），当前奖项内不再抽到他们 */
    const excludedIds = ref<Set<string | number>>(new Set())
    /** 本轮中奖名额唯一标识：personId -> recordId，作废时精确定位本轮写入的名额 */
    const roundRecordIds = ref<Record<string, string>>({})
    /** 本轮结果是否已写入中奖名单（点击“抽取幸运儿”后立即写入） */
    const roundCommitted = ref(false)
    const invalidSelectionIds = ref<Array<string | number>>([])
    /** 作废名额补抽：当前勾选的待补缺口（recordId） */
    const voidGapSelection = ref<string[]>([])
    /** 本次补抽实际选中的缺口（点击开始时确定，与中奖人一一对应） */
    const voidRefillTargets = ref<VoidGap[]>([])
    /** 补抽完成后要切回的奖项 id */
    const voidRefillReturnPrizeId = ref<string>('')
    const intervalTimer = ref<any>(null)
    const isInitialDone = ref<boolean>(false)
    const animationFrameId = ref<any>(null)

    /** 根据主副标题实际高度计算抽奖舞台区域，避免标题遮挡下方的名单卡片 */
    function computeStageLayout() {
        let titleBottom = 110
        try {
            const el = document.querySelector('.title-wrap') as HTMLElement | null
            if (el) {
                titleBottom = el.getBoundingClientRect().bottom
            }
        }
        catch {}
        const top = Math.max(96, Math.min(Math.round(window.innerHeight * 0.45), Math.ceil(titleBottom + 16)))
        const bottom = 108
        const width = window.innerWidth
        const height = Math.max(260, window.innerHeight - top - bottom)
        return { width, height, top }
    }

    function applyStageLayout() {
        const layout = computeStageLayout()
        if (camera.value) {
            camera.value.aspect = layout.width / layout.height
            camera.value.updateProjectionMatrix()
        }
        if (renderer.value) {
            renderer.value.setSize(layout.width, layout.height)
            const dom = renderer.value.domElement
            dom.style.position = 'absolute'
            dom.style.paddingTop = '0'
            dom.style.top = `${layout.top}px`
            dom.style.left = '50%'
            dom.style.transform = 'translateX(-50%)'
        }
        render()
        return layout
    }

    function initThreeJs() {
        const felidView = 40
        const layout = computeStageLayout()
        const width = layout.width
        const height = layout.height
        const aspect = width / height
        const nearPlane = 1
        const farPlane = 10000
        const WebGLoutput = containerRef.value

        scene.value = new Scene()
        camera.value = new PerspectiveCamera(felidView, aspect, nearPlane, farPlane)
        camera.value.position.z = cameraZ.value
        renderer.value = new CSS3DRenderer()
        renderer.value.setSize(width, height)
        renderer.value.domElement.style.position = 'absolute'
        renderer.value.domElement.style.paddingTop = '0'
        renderer.value.domElement.style.top = `${layout.top}px`
        renderer.value.domElement.style.left = '50%'
        renderer.value.domElement.style.transform = 'translateX(-50%)'
        WebGLoutput!.appendChild(renderer.value.domElement)

        controls.value = new TrackballControls(camera.value, renderer.value.domElement)
        controls.value.rotateSpeed = 1
        controls.value.staticMoving = true
        controls.value.minDistance = 500
        controls.value.maxDistance = 6000
        controls.value.addEventListener('change', render)

        const tableLen = tableData.value.length
        for (let i = 0; i < tableLen; i++) {
            let element = document.createElement('div')
            element.className = 'element-card'

            const number = document.createElement('div')
            number.className = 'card-id'
            number.textContent = tableData.value[i].uid
            element.appendChild(number)

            const symbol = document.createElement('div')
            symbol.className = 'card-name'
            symbol.textContent = tableData.value[i].name
            element.appendChild(symbol)

            const detail = document.createElement('div')
            detail.className = 'card-detail'
            detail.innerHTML = `${tableData.value[i].department || ''}<br/>${tableData.value[i].identity || ''}`
            element.appendChild(detail)

            const avatar = document.createElement('img')
            avatar.className = 'card-avatar'
            avatar.alt = 'avatar'
            avatar.style.width = '100px'
            avatar.style.height = '100px'
            avatar.style.objectFit = 'cover'
            avatar.style.borderRadius = '50%'
            avatar.style.display = 'none'
            element.appendChild(avatar)

            element = useElementStyle({
                element,
                person: tableData.value[i],
                index: i,
                patternList: patternList.value,
                patternColor: patternColor.value,
                cardColor: cardColor.value,
                cardSize: cardSize.value,
                scale: 1,
                textSize: textSize.value,
                mod: 'default',
                display: getDisplayConfig(),
            },
            )
            const object = new CSS3DObject(element)
            object.position.x = Math.random() * 4000 - 2000
            object.position.y = Math.random() * 4000 - 2000
            object.position.z = Math.random() * 4000 - 2000
            scene.value.add(object)

            objects.value.push(object)
        }
        // 创建横铺的界面
        const tableVertices = createTableVertices({ tableData: tableData.value, rowCount: rowCount.value, cardSize: cardSize.value })
        targets.table = tableVertices
        // 创建球体
        const sphereVertices = createSphereVertices({ objectsLength: objects.value.length })
        targets.sphere = sphereVertices
        window.addEventListener('resize', onWindowResize, false)
        transform(targets.table, 1000)
        render()
    }
    function render() {
        if (renderer.value) {
            renderer.value.render(scene.value, camera.value)
        }
    }
    /**
     * @description: 位置变换
     * @param targets 目标位置
     * @param duration 持续时间
     */
    function transform(targets: any[], duration: number) {
        TWEEN.removeAll()
        if (intervalTimer.value) {
            clearInterval(intervalTimer.value)
            intervalTimer.value = null
            randomBallData('sphere')
        }

        return new Promise((resolve) => {
            const objLength = objects.value.length
            for (let i = 0; i < objLength; ++i) {
                const object = objects.value[i]
                const target = targets[i]
                new TWEEN.Tween(object.position)
                    .to({ x: target.position.x, y: target.position.y, z: target.position.z }, Math.random() * duration + duration)
                    .easing(TWEEN.Easing.Exponential.InOut)
                    .start()

                new TWEEN.Tween(object.rotation)
                    .to({ x: target.rotation.x, y: target.rotation.y, z: target.rotation.z }, Math.random() * duration + duration)
                    .easing(TWEEN.Easing.Exponential.InOut)
                    .start()
                    .onComplete(() => {
                        if (luckyCardList.value.length) {
                            luckyCardList.value.forEach((cardIndex: any) => {
                                const item = objects.value[cardIndex]
                                useElementStyle({
                                    element: item.element,
                                    person: {} as any,
                                    index: i,
                                    patternList: patternList.value,
                                    patternColor: patternColor.value,
                                    cardColor: cardColor.value,
                                    cardSize: cardSize.value,
                                    scale: 1,
                                    textSize: textSize.value,
                                    mod: 'sphere',
                                    display: getDisplayConfig(),
                                })
                            })
                        }
                        luckyTargets.value = []
                        luckyCardList.value = []
                        canOperate.value = true
                    })
            }

            // 这个补间用来在位置与旋转补间同步执行，通过onUpdate在每次更新数据后渲染scene和camera
            new TWEEN.Tween({})
                .to({}, duration * 2)
                .onUpdate(render)
                .start()
                .onComplete(() => {
                    canOperate.value = true
                    resolve('')
                })
        })
    }
    /**
     * @description: 窗口大小改变时重新设置渲染器的大小
     */
    function onWindowResize() {
        applyStageLayout()
    }

    /**
     * [animation update all tween && controls]
     */
    function animation() {
        TWEEN.update()
        if (controls.value) {
            controls.value.update()
        }
        // 设置自动旋转
        // 设置相机位置
        animationFrameId.value = requestAnimationFrame(animation)
    }
    /**
     * @description: 旋转的动画
     * @param rotateY 绕y轴旋转圈数
     * @param duration 持续时间，单位秒
     */
    function rollBall(rotateY: number, duration: number) {
        TWEEN.removeAll()

        return new Promise((resolve) => {
            scene.value.rotation.y = 0
            ballRotationY.value = Math.PI * rotateY * 1000
            const rotateObj = new TWEEN.Tween(scene.value.rotation)
            rotateObj
                .to(
                    {
                        // x: Math.PI * rotateX * 1000,
                        x: 0,
                        y: ballRotationY.value,
                        // z: Math.PI * rotateZ * 1000
                        z: 0,
                    },
                    duration * 1000,
                )
                .onUpdate(render)
                .start()
                .onStop(() => {
                    resolve('')
                })
                .onComplete(() => {
                    resolve('')
                })
        })
    }
    /**
     * @description: 视野转回正面
     */
    function resetCamera() {
        new TWEEN.Tween(camera.value.position)
            .to(
                {
                    x: 0,
                    y: 0,
                    z: 3000,
                },
                1000,
            )
            .onUpdate(render)
            .start()
            .onComplete(() => {
                new TWEEN.Tween(camera.value.rotation)
                    .to(
                        {
                            x: 0,
                            y: 0,
                            z: 0,
                        },
                        1000,
                    )
                    .onUpdate(render)
                    .start()
                    .onComplete(() => {
                        canOperate.value = true
                        // camera.value.lookAt(scene.value.position)
                        camera.value.position.y = 0
                        camera.value.position.x = 0
                        camera.value.position.z = 3000
                        camera.value.rotation.x = 0
                        camera.value.rotation.y = 0
                        camera.value.rotation.z = -0
                        controls.value.reset()
                    })
            })
    }

    /** 勾选/取消勾选结果页中要作废的名额 */
    function toggleInvalidSelection(id: string | number) {
        const list = invalidSelectionIds.value
        if (list.includes(id)) {
            invalidSelectionIds.value = list.filter(item => item !== id)
        }
        else {
            invalidSelectionIds.value = [...list, id]
        }
    }
    function selectAllInvalidSelection() {
        invalidSelectionIds.value = luckyTargets.value.map((p: IPersonConfig) => p.id)
    }
    function clearInvalidSelection() {
        invalidSelectionIds.value = []
    }

    /** 累加奖项已抽人数（兼容分轮配置） */
    function applyPrizeUsedCount(count: number) {
        if (count <= 0)
            return
        const customCount = currentPrize.value.separateCount
        if (customCount && customCount.enable && customCount.countList.length > 0) {
            let remain = count
            for (let i = 0; i < customCount.countList.length && remain > 0; i++) {
                const round = customCount.countList[i]
                const canAdd = Math.max(0, round.count - round.isUsedCount)
                if (canAdd <= 0)
                    continue
                const add = Math.min(remain, canAdd)
                round.isUsedCount += add
                remain -= add
            }
        }
        currentPrize.value.isUsedCount += count
    }

    /** 当前是否处于「作废名额补抽」模式 */
    const isVoidRefillMode = computed(() => !!currentPrize.value?.isVoidRefill || String(currentPrize.value?.id ?? '') === VOID_REFILL_PRIZE_ID)

    /** 全部待补抽的作废缺口（跨奖项，按作废时间从早到晚） */
    const pendingVoidGaps = computed<VoidGap[]>(() => getPendingVoidGaps(allPersonList.value || []))

    function findPrizeById(prizeId: string | number) {
        const official = prizeConfig.prizeConfig.prizeList || []
        const temp = prizeConfig.prizeConfig.temporaryPrize
        if (temp && temp.isShow && String(temp.id) === String(prizeId)) {
            return temp
        }
        return official.find((p: IPrizeConfig) => String(p.id) === String(prizeId))
    }

    /** 按奖项规则构建候选池：重复中奖开关、分区筛选、已作废人员排除、不在场排除 */
    function buildPoolForPrize(prize: any) {
        const prizeId = String(prize?.id ?? '')
        const isTemp = !!prize?.isTemporary || prizeId === ''
        const repeatEnabled = prize?.allowRepeat === true
        const scopeAll = isTemp
            ? (repeatEnabled || prize?.drawScope === 'all')
            : repeatEnabled
        let pool = scopeAll ? [...allPersonList.value] : [...notPersonList.value]
        // 本奖项已作废过名额的人员不再参与本奖项抽取（作废即取消资格）
        if (prizeId) {
            pool = pool.filter(p => !hasVoidedPrizeSlot(p, prizeId))
        }
        const zf = globalConfigData.value.zoneFilter || []
        if (zf.length > 0) {
            pool = pool.filter(p => zf.includes(p.zone || ''))
        }
        if (excludedIds.value.size > 0) {
            pool = pool.filter(p => !excludedIds.value.has(p.id) && !(p.uuid && excludedIds.value.has(p.uuid)))
        }
        return pool
    }

    /** 勾选/取消勾选待补作废缺口（一次只能补同一奖项） */
    function toggleVoidGap(recordId: string) {
        const list = voidGapSelection.value
        if (list.includes(recordId)) {
            voidGapSelection.value = list.filter(id => id !== recordId)
            return
        }
        const gap = pendingVoidGaps.value.find(item => item.recordId === recordId)
        if (!gap) {
            return
        }
        const selected = pendingVoidGaps.value.filter(item => list.includes(item.recordId))
        if (selected.length > 0 && selected[0].prizeId !== gap.prizeId) {
            // 跨奖项：清空其他奖项的勾选，只保留当前奖项
            voidGapSelection.value = [recordId]
            return
        }
        voidGapSelection.value = [...list, recordId]
    }

    function selectAllVoidGaps() {
        const first = pendingVoidGaps.value[0]
        if (!first) {
            voidGapSelection.value = []
            return
        }
        voidGapSelection.value = pendingVoidGaps.value.filter(gap => gap.prizeId === first.prizeId).map(gap => gap.recordId)
    }

    function clearVoidGaps() {
        voidGapSelection.value = []
    }

    /** 切换到「作废名额补抽」虚拟奖项 */
    async function switchToVoidRefill() {
        if (currentStatus.value === LotteryStatus.running) {
            return
        }
        const pending = pendingVoidGaps.value
        if (!pending.length) {
            toast.open({
                message: '当前没有待补抽的作废名额',
                type: 'warning',
                position: 'top-right',
                duration: 5000,
            })
            return
        }
        if (!isVoidRefillMode.value) {
            voidRefillReturnPrizeId.value = String(currentPrize.value?.id ?? '')
        }
        prizeConfig.setCurrentVoidRefill(pending.length)
        // 默认勾选第一个奖项的全部待补缺口
        const firstPrizeId = pending[0].prizeId
        voidGapSelection.value = pending.filter(gap => gap.prizeId === firstPrizeId).map(gap => gap.recordId)
        resetStageState()
        await enterLottery()
    }

    /** 从「作废名额补抽」切回正常奖项 */
    async function switchToPrize(prizeId?: string | number) {
        if (currentStatus.value === LotteryStatus.running) {
            return
        }
        const targetId = String(prizeId ?? voidRefillReturnPrizeId.value ?? '')
        let target = targetId ? findPrizeById(targetId) : undefined
        if (!target) {
            target = (prizeConfig.prizeConfig.prizeList || []).find((p: IPrizeConfig) => !p.isUsed && p.isShow !== false)
        }
        if (!target) {
            return
        }
        prizeConfig.setCurrentPrize(target)
        voidGapSelection.value = []
        voidRefillTargets.value = []
        resetStageState()
        await enterLottery()
    }

    /**
     * 抽奖页左侧奖项列表：点击奖项卡片直接切换当前抽奖项目。
     * 只切换 currentPrize，不修改任何奖项的已抽轮次/已抽名额/剩余名额；切换结果保存到服务端并同步各端。
     */
    async function selectPrizeFromList(prizeId: string | number) {
        const targetId = String(prizeId ?? '')
        if (!targetId) {
            return
        }
        // 点击当前奖项本身：直接忽略，避免误重置舞台
        if (!isVoidRefillMode.value && String(currentPrize.value?.id ?? '') === targetId) {
            return
        }
        if (currentStatus.value === LotteryStatus.running) {
            toast.open({
                message: '抽奖进行中，请先完成本轮抽取后再切换奖项',
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        if (currentStatus.value === LotteryStatus.end) {
            toast.open({
                message: '本轮抽取结果待确认，请先点击“继续”完成本轮后再切换奖项',
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        if (!canOperate.value) {
            toast.open({
                message: '正在处理中，请稍候再切换奖项',
                type: 'warning',
                position: 'top-right',
                duration: 4000,
            })
            return
        }
        const target = findPrizeById(targetId)
        if (!target || target.isShow === false) {
            return
        }
        const tempStore = prizeConfig.prizeConfig.temporaryPrize
        if (tempStore && tempStore.isShow && String(tempStore.id) === String(target.id)) {
            target.isTemporary = true
        }
        // 先把当前奖项的最新进度回写到奖项列表或临时奖项，确保切走再切回时轮次与名额进度完整保留
        if (!isVoidRefillMode.value && currentPrize.value) {
            if (tempStore && tempStore.isShow && String(tempStore.id) === String(currentPrize.value.id)) {
                currentPrize.value.isTemporary = true
            }
            prizeConfig.syncPrizeProgress(currentPrize.value)
        }
        voidGapSelection.value = []
        voidRefillTargets.value = []
        voidRefillReturnPrizeId.value = ''
        prizeConfig.setCurrentPrize(target)
        resetStageState()
        // 立刻落盘到本地服务，服务端会递增版本并通过 SSE 通知其他展示端
        const savePromise = flushSnapshotNow()
        await enterLottery()
        const saveRes = await savePromise
        if (!saveRes.ok && getBackendMode() === 'server') {
            toast.open({
                message: `已切换至「${target.name}」，但同步到服务端失败：${saveRes.message || '请检查本地服务'}`,
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
        }
    }

    /** 将本轮人员正式记为中奖并写入日志（不再自动切换当前奖项，避免结果展示期间当前奖项被切走） */
    async function commitWinners(winners: IPersonConfig[], action = 'win') {
        if (!winners.length)
            return []
        // 本轮中奖名额统一归入当前正在抽取的轮次，并直接由中奖记录反推进度，确保轮次与名单一致
        const normalRound = getNextNormalRoundIndex(currentPrize.value, allPersonList.value)
        const roundIndex = normalRound >= 0 ? normalRound : getActiveRoundIndex(currentPrize.value, allPersonList.value)
        const added = await personConfig.addAlreadyPersonList(winners, currentPrize.value, roundIndex)
        reconcilePrizeRounds(currentPrize.value, allPersonList.value)
        prizeConfig.syncPrizeProgress(currentPrize.value)
        const idMap: Record<string, string> = {}
        added.forEach((item) => {
            idMap[item.personId] = item.recordId
        })
        roundRecordIds.value = idMap
        roundCommitted.value = true
        appendLotteryLog({
            action,
            prize: currentPrize.value.name,
            count: winners.length,
            names: winners.map((p: IPersonConfig) => `${p.uid || ''}${p.name}`),
            source: '抽奖页',
        })
        return added
    }

    /**
     * 作废名额补抽入账：每个新名额归属到对应的作废缺口（奖项+轮次），并记录补抽来源。
     * 中奖人与缺口按顺序一一对应，名额总额不变。
     */
    async function commitVoidRefill(winners: IPersonConfig[], gaps: VoidGap[]) {
        if (!winners.length || !gaps.length)
            return []
        const prize = findPrizeById(gaps[0].prizeId)
        if (!prize) {
            throw new Error('作废名额所属奖项不存在，无法补抽')
        }
        const roundCount = Array.isArray(prize.separateCount?.countList) ? prize.separateCount.countList.length : 0
        const fallbackRound = Math.max(0, roundCount - 1)
        const rounds = winners.map((_, i) => {
            const roundIndex = Number(gaps[i]?.roundIndex)
            return Number.isInteger(roundIndex) && roundIndex >= 0 ? roundIndex : fallbackRound
        })
        const refillOfs = winners.map((_, i) => String(gaps[i]?.recordId ?? ''))
        const added = await personConfig.addAlreadyPersonList(winners, prize, rounds, refillOfs)
        reconcilePrizeRounds(prize, allPersonList.value)
        prizeConfig.syncPrizeProgress(prize)
        const idMap: Record<string, string> = {}
        added.forEach((item) => {
            idMap[item.personId] = item.recordId
        })
        roundRecordIds.value = idMap
        roundCommitted.value = true
        const gapText = gaps.slice(0, winners.length).map(gap => `${gap.personUid}${gap.personName}（第${gap.roundIndex + 1}轮）`).join('、')
        appendLotteryLog({
            action: 'void-refill',
            prize: prize.name,
            count: winners.length,
            names: winners.map((p: IPersonConfig) => `${p.uid || ''}${p.name}`),
            detail: `作废名额补抽${winners.length}人，填补缺口：${gapText}；新名额归属原奖项原轮次`,
            source: '抽奖页',
        })
        return added
    }

    /**
     * @description: 开始抽奖，由横铺变换为球体（或其他图形）
     * @returns 随机抽取球数据
     */
    /// <IP_ADDRESS>description 进入抽奖准备状态
    async function enterLottery() {
        if (!canOperate.value) {
            return
        }

        if (!intervalTimer.value) {
            randomBallData()
        }
        canOperate.value = false
        await transform(targets.sphere, 1000)
        currentStatus.value = LotteryStatus.ready
        rollBall(0.1, 2000)
    }
    /**
     * 作废名额补抽：按勾选的缺口数量抽取人员，名额归属原奖项原轮次
     */
    function startVoidRefill() {
        const pending = pendingVoidGaps.value
        const selected = pending.filter(gap => voidGapSelection.value.includes(gap.recordId))
        if (!selected.length) {
            toast.open({
                message: '请先勾选需要补抽的作废名额',
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        // 一次只补同一奖项：跨奖项勾选时只保留第一个奖项
        const prizeId = selected[0].prizeId
        const samePrizeGaps = selected.filter(gap => gap.prizeId === prizeId)
        const prize = findPrizeById(prizeId)
        if (!prize) {
            toast.open({
                message: '作废名额所属奖项不存在，无法补抽',
                type: 'warning',
                position: 'top-right',
                duration: 6000,
            })
            return
        }
        personPool.value = buildPoolForPrize(prize)
        // 单次补抽人数不超过舞台单次上限，剩余缺口继续保留在「作废名额补抽」中
        const drawCount = Math.min(samePrizeGaps.length, SINGLE_TIME_MAX_PERSON_COUNT)
        if (personPool.value.length < drawCount) {
            toast.open({
                message: i18n.global.t('error.personNotEnough'),
                type: 'warning',
                position: 'top-right',
                duration: 10000,
            })
            return
        }
        luckyCount.value = drawCount
        luckyTargets.value = getRandomElements(personPool.value, luckyCount.value)
        luckyTargets.value.forEach((item) => {
            const index = personPool.value.findIndex(person => person.id === item.id)
            if (index > -1) {
                personPool.value.splice(index, 1)
            }
        })
        voidRefillTargets.value = samePrizeGaps.slice(0, luckyTargets.value.length)

        toast.open({
            message: `作废名额补抽：${prize.name} 本次${luckyTargets.value.length}个名额${samePrizeGaps.length > luckyTargets.value.length ? `（已选${samePrizeGaps.length}个，单次上限${SINGLE_TIME_MAX_PERSON_COUNT}，剩余继续补抽）` : ''}`,
            type: 'default',
            position: 'top-right',
            duration: 8000,
        })

        invalidSelectionIds.value = []
        roundRecordIds.value = {}
        roundCommitted.value = false
        playEffectMusic(globalConfigData.value.startMusic, 'start')
        currentStatus.value = LotteryStatus.running
        rollBall(10, 3000)
        if (definiteTime.value) {
            setTimeout(() => {
                if (currentStatus.value === LotteryStatus.running) {
                    stopLottery()
                }
            }, definiteTime.value * 1000)
        }
    }

    /**
     * @description 开始抽奖
     */
    function startLottery() {
        if (!canOperate.value) {
            return
        }
        // 作废名额补抽模式：抽的是勾选的作废缺口
        if (isVoidRefillMode.value) {
            startVoidRefill()
            return
        }
        // 验证是否已抽完全部奖项
        if (currentPrize.value.isUsed || !currentPrize.value) {
            toast.open({
                message: i18n.global.t('error.personIsAllDone'),
                type: 'warning',
                position: 'top-right',
                duration: 10000,
            })

            return
        }
        // 正常抽取只抽“正常未抽”名额，作废缺口交给「作废名额补抽」处理
        const summary = getPrizeRoundSummary(currentPrize.value, allPersonList.value)
        const normalRoundIndex = getNextNormalRoundIndex(currentPrize.value, allPersonList.value)
        if (normalRoundIndex < 0) {
            toast.open({
                message: '当前奖项已没有正常未抽名额，作废缺口请切换到「作废名额补抽」抽取',
                type: 'warning',
                position: 'top-right',
                duration: 8000,
            })

            return
        }
        const targetRound = summary.rounds[normalRoundIndex]
        const leftover = targetRound ? targetRound.normalRemaining : Math.max(0, Number(currentPrize.value.count) - Number(currentPrize.value.isUsedCount))
        personPool.value = buildPoolForPrize(currentPrize.value)
        // 验证抽奖人数是否还够
        if (personPool.value.length < leftover) {
            toast.open({
                message: i18n.global.t('error.personNotEnough'),
                type: 'warning',
                position: 'top-right',
                duration: 10000,
            })

            return
        }
        // 默认置为单次抽奖最大个数
        luckyCount.value = SINGLE_TIME_MAX_PERSON_COUNT
        luckyCount.value = leftover < luckyCount.value ? leftover : luckyCount.value
        luckyTargets.value = getRandomElements(personPool.value, luckyCount.value)
        luckyTargets.value.forEach((item) => {
            const index = personPool.value.findIndex(person => person.id === item.id)
            if (index > -1) {
                personPool.value.splice(index, 1)
            }
        })

        toast.open({
            // message: `现在抽取${currentPrize.value.name} ${leftover}人`,
            message: i18n.global.t('error.startDraw', { count: currentPrize.value.name, leftover }),
            type: 'default',
            position: 'top-right',
            duration: 8000,
        })

        // 开始时清空结果页作废勾选，并重置本轮入账标记
        invalidSelectionIds.value = []
        roundRecordIds.value = {}
        roundCommitted.value = false
        // 开始播放开始抽奖音乐（停止其他音乐，只播放一次）
        playEffectMusic(globalConfigData.value.startMusic, 'start')

        currentStatus.value = LotteryStatus.running
        rollBall(10, 3000)
        if (definiteTime.value) {
            setTimeout(() => {
                if (currentStatus.value === LotteryStatus.running) {
                    stopLottery()
                }
            }, definiteTime.value * 1000)
        }
    }
    /**
     * @description: 停止抽奖，抽出幸运人
     */
    async function stopLottery() {
        if (!canOperate.value || currentStatus.value !== LotteryStatus.running) {
            return
        }
        // 点击“抽取幸运儿”即正式计入中奖名单并落盘同步，后续“继续”只进入下一轮，不再重复记录
        canOperate.value = false
        // 播放结束抽奖音乐（停止其他音乐，只播放一次）
        playEffectMusic(globalConfigData.value.endMusic, 'end')
        invalidSelectionIds.value = []
        const winnersSnapshot = [...luckyTargets.value]
        if (!roundCommitted.value && winnersSnapshot.length > 0) {
            try {
                if (isVoidRefillMode.value && voidRefillTargets.value.length) {
                    await commitVoidRefill(winnersSnapshot, voidRefillTargets.value)
                }
                else {
                    await commitWinners(winnersSnapshot, 'win')
                }
                const saveRes = await flushSnapshotNow()
                if (!saveRes.ok) {
                    toast.open({
                        message: saveRes.message || '中奖名单同步失败，请检查本地服务',
                        type: 'warning',
                        position: 'top-right',
                        duration: 6000,
                    })
                }
            }
            catch (e: any) {
                canOperate.value = true
                toast.open({
                    message: e?.message || '中奖名单保存失败，请重试',
                    type: 'warning',
                    position: 'top-right',
                    duration: 6000,
                })
                return
            }
        }

        //   clearInterval(intervalTimer.value)
        //   intervalTimer.value = null
        rollBall(0, 1)

        const windowSize = { width: window.innerWidth, height: window.innerHeight }
        luckyTargets.value.forEach((person: IPersonConfig, index: number) => {
            const cardIndex = selectCard(luckyCardList.value, tableData.value.length, person.id)
            luckyCardList.value.push(cardIndex)
            const totalLuckyCount = luckyTargets.value.length
            const item = objects.value[cardIndex]
            const { xTable, yTable, scale } = useElementPosition(
                item,
                rowCount.value,
                totalLuckyCount,
                { width: cardSize.value.width, height: cardSize.value.height },
                windowSize,
                index,
            )
            new TWEEN.Tween(item.position)
                .to({
                    x: xTable,
                    y: yTable,
                    z: 1000,
                }, 1200)
                .easing(TWEEN.Easing.Exponential.InOut)
                .onStart(() => {
                    item.element = useElementStyle({
                        element: item.element,
                        person,
                        index: cardIndex,
                        patternList: patternList.value,
                        patternColor: patternColor.value,
                        cardColor: luckyColor.value,
                        cardSize: { width: cardSize.value.width, height: cardSize.value.height },
                        scale,
                        textSize: textSize.value,
                        mod: 'lucky',
                        display: getDisplayConfig(),
                    })
                })
                .start()
                .onComplete(() => {
                    canOperate.value = true
                    currentStatus.value = LotteryStatus.end
                })
            new TWEEN.Tween(item.rotation)
                .to({
                    x: 0,
                    y: 0,
                    z: 0,
                }, 900)
                .easing(TWEEN.Easing.Exponential.InOut)
                .start()
                .onComplete(() => {
                    confettiFire(index, CONFETTI_FIRE_MAX_COUNT)
                    resetCamera()
                })
        })
    }
    /**
     * @description: 继续,意味着这抽奖作数，计入数据库
     */
    async function continueLottery() {
        if (!canOperate.value) {
            return
        }
        // 兜底：若本轮尚未入账（例如旧状态），先记入中奖名单
        if (!roundCommitted.value && luckyTargets.value.length > 0) {
            if (isVoidRefillMode.value && voidRefillTargets.value.length) {
                await commitVoidRefill(luckyTargets.value, voidRefillTargets.value)
            }
            else {
                await commitWinners(luckyTargets.value, 'win')
            }
        }
        // 作废名额补抽完成后：仍有缺口则继续补抽，否则切回正常奖项
        if (isVoidRefillMode.value) {
            luckyCount.value = 0
            luckyTargets.value = []
            invalidSelectionIds.value = []
            roundRecordIds.value = {}
            roundCommitted.value = false
            voidRefillTargets.value = []
            await flushSnapshotNow()
            excludedIds.value = new Set()
            const remaining = pendingVoidGaps.value
            if (remaining.length) {
                const firstPrizeId = remaining[0].prizeId
                voidGapSelection.value = remaining.filter(gap => gap.prizeId === firstPrizeId).map(gap => gap.recordId)
                prizeConfig.setCurrentVoidRefill(remaining.length)
                await enterLottery()
                toast.open({
                    message: `仍有${remaining.length}个作废名额待补抽，可继续补抽或切换回正常奖项`,
                    type: 'default',
                    position: 'top-right',
                    duration: 6000,
                })
            }
            else {
                await switchToPrize()
            }
            return
        }
        // 当前奖项抽完时，此时才切换到下一个未完成奖项
        if (currentPrize.value?.isUsed) {
            prizeConfig.updatePrizeConfig(currentPrize.value)
        }
        luckyCount.value = 0
        luckyTargets.value = []
        invalidSelectionIds.value = []
        roundRecordIds.value = {}
        roundCommitted.value = false
        // 中奖结果和当前奖项推进落盘（本地服务模式）
        await flushSnapshotNow()
        excludedIds.value = new Set()
        await enterLottery()
    }
    /**
     * @description: 结果页作废指定名额并重抽；只作废勾选名额，未勾选名额保留，下次只抽取作废人数
     */
    async function quitLottery() {
        if (currentStatus.value === LotteryStatus.end) {
            if (!canOperate.value)
                return
            const selectedIds = new Set(invalidSelectionIds.value)
            const invalidList = luckyTargets.value.filter((p: IPersonConfig) => selectedIds.has(p.id))
            if (invalidList.length === 0) {
                toast.open({
                    message: '请先在右侧/左侧本轮名单中勾选要作废的名额',
                    type: 'warning',
                    position: 'top-right',
                    duration: 5000,
                })
                return
            }
            const keptList = luckyTargets.value.filter((p: IPersonConfig) => !selectedIds.has(p.id))
            const inRefillMode = isVoidRefillMode.value
            const targetPrizeId = inRefillMode
                ? String(voidRefillTargets.value[0]?.prizeId ?? '')
                : String(currentPrize.value.id)
            const targetPrize = inRefillMode ? findPrizeById(targetPrizeId) : currentPrize.value
            // 已写入的中奖记录不删除，改为写入作废标记并回退对应奖项进度
            const invalidResult = await personConfig.invalidateWinnerPrizes(invalidList.map((p: IPersonConfig) => ({
                personId: p.id,
                prizeId: targetPrizeId,
                recordId: roundRecordIds.value[String(p.id)],
            })), { switchCurrentPrize: !inRefillMode })
            if (invalidResult.invalidated.length === 0) {
                toast.open({
                    message: '所选名额已作废，请重新勾选其他有效名额',
                    type: 'warning',
                    position: 'top-right',
                    duration: 5000,
                })
                return
            }
            // 操作留痕：记录作废了哪些名额、保留了多少
            appendLotteryLog({
                action: 'invalidate',
                prize: targetPrize?.name || '',
                count: invalidResult.invalidated.length,
                names: invalidList.map((p: IPersonConfig) => `${p.uid || ''}${p.name}`),
                detail: `作废${invalidResult.invalidated.length}个名额（保留作废标记），保留${keptList.length}个有效中奖名额；作废名额进入「作废名额补抽」等待补抽`,
                source: '抽奖页',
            })
            // 作废人员本轮不再参与当前奖项重抽
            const nextExcluded = new Set(excludedIds.value)
            invalidList.forEach((p: IPersonConfig) => {
                nextExcluded.add(p.id)
                if (p.uuid)
                    nextExcluded.add(p.uuid)
            })
            excludedIds.value = nextExcluded
            stopEffectMusic()
            luckyTargets.value = []
            luckyCount.value = 0
            invalidSelectionIds.value = []
            roundRecordIds.value = {}
            roundCommitted.value = false
            voidRefillTargets.value = []
            await flushSnapshotNow()
            if (inRefillMode) {
                const remaining = pendingVoidGaps.value
                const firstPrizeId = remaining[0]?.prizeId || ''
                voidGapSelection.value = remaining.filter(gap => gap.prizeId === firstPrizeId).map(gap => gap.recordId)
                prizeConfig.setCurrentVoidRefill(remaining.length)
            }
            await enterLottery()
            toast.open({
                message: `已作废${invalidResult.invalidated.length}个名额并保留作废标记，保留${keptList.length}个中奖名额；作废名额已累计到「作废名额补抽」，可随时切换过去补抽`,
                type: 'success',
                position: 'top-right',
                duration: 8000,
            })
            return
        }
        // 非结果状态：直接回到准备状态
        stopEffectMusic()
        await enterLottery()
    }

    /** 重置单个奖项的已抽进度 */
    function resetPrizeProgress(prize: any) {
        if (!prize)
            return
        prize.isUsedCount = 0
        prize.isUsed = false
        if (prize.separateCount && Array.isArray(prize.separateCount.countList)) {
            prize.separateCount.countList.forEach((round: any) => {
                round.isUsedCount = 0
            })
        }
    }

    function resetStageState() {
        stopEffectMusic()
        luckyTargets.value = []
        luckyCount.value = 0
        invalidSelectionIds.value = []
        excludedIds.value = new Set()
        roundRecordIds.value = {}
        roundCommitted.value = false
        voidRefillTargets.value = []
    }

    async function rebuildAfterReset() {
        currentStatus.value = LotteryStatus.init
        rebuildScene()
        await enterLottery()
    }

    /**
     * 管理员密码校验后重启抽奖：
     * round = 重启本轮抽奖（本轮名额全部作废并重抽）
     * prize = 重启本奖项（清除本奖项全部中奖记录并重置进度）
     * all = 重启全部抽奖（清除全部中奖记录并重置所有奖项进度）
     */
    async function restartLottery(type: 'round' | 'prize' | 'all', password: string, targetPrizeId?: string): Promise<{ ok: boolean, message?: string }> {
        if (currentStatus.value === LotteryStatus.running) {
            return { ok: false, message: '抽奖进行中，请先停止抽奖后再操作' }
        }
        if (type === 'round' && (currentStatus.value !== LotteryStatus.end || luckyTargets.value.length === 0)) {
            return { ok: false, message: '当前没有可重启的本轮中奖名单' }
        }
        const auth = await verifyAdminPasswordForAction(password)
        if (!auth.ok) {
            return { ok: false, message: auth.message || '管理员密码错误' }
        }
        try {
            let successMessage = ''
            if (type === 'round') {
                const invalidList = [...luckyTargets.value]
                const inRefillMode = isVoidRefillMode.value
                const prizeId = inRefillMode
                    ? String(voidRefillTargets.value[0]?.prizeId ?? '')
                    : String(currentPrize.value.id)
                const targetPrize = inRefillMode ? findPrizeById(prizeId) : currentPrize.value
                // 本轮已入账的名额全部写入作废标记并回退奖项进度，记录保留不删除
                const invalidResult = await personConfig.invalidateWinnerPrizes(invalidList.map((p: IPersonConfig) => ({
                    personId: p.id,
                    prizeId,
                    recordId: roundRecordIds.value[String(p.id)],
                })), { switchCurrentPrize: !inRefillMode })
                const invalidCount = invalidResult.invalidated.length
                appendLotteryLog({
                    action: 'restart-round',
                    prize: targetPrize?.name || '',
                    count: invalidCount,
                    names: invalidList.map((p: IPersonConfig) => `${p.uid || ''}${p.name}`),
                    detail: `管理员验证后重启本轮抽奖，本轮${invalidCount}个名额全部作废并保留作废标记，作废名额进入「作废名额补抽」`,
                    source: '抽奖页',
                })
                const nextExcluded = new Set(excludedIds.value)
                invalidList.forEach((p: IPersonConfig) => {
                    nextExcluded.add(p.id)
                    if (p.uuid)
                        nextExcluded.add(p.uuid)
                })
                excludedIds.value = nextExcluded
                resetStageStateKeepExcluded()
                successMessage = `已重启本轮抽奖，本轮${invalidCount}个名额已全部作废`
            }
            else if (type === 'prize') {
                const officialList = prizeConfig.prizeConfig.prizeList || []
                const tempPrize = prizeConfig.prizeConfig.temporaryPrize
                let targetPrize: IPrizeConfig | undefined = officialList.find((p: IPrizeConfig) => String(p.id) === String(targetPrizeId))
                let isTemporary = false
                if (!targetPrize && tempPrize && tempPrize.isShow && String(tempPrize.id) === String(targetPrizeId)) {
                    targetPrize = tempPrize
                    isTemporary = true
                }
                if (!targetPrize) {
                    return { ok: false, message: '请选择需要重启的奖项' }
                }
                const prizeId = targetPrize.id
                const prizeName = targetPrize.name
                const { removed } = await personConfig.resetWinnersByPrize(prizeId, prizeName)
                const currentIsTarget = String(currentPrize.value?.id) === String(prizeId)
                if (isTemporary) {
                    prizeConfig.resetTemporaryPrize()
                    if (currentIsTarget || String(currentPrize.value?.id) === '') {
                        const firstPrize = prizeConfig.prizeConfig.prizeList[0]
                        if (firstPrize)
                            prizeConfig.setCurrentPrize(firstPrize)
                    }
                }
                else {
                    resetPrizeProgress(targetPrize)
                    reconcilePrizeRounds(targetPrize, allPersonList.value || [])
                    prizeConfig.updatePrizeConfig(targetPrize)
                    if (currentIsTarget || currentPrize.value?.isUsed) {
                        prizeConfig.setCurrentPrize(targetPrize)
                    }
                }
                appendLotteryLog({
                    action: 'restart-prize',
                    prize: prizeName,
                    count: removed,
                    names: [],
                    detail: `管理员验证后重启指定奖项“${prizeName}”，清除该奖项${removed}条中奖记录并重置抽取进度`,
                    source: '抽奖页',
                })
                resetStageState()
                successMessage = `已重启“${prizeName}”抽奖，清除${removed}条中奖记录`
            }
            else {
                const { total } = await personConfig.clearAllWinners()
                prizeConfig.prizeConfig.prizeList.forEach((prize: IPrizeConfig) => {
                    resetPrizeProgress(prize)
                    reconcilePrizeRounds(prize, allPersonList.value || [])
                })
                prizeConfig.resetTemporaryPrize()
                const firstPrize = prizeConfig.prizeConfig.prizeList[0]
                if (firstPrize)
                    prizeConfig.setCurrentPrize(firstPrize)
                appendLotteryLog({
                    action: 'restart-all',
                    prize: '全部奖项',
                    count: total,
                    names: [],
                    detail: `管理员验证后重启全部抽奖，清除全部${total}条中奖记录并重置所有奖项进度`,
                    source: '抽奖页',
                })
                resetStageState()
                successMessage = `已重启全部抽奖，清除${total}条中奖记录并重置所有奖项`
            }
            const saveRes = await flushSnapshotNow(auth.authHeader)
            if (!saveRes.ok) {
                return { ok: false, message: saveRes.message || '重置数据保存失败，请重试' }
            }
            await rebuildAfterReset()
            toast.open({
                message: successMessage,
                type: 'success',
                position: 'top-right',
                duration: 6000,
            })
            return { ok: true, message: successMessage }
        }
        catch (e: any) {
            return { ok: false, message: e?.message || '重启抽奖失败' }
        }
        finally {
            await revokeActionAuthHeader(auth.authHeader)
        }
    }

    function resetStageStateKeepExcluded() {
        stopEffectMusic()
        luckyTargets.value = []
        luckyCount.value = 0
        invalidSelectionIds.value = []
        roundRecordIds.value = {}
        roundCommitted.value = false
    }

    /**
     * @description: 随机替换卡片中的数据（不改变原有的值，只是显示）
     * @param {string} mod 模式
     */
    function randomBallData(mod: 'default' | 'lucky' | 'sphere' = 'default') {
        if (intervalTimer.value) {
            clearInterval(intervalTimer.value)
            intervalTimer.value = null
        }
        // 两秒执行一次
        intervalTimer.value = setInterval(() => {
            const pool = ballPool.value
            if (!pool.length || !tableData.value.length) {
                return
            }
            // 产生随机数数组
            const indexLength = 4
            const cardRandomIndexArr: number[] = []
            const personRandomIndexArr: number[] = []
            for (let i = 0; i < indexLength; i++) {
                // 解决随机元素概率过于不均等问题
                const randomCardIndex = Math.floor(Math.random() * tableData.value.length)
                const randomPersonIndex = Math.floor(Math.random() * pool.length)
                if (luckyCardList.value.includes(randomCardIndex)) {
                    continue
                }
                cardRandomIndexArr.push(randomCardIndex)
                personRandomIndexArr.push(randomPersonIndex)
            }
            for (let i = 0; i < cardRandomIndexArr.length; i++) {
                if (!objects.value[cardRandomIndexArr[i]]) {
                    continue
                }
                objects.value[cardRandomIndexArr[i]].element = useElementStyle({
                    element: objects.value[cardRandomIndexArr[i]].element,
                    person: pool[personRandomIndexArr[i]],
                    index: cardRandomIndexArr[i],
                    patternList: patternList.value,
                    patternColor: patternColor.value,
                    cardColor: cardColor.value,
                    cardSize: { width: cardSize.value.width, height: cardSize.value.height },
                    textSize: textSize.value,
                    scale: 1,
                    mod,
                    type: 'change',
                    display: getDisplayConfig(),
                })
            }
        }, 200)
    }
    /**
     * @description: 键盘监听，快捷键操作
     */
    function listenKeyboard(e: any) {
        if ((e.keyCode !== 32 || e.keyCode !== 27) && !canOperate.value) {
            return
        }
        if (e.keyCode === 27 && currentStatus.value === LotteryStatus.running) {
            quitLottery()
        }
        if (e.keyCode !== 32) {
            return
        }
        switch (currentStatus.value) {
            case LotteryStatus.init:
                enterLottery()
                break
            case LotteryStatus.ready:
                startLottery()
                break
            case LotteryStatus.running:
                stopLottery()
                break
            case LotteryStatus.end:
                continueLottery()
                break
            default:
                break
        }
    }
    /**
     * @description: 清理资源，避免内存溢出
     */
    function cleanup() {
        // 停止所有Tween动画
        TWEEN.removeAll()

        // 清理动画循环
        if ((window as any).cancelAnimationFrame) {
            (window as any).cancelAnimationFrame(animationFrameId.value)
        }
        clearInterval(intervalTimer.value)
        intervalTimer.value = null

        // 停止抽奖音效
        stopEffectMusic()

        if (scene.value) {
            scene.value.traverse((object: Object3D) => {
                if ((object as any).material) {
                    if (Array.isArray((object as any).material)) {
                        (object as any).material.forEach((material: Material) => {
                            material.dispose()
                        })
                    }
                    else {
                        (object as any).material.dispose()
                    }
                }
                if ((object as any).geometry) {
                    (object as any).geometry.dispose()
                }
                if ((object as any).texture) {
                    (object as any).texture.dispose()
                }
            })
            scene.value.clear()
        }

        if (objects.value) {
            objects.value.forEach((object) => {
                if (object.element) {
                    object.element.remove()
                }
            })
            objects.value = []
        }

        if (controls.value) {
            controls.value.removeEventListener('change')
            controls.value.dispose()
        }
        //   移除所有事件监听
        window.removeEventListener('resize', onWindowResize)
        scene.value = null
        camera.value = null
        renderer.value = null
        controls.value = null
    }
    /**
     * @description: 设置默认人员列表
     */
    function setDefaultPersonList() {
        personConfig.setDefaultPersonList()
        // 刷新页面
        window.location.reload()
    }
    const init = () => {
        const startTime = Date.now()
        const maxWaitTime = 2000 // 2秒

        const checkAndInit = () => {
            // 如果人员列表有数据或者等待时间超过2秒，则执行初始化
            if (allPersonList.value.length > 0 || (Date.now() - startTime) >= maxWaitTime) {
                console.log('初始化完成')
                tableData.value = initTableData({ allPersonList: ballPool.value, rowCount: rowCount.value })
                initThreeJs()
                animation()
                containerRef.value!.style.color = `${textColor}`
                randomBallData()
                window.addEventListener('keydown', listenKeyboard)
                isInitialDone.value = true
                // 加载提示消失后标题高度会变化，重新计算一次舞台区域
                nextTick(() => {
                    applyStageLayout()
                    setTimeout(applyStageLayout, 300)
                })
            }
            else {
                console.log('等待人员列表数据...')
                // 继续等待
                setTimeout(checkAndInit, 100) // 每100毫秒检查一次
            }
        }

        checkAndInit()
    }
    /** 配置（分区筛选、显示开关、颜色等）变化后重建场景 */
    function rebuildScene() {
        if (!isInitialDone.value || !containerRef.value) {
            return
        }
        if (currentStatus.value === LotteryStatus.running || currentStatus.value === LotteryStatus.end) {
            return
        }
        canOperate.value = false
        try {
            cleanup()
        }
        catch (e) {
            console.warn('清理场景失败', e)
        }
        containerRef.value.innerHTML = ''
        currentStatus.value = LotteryStatus.init
        tableData.value = initTableData({ allPersonList: ballPool.value, rowCount: rowCount.value })
        initThreeJs()
        animation()
        randomBallData()
        canOperate.value = true
    }
    watch(() => currentPrize.value?.id, () => {
        excludedIds.value = new Set()
    })
    watch(
        () => [
            JSON.stringify(globalConfigData.value.zoneFilter || []),
            globalConfigData.value.showWinnerInPool,
            globalConfigData.value.rowCount,
            globalConfigData.value.poolShowAvatar,
            globalConfigData.value.poolShowUid,
            globalConfigData.value.poolShowName,
            globalConfigData.value.poolShowDept,
            globalConfigData.value.poolShowIdentity,
            globalConfigData.value.poolShowZone,
            cardColor.value,
            patternColor.value,
            JSON.stringify(patternList.value),
            textSize.value,
            JSON.stringify(cardSize.value),
        ].join('|'),
        () => {
            rebuildScene()
        },
    )
    // ---------------------------------------------------------------- 手机遥控
    const seenMobileCommandIds = new Set<string>()
    let mobileStatusTimer: any = null

    function reportStatus(notice = '') {
        const prize: any = currentPrize.value || {}
        const usedCount = Number(prize.isUsedCount) || 0
        const count = Number(prize.count) || 0
        const allDone = !!prize.isUsed || (count > 0 && usedCount >= count)
        const statusTextMap: Record<number, 'init' | 'ready' | 'running' | 'end'> = {
            0: 'init',
            1: 'ready',
            2: 'running',
            3: 'end',
        }
        reportMobileStatus({
            clientId: getSyncClientId(),
            status: statusTextMap[Number(currentStatus.value)] || 'init',
            prizeName: prize.name || '',
            usedCount,
            count,
            canOperate: canOperate.value,
            ready: isInitialDone.value,
            allDone,
            notice,
        })
    }

    async function handleMobileCommand(command: any) {
        if (!command || command.targetClientId !== getSyncClientId()) {
            return
        }
        const cmdId = String(command.id || '')
        if (cmdId) {
            if (seenMobileCommandIds.has(cmdId)) {
                return
            }
            seenMobileCommandIds.add(cmdId)
            if (seenMobileCommandIds.size > 200) {
                const first = seenMobileCommandIds.values().next().value
                if (first) {
                    seenMobileCommandIds.delete(first)
                }
            }
        }
        const action = String(command.action || '')
        let notice = ''
        try {
            if (!isInitialDone.value) {
                notice = '抽奖页正在初始化，请稍候再试'
                return
            }
            if (!canOperate.value) {
                notice = '抽奖页正在处理上一步，请稍候'
                return
            }
            if (action === 'start') {
                if (currentStatus.value === LotteryStatus.init) {
                    await enterLottery()
                }
                if (currentStatus.value === LotteryStatus.ready && canOperate.value) {
                    startLottery()
                    const statusAfterStart = Number(currentStatus.value) as LotteryStatus
                    if (statusAfterStart !== LotteryStatus.running) {
                        notice = '无法开始抽奖，请查看抽奖页提示（可能人数不足或奖项已抽完）'
                    }
                }
                else {
                    notice = '当前状态不能点击开始'
                }
            }
            else if (action === 'draw') {
                if (currentStatus.value === LotteryStatus.running && canOperate.value) {
                    stopLottery()
                }
                else {
                    notice = '当前还没有开始抽取，请先点击开始'
                }
            }
            else if (action === 'continue') {
                if (currentStatus.value === LotteryStatus.end && canOperate.value) {
                    await continueLottery()
                }
                else {
                    notice = '当前还没有抽出幸运儿'
                }
            }
            else {
                notice = '无效的操作指令'
            }
        }
        catch (e: any) {
            notice = e?.message || '执行失败，请查看抽奖页'
        }
        finally {
            reportStatus(notice)
        }
    }

    watch(
        [
            currentStatus,
            canOperate,
            isInitialDone,
            () => currentPrize.value?.id,
            () => currentPrize.value?.name,
            () => currentPrize.value?.isUsedCount,
            () => currentPrize.value?.count,
            () => currentPrize.value?.isUsed,
        ],
        () => { reportStatus() },
    )

    onMounted(() => {
        init()
        setMobileCommandHandler(handleMobileCommand)
        reportStatus()
        mobileStatusTimer = setInterval(() => { reportStatus() }, 1500)
    })
    onUnmounted(() => {
        clearMobileCommandHandler(handleMobileCommand)
        if (mobileStatusTimer) {
            clearInterval(mobileStatusTimer)
            mobileStatusTimer = null
        }
        nextTick(() => {
            cleanup()
        })
        clearInterval(intervalTimer.value)
        intervalTimer.value = null
        window.removeEventListener('keydown', listenKeyboard)
    })

    return {
        setDefaultPersonList,
        startLottery,
        continueLottery,
        quitLottery,
        restartLottery,
        containerRef,
        stopLottery,
        enterLottery,
        tableData,
        currentStatus,
        isInitialDone,
        titleFont,
        titleFontSyncGlobal,
        luckyTargets,
        invalidSelectionIds,
        toggleInvalidSelection,
        selectAllInvalidSelection,
        clearInvalidSelection,
        isVoidRefillMode,
        pendingVoidGaps,
        voidGapSelection,
        toggleVoidGap,
        selectAllVoidGaps,
        clearVoidGaps,
        switchToVoidRefill,
        switchToPrize,
        selectPrizeFromList,
    }
}
