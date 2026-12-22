import type { IImage, IMusic } from '@/types/storeType'
import { defineStore } from 'pinia'
import i18n, { browserLanguage } from '@/locales/i18n'
import { defaultImageList, defaultMusicList, defaultPatternList } from './data'

const DEFAULT_BG_COLOR = '#8E1B1B'

/** 默认 LOGO：static/images 下的 Tech_T_white.png */
export const DEFAULT_LOGO: IImage = {
    id: 'default-logo',
    name: 'Tech_T_white.png',
    url: '/lottery/static/images/Tech_T_white.png',
}

export const useGlobalConfig = defineStore('global', {
    state() {
        return {
            globalConfig: {
                rowCount: 17,
                isSHowPrizeList: true,
                isShowAvatar: false,
                topTitle: i18n.global.t('data.defaultTitle'),
                subTitle: '',
                language: browserLanguage as string,
                definiteTime: null as number | null,
                winMusic: false,
                // —— 标题样式 ——
                titleSize: 48,
                titleColor: '#FFD54F',
                subTitleSize: 24,
                subTitleColor: '#FFF3E0',
                // —— LOGO ——
                logo: { ...DEFAULT_LOGO } as IImage,
                logoDefaultVersion: 1,
                logoPosition: 'top-left' as 'top-left' | 'top-right' | 'top-center',
                logoPositionVersion: 2,
                logoShape: 'circle' as 'circle' | 'original',
                logoShapeVersion: 1,
                logoSize: 96,
                // —— 背景 ——
                backgroundColor: DEFAULT_BG_COLOR,
                backgroundImage: { id: '', name: '', url: '' } as IImage,
                // —— 抽奖名单显示开关（默认只显示姓名和编号） ——
                poolShowAvatar: false,
                poolShowUid: true,
                poolShowName: true,
                poolShowDept: false,
                poolShowIdentity: false,
                poolShowZone: false,
                showWinnerInPool: false,
                zoneFilter: [] as string[],
                // —— 中奖名单显示开关 ——
                winnersShowAvatar: false,
                theme: {
                    name: 'dracula',
                    detail: { primary: '#D32F2F' },
                    cardColor: '#C62828',
                    cardWidth: 140,
                    cardHeight: 200,
                    textColor: '#00000000',
                    luckyCardColor: '#FFB300',
                    textSize: 30,
                    patternColor: '#FFD54F',
                    patternList: defaultPatternList as number[],
                    background: {}, // 背景颜色或图片（旧字段，保留兼容）
                    font: '微软雅黑',
                    titleFont: '微软雅黑',
                    titleFontSyncGlobal: true,
                },
                musicList: defaultMusicList as IMusic[],
                // —— 抽奖音乐（来自 static/Music 目录） ——
                startMusic: {
                    id: 'Start/worldcup.mp3',
                    name: 'worldcup.mp3',
                    url: '/lottery/static/Music/Start/worldcup.mp3',
                } as IMusic,
                endMusic: {
                    id: 'end/dong.mp3',
                    name: 'dong.mp3',
                    url: '/lottery/static/Music/end/dong.mp3',
                } as IMusic,
                bgMusic: {
                    id: '背景音乐1.mp3',
                    name: '背景音乐1.mp3',
                    url: `/lottery/static/Music/${encodeURIComponent('背景音乐1.mp3')}`,
                } as IMusic,
                imageList: defaultImageList as IImage[],
            },
            currentMusic: {
                item: defaultMusicList[0] as IMusic,
                paused: true,
            },
        }
    },
    getters: {
        getGlobalConfig(state) {
            return state.globalConfig
        },
        getTopTitle(state) {
            return state.globalConfig.topTitle
        },
        getRowCount(state) {
            return state.globalConfig.rowCount
        },
        getTheme(state) {
            return state.globalConfig.theme
        },
        getCardColor(state) {
            return state.globalConfig.theme.cardColor
        },
        getLuckyColor(state) {
            return state.globalConfig.theme.luckyCardColor
        },
        getTextColor(state) {
            return state.globalConfig.theme.textColor
        },
        getCardSize(state) {
            return {
                width: state.globalConfig.theme.cardWidth,
                height: state.globalConfig.theme.cardHeight,
            }
        },
        getTextSize(state) {
            return state.globalConfig.theme.textSize
        },
        getPatterColor(state) {
            return state.globalConfig.theme.patternColor
        },
        getPatternList(state) {
            return state.globalConfig.theme.patternList
        },
        getMusicList(state) {
            return state.globalConfig.musicList
        },
        getCurrentMusic(state) {
            return state.currentMusic
        },
        getImageList(state) {
            return state.globalConfig.imageList
        },
        getIsShowPrizeList(state) {
            return state.globalConfig.isSHowPrizeList
        },
        getLanguage(state) {
            return state.globalConfig.language
        },
        getBackground(state) {
            return state.globalConfig.theme.background
        },
        getFont(state) {
            return state.globalConfig.theme.font
        },
        getTitleFont(state) {
            return state.globalConfig.theme.titleFont
        },
        getTitleFontSyncGlobal(state) {
            return state.globalConfig.theme.titleFontSyncGlobal
        },
        getIsShowAvatar(state) {
            return state.globalConfig.isShowAvatar
        },
        getDefiniteTime(state) {
            return state.globalConfig.definiteTime
        },
        getWinMusic(state) {
            return state.globalConfig.winMusic
        },
    },
    actions: {
        setGlobalConfig(data: any) {
            const merged = { ...this.globalConfig, ...data }
            this.globalConfig = merged
            this.ensureGlobalConfigDefaults()
        },
        // 原样恢复界面配置草稿基线（不触发默认值迁移）
        restoreGlobalConfig(snapshot: any) {
            if (!snapshot || typeof snapshot !== 'object') {
                return
            }
            this.globalConfig = JSON.parse(JSON.stringify(snapshot))
        },
        ensureGlobalConfigDefaults() {
            const defaults = {
                startMusic: {
                    id: 'Start/worldcup.mp3',
                    name: 'worldcup.mp3',
                    url: '/lottery/static/Music/Start/worldcup.mp3',
                } as IMusic,
                endMusic: {
                    id: 'end/dong.mp3',
                    name: 'dong.mp3',
                    url: '/lottery/static/Music/end/dong.mp3',
                } as IMusic,
                bgMusic: {
                    id: '背景音乐1.mp3',
                    name: '背景音乐1.mp3',
                    url: `/lottery/static/Music/${encodeURIComponent('背景音乐1.mp3')}`,
                } as IMusic,
            }
            const cfg = this.globalConfig as any
            let changed = false
            if (!cfg.startMusic || !cfg.startMusic.url) {
                cfg.startMusic = defaults.startMusic
                changed = true
            }
            if (!cfg.endMusic || !cfg.endMusic.url || String(cfg.endMusic.url).includes('/Music/end/dong.wav')) {
                cfg.endMusic = defaults.endMusic
                changed = true
            }
            if (!cfg.bgMusic || !cfg.bgMusic.url) {
                cfg.bgMusic = defaults.bgMusic
                changed = true
            }
            // 旧数据迁移：默认使用 static/images/Tech_T_white.png 作为 LOGO；后台仍可手动更换或选择不使用
            if (!cfg.logoDefaultVersion) {
                if (!cfg.logo || !cfg.logo.url) {
                    cfg.logo = { ...DEFAULT_LOGO }
                }
                if (!Array.isArray(cfg.imageList)) {
                    cfg.imageList = []
                }
                if (!cfg.imageList.some((item: any) => item && item.id === DEFAULT_LOGO.id)) {
                    cfg.imageList.unshift({ ...DEFAULT_LOGO })
                }
                cfg.logoDefaultVersion = 1
                changed = true
            }
            // 旧数据迁移：LOGO 首次统一改为默认左上角，之后仍允许后台手动调整
            if (!cfg.logoPositionVersion || Number(cfg.logoPositionVersion) < 2) {
                cfg.logoPosition = 'top-left'
                cfg.logoPositionVersion = 2
                changed = true
            }
            // 旧数据迁移：LOGO 默认圆形裁切，后台仍可手动切换为原始形状
            if (!cfg.logoShape || !cfg.logoShapeVersion || Number(cfg.logoShapeVersion) < 1) {
                cfg.logoShape = 'circle'
                cfg.logoShapeVersion = 1
                changed = true
            }
            if (changed) {
                this.globalConfig = { ...this.globalConfig }
            }
        },
        setStartMusic(music: IMusic) {
            this.globalConfig.startMusic = music
        },
        setEndMusic(music: IMusic) {
            this.globalConfig.endMusic = music
        },
        setBgMusic(music: IMusic) {
            this.globalConfig.bgMusic = music
        },
        setRowCount(rowCount: number) {
            this.globalConfig.rowCount = rowCount
        },
        setTopTitle(topTitle: string) {
            this.globalConfig.topTitle = topTitle
        },
        setTheme(theme: any) {
            const { name } = theme
            this.globalConfig.theme.name = name
        },
        setCardColor(cardColor: string) {
            this.globalConfig.theme.cardColor = cardColor
        },
        setLuckyCardColor(luckyCardColor: string) {
            this.globalConfig.theme.luckyCardColor = luckyCardColor
        },
        setTextColor(textColor: string) {
            this.globalConfig.theme.textColor = textColor
        },
        setCardSize(cardSize: { width: number, height: number }) {
            this.globalConfig.theme.cardWidth = cardSize.width
            this.globalConfig.theme.cardHeight = cardSize.height
        },
        setTextSize(textSize: number) {
            this.globalConfig.theme.textSize = textSize
        },
        setPatterColor(patterColor: string) {
            this.globalConfig.theme.patternColor = patterColor
        },
        setPatternList(patternList: number[]) {
            this.globalConfig.theme.patternList = patternList
        },
        resetPatternList() {
            this.globalConfig.theme.patternList = [...defaultPatternList]
        },
        addMusic(music: IMusic) {
            for (let i = 0; i < this.globalConfig.musicList.length; i++) {
                if (this.globalConfig.musicList[i].name === music.name) {
                    return
                }
            }
            this.globalConfig.musicList.push(music)
        },
        removeMusic(musicId: string) {
            for (let i = 0; i < this.globalConfig.musicList.length; i++) {
                if (this.globalConfig.musicList[i].id === musicId) {
                    this.globalConfig.musicList.splice(i, 1)
                    break
                }
            }
        },
        setCurrentMusic(musicItem: IMusic, paused: boolean = true) {
            this.currentMusic = {
                item: musicItem,
                paused,
            }
        },
        resetMusicList() {
            this.globalConfig.musicList = JSON.parse(JSON.stringify(defaultMusicList)) as IMusic[]
        },
        clearMusicList() {
            this.globalConfig.musicList = [] as IMusic[]
        },
        addImage(image: IImage) {
            for (let i = 0; i < this.globalConfig.imageList.length; i++) {
                if (this.globalConfig.imageList[i].name === image.name) {
                    return
                }
            }
            this.globalConfig.imageList.push(image)
        },
        removeImage(imageId: string) {
            for (let i = 0; i < this.globalConfig.imageList.length; i++) {
                if (this.globalConfig.imageList[i].id === imageId) {
                    this.globalConfig.imageList.splice(i, 1)
                    break
                }
            }
        },
        resetImageList() {
            this.globalConfig.imageList = defaultImageList as IImage[]
        },
        clearImageList() {
            this.globalConfig.imageList = [] as IImage[]
        },
        setIsShowPrizeList(isShowPrizeList: boolean) {
            this.globalConfig.isSHowPrizeList = isShowPrizeList
        },
        setLanguage(language: string) {
            this.globalConfig.language = language
            i18n.global.locale.value = 'zhCn' as any
        },
        setBackground(background: any) {
            this.globalConfig.theme.background = background
        },
        setFont(font: any) {
            this.globalConfig.theme.font = font
        },
        setTitleFont(titleFont: any) {
            this.globalConfig.theme.titleFont = titleFont
        },
        setTitleFontSyncGlobal(titleFontSyncGlobal: boolean) {
            this.globalConfig.theme.titleFontSyncGlobal = titleFontSyncGlobal
        },
        setIsShowAvatar(isShowAvatar: boolean) {
            this.globalConfig.isShowAvatar = isShowAvatar
            this.globalConfig.poolShowAvatar = isShowAvatar
        },
        setDefiniteTime(definiteTime: number | null) {
            this.globalConfig.definiteTime = definiteTime
        },
        setIsPlayWinMusic(winMusic: boolean) {
            this.globalConfig.winMusic = winMusic
        },
        reset() {
            this.$reset()
            this.globalConfig.backgroundColor = DEFAULT_BG_COLOR
        },
    },
    persist: {
        enabled: true,
        strategies: [
            {
                storage: localStorage,
                key: 'globalConfig',
                paths: ['globalConfig'],
            },
        ],
    },
})