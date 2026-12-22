import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import Layout from '@/layout/index.vue'
import i18n from '@/locales/i18n'
import Home from '@/views/Home/index.vue'
import { isAuthenticated, logout, validateServerSession } from '@/utils/auth'
import { getBackendMode } from '@/utils/backendMode'

export const configRoutes = {
    path: '/lottery/config',
    name: 'Config',
    component: () => import('@/views/Config/index.vue'),
    children: [
        {
            path: '',
            name: 'ConfigIndex',
            redirect: '/lottery/config/person',
        },
        {
            path: '/lottery/config/person',
            name: 'PersonConfig',
            component: () => import('@/views/Config/Person/index.vue'),
            meta: {
                title: '人员与分区',
                icon: 'person',
            },
            children: [
                {
                    path: '',
                    name: 'PersonConfigIndex',
                    redirect: '/lottery/config/person/all',
                },
                {
                    path: '/lottery/config/person/all',
                    name: 'AllPersonConfig',
                    component: () => import('@/views/Config/Person/PersonAll/index.vue'),
                    meta: {
                        title: '抽奖名单',
                        icon: 'all',
                    },
                },
                {
                    path: '/lottery/config/person/already',
                    name: 'AlreadyPerson',
                    component: () => import('@/views/Config/Person/PersonAlready/index.vue'),
                    meta: {
                        title: '中奖名单',
                        icon: 'already',
                    },
                },
                {
                    path: '/lottery/config/person/zone',
                    name: 'ZoneConfig',
                    component: () => import('@/views/Config/Person/ZoneSetting.vue'),
                    meta: {
                        title: '分区显示',
                        icon: 'zone',
                    },
                },
            ],
        },
        {
            path: '/lottery/config/prize',
            name: 'PrizeConfig',
            component: () => import('@/views/Config/Prize/PrizeConfig.vue'),
            meta: {
                title: '奖项配置',
                icon: 'prize',
            },
        },
        {
            path: '/lottery/config/global',
            name: 'GlobalConfig',
            redirect: '/lottery/config/global/face',
            meta: {
                title: '界面配置',
                icon: 'global',
            },
            children: [
                {
                    path: '/lottery/config/global/face',
                    name: 'FaceConfig',
                    component: () => import('@/views/Config/Global/FaceConfig/index.vue'),
                    meta: {
                        title: '界面与标题',
                        icon: 'face',
                    },
                },
                {
                    path: '/lottery/config/global/image',
                    name: 'ImageConfig',
                    component: () => import('@/views/Config/Global/ImageConfig/index.vue'),
                    meta: {
                        title: '图片管理',
                        icon: 'image',
                    },
                },
                {
                    path: '/lottery/config/global/music',
                    name: 'MusicConfig',
                    component: () => import('@/views/Config/Global/MusicConfig/index.vue'),
                    meta: {
                        title: '音乐管理',
                        icon: 'music',
                    },
                },
            ],
        },
        {
            path: '/lottery/config/data',
            name: 'DataServer',
            component: () => import('@/views/Config/DataServer/index.vue'),
            meta: {
                title: '数据与备份',
                icon: 'data',
            },
        },
        {
            path: '/lottery/config/security',
            name: 'Security',
            component: () => import('@/views/Config/Security/index.vue'),
            meta: {
                title: '密码与安全',
                icon: 'security',
            },
        },
        {
            path: '/lottery/config/readme',
            name: 'Readme',
            component: () => import('@/views/Config/Readme/index.vue'),
            meta: {
                title: '使用说明',
                icon: 'readme',
            },
        },
    ],
}
const routes = [
    {
        path: '/',
        redirect: '/lottery/home',
    },
    {
        path: '/lottery',
        component: Layout,
        redirect: '/lottery/home',
        children: [
            {
                path: '/lottery/home',
                name: 'Home',
                component: Home,
            },
            {
                path: '/lottery/winners',
                name: 'Winners',
                component: () => import('@/views/Winners/index.vue'),
            },
            {
                path: '/lottery/demo',
                name: 'Demo',
                component: () => import('@/views/Demo/index.vue'),
            },
            configRoutes,
        ],
    },
    {
        // 手机遥控页：独立页面，不包含布局、菜单和后台入口
        path: '/lottery/mobile',
        name: 'MobileControl',
        component: () => import('@/views/Mobile/index.vue'),
    },
    {
        // 手机领奖页：独立页面，仅支持领取奖品，不包含布局、菜单、后台入口和其他操作
        path: '/lottery/claim',
        name: 'MobileClaim',
        component: () => import('@/views/Claim/index.vue'),
    },
    {
        path: '/lottery/login',
        name: 'Login',
        component: () => import('@/views/Login/index.vue'),
        meta: { role: 'admin' },
    },
]
const envMode = import.meta.env.MODE
const router = createRouter({
    history: (envMode === 'file' || import.meta.env.TAURI_PLATFORM) ? createWebHashHistory() : createWebHistory(),
    routes,
})

router.beforeEach(async (to) => {
    if (to.path.startsWith('/lottery/config')) {
        if (!isAuthenticated('admin')) {
            return { path: '/lottery/login', query: { redirect: to.fullPath } }
        }
        if (getBackendMode() === 'server') {
            const valid = await validateServerSession('admin')
            if (!valid) {
                logout('admin')
                return { path: '/lottery/login', query: { redirect: to.fullPath } }
            }
        }
    }
    return true
})

export default router