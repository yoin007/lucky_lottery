<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '@/components/PageHeader/index.vue'
import { changePassword, getHasPassword, logout } from '@/utils/auth'
import { getBackendMode } from '@/utils/backendMode'

const router = useRouter()
const serverMode = getBackendMode() === 'server'

const hasAdmin = ref(true)
const hasClaim = ref(true)

onMounted(async () => {
    try {
        hasAdmin.value = await getHasPassword('admin')
        hasClaim.value = await getHasPassword('claim')
    }
    catch {}
})

const adminOld = ref('')
const adminNew = ref('')
const adminNew2 = ref('')
const adminMsg = ref('')
const adminErr = ref('')
const adminBusy = ref(false)

async function changeAdminPwd() {
    adminMsg.value = ''
    adminErr.value = ''
    if (adminNew.value.length < 4) {
        adminErr.value = '新密码长度至少4位'
        return
    }
    if (adminNew.value !== adminNew2.value) {
        adminErr.value = '两次输入的新密码不一致'
        return
    }
    adminBusy.value = true
    try {
        const res = await changePassword('admin', adminOld.value, adminNew.value)
        adminOld.value = adminNew.value = adminNew2.value = ''
        if (res.reloginRequired) {
            // 服务端已注销旧会话，需要重新登录
            logout('admin')
            router.replace('/lottery/login')
            return
        }
        adminMsg.value = '后台管理密码已修改'
    }
    catch (e: any) {
        adminErr.value = e?.message || '修改失败'
    }
    finally {
        adminBusy.value = false
    }
}

const claimOld = ref('')
const claimNew = ref('')
const claimNew2 = ref('')
const claimMsg = ref('')
const claimErr = ref('')
const claimBusy = ref(false)

async function changeClaimPwd() {
    claimMsg.value = ''
    claimErr.value = ''
    if (claimNew.value.length < 4) {
        claimErr.value = '新密码长度至少4位'
        return
    }
    if (claimNew.value !== claimNew2.value) {
        claimErr.value = '两次输入的新密码不一致'
        return
    }
    claimBusy.value = true
    try {
        await changePassword('claim', claimOld.value, claimNew.value)
        claimOld.value = claimNew.value = claimNew2.value = ''
        hasClaim.value = true
        claimMsg.value = '领奖授权密码已保存，原手机领奖登录需重新输入新密码'
    }
    catch (e: any) {
        claimErr.value = e?.message || '修改失败'
    }
    finally {
        claimBusy.value = false
    }
}

function doLogout() {
    logout('admin')
    router.replace('/lottery/login')
}
</script>

<template>
  <div class="w-4/5">
    <PageHeader title="密码与安全">
      <template #buttons>
        <button class="btn btn-outline btn-sm" @click="doLogout">
          退出登录
        </button>
      </template>
    </PageHeader>

    <div class="mt-2 text-sm text-gray-400">
      当前模式：{{ serverMode ? '本地服务模式（密码哈希保存在 data/auth.json，由服务端校验）' : '纯浏览器模式（密码仅保存在本机浏览器）' }}
    </div>

    <div class="flex flex-wrap gap-8 mt-4">
      <!-- 后台管理密码 -->
      <div class="p-6 border rounded-xl w-96 bg-base-200 border-base-300">
        <h3 class="mb-4 text-lg font-bold">
          后台管理密码
        </h3>
        <input v-if="hasAdmin" v-model="adminOld" type="password" class="w-full mb-3 input input-bordered input-sm" placeholder="原密码">
        <input v-model="adminNew" type="password" class="w-full mb-3 input input-bordered input-sm" placeholder="新密码（至少4位）">
        <input v-model="adminNew2" type="password" class="w-full mb-3 input input-bordered input-sm" placeholder="再次输入新密码">
        <p v-if="adminErr" class="mb-2 text-sm text-red-400">
          {{ adminErr }}
        </p>
        <p v-if="adminMsg" class="mb-2 text-sm text-green-400">
          {{ adminMsg }}
        </p>
        <button class="btn btn-warning btn-sm" :disabled="adminBusy" @click="changeAdminPwd">
          修改后台管理密码
        </button>
        <p class="mt-3 text-xs text-gray-400">
          用于登录后端管理页面（/lottery/config）。服务端模式下修改成功后会要求重新登录
        </p>
      </div>

      <!-- 领奖授权密码 -->
      <div class="p-6 border rounded-xl w-96 bg-base-200 border-base-300">
        <h3 class="mb-4 text-lg font-bold">
          领奖授权密码
        </h3>
        <input v-if="hasClaim" v-model="claimOld" type="password" class="w-full mb-3 input input-bordered input-sm" placeholder="原密码">
        <input v-model="claimNew" type="password" class="w-full mb-3 input input-bordered input-sm" :placeholder="hasClaim ? '新密码（至少4位）' : '设置领奖授权密码（至少4位）'">
        <input v-model="claimNew2" type="password" class="w-full mb-3 input input-bordered input-sm" placeholder="再次输入新密码">
        <p v-if="claimErr" class="mb-2 text-sm text-red-400">
          {{ claimErr }}
        </p>
        <p v-if="claimMsg" class="mb-2 text-sm text-green-400">
          {{ claimMsg }}
        </p>
        <button class="btn btn-warning btn-sm" :disabled="claimBusy" @click="changeClaimPwd">
          {{ hasClaim ? '修改领奖授权密码' : '设置领奖授权密码' }}
        </button>
        <p class="mt-3 text-xs text-gray-400">
          仅用于手机领奖页（/lottery/claim）进入时验证，与其他独立密码相互独立、不能相同。后台中奖名单页无需此密码，管理员登录后可直接操作
        </p>
      </div>
    </div>
  </div>
</template>

<style scoped></style>