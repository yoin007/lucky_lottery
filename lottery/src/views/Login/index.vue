<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { AuthError, getHasPassword, loginPassword, setupPassword } from '@/utils/auth'
import { getBackendMode } from '@/utils/backendMode'

const route = useRoute()
const router = useRouter()

const hasPwd = ref(true)
const checking = ref(true)
const needInit = ref(false)
const serverMode = getBackendMode() === 'server'

const pwd = ref('')
const pwd2 = ref('')
const error = ref('')
const loading = ref(false)

onMounted(async () => {
    try {
        hasPwd.value = await getHasPassword('admin')
    }
    catch {
        hasPwd.value = true
    }
    finally {
        needInit.value = !hasPwd.value
        checking.value = false
    }
})

async function submit() {
    error.value = ''
    if (!pwd.value) {
        error.value = '请输入密码'
        return
    }
    if (needInit.value) {
        if (pwd.value.length < 4) {
            error.value = '密码长度至少4位'
            return
        }
        if (pwd.value !== pwd2.value) {
            error.value = '两次输入的密码不一致'
            return
        }
    }
    loading.value = true
    try {
        if (needInit.value) {
            await setupPassword('admin', pwd.value)
        }
        else {
            await loginPassword('admin', pwd.value)
        }
        pwd.value = ''
        pwd2.value = ''
        const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/lottery/config'
        router.replace(redirect)
    }
    catch (e: any) {
        error.value = e instanceof AuthError ? e.message : (e?.message || '登录失败')
    }
    finally {
        loading.value = false
    }
}
</script>

<template>
  <div class="flex items-center justify-center w-screen h-screen login-bg">
    <div class="w-96 p-8 rounded-2xl login-card">
      <h1 class="mb-2 text-2xl font-bold text-center text-amber-300">
        后台管理
      </h1>
      <p v-if="checking" class="mb-6 text-sm text-center text-gray-300">
        正在读取密码状态...
      </p>
      <p v-else class="mb-6 text-sm text-center text-gray-300">
        {{ needInit ? '首次使用，请设置后台管理密码' : '请输入密码' }}
      </p>
      <template v-if="!checking">
        <input
          v-model="pwd"
          type="password"
          class="w-full mb-3 input input-bordered"
          placeholder="密码"
          autofocus
          @keyup.enter="submit"
        >
        <input
          v-if="needInit"
          v-model="pwd2"
          type="password"
          class="w-full mb-3 input input-bordered"
          placeholder="再次输入密码"
          @keyup.enter="submit"
        >
        <p v-if="error" class="mb-3 text-sm text-red-400">
          {{ error }}
        </p>
        <button class="w-full btn btn-warning" :disabled="loading" @click="submit">
          {{ loading ? '请稍候...' : (needInit ? '设置并进入' : '登录') }}
        </button>
        <p v-if="serverMode" class="mt-2 text-xs text-center text-gray-500">
          密码由本地服务校验并加密保存
        </p>
        <p v-else class="mt-2 text-xs text-center text-gray-500">
          当前为纯浏览器模式，密码仅保存在本机浏览器
        </p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.login-bg {
    background: radial-gradient(circle at 50% 30%, #b71c1c 0%, #6b0f0f 45%, #2b0606 100%);
}
.login-card {
    background: rgba(20, 8, 8, 0.72);
    border: 1px solid rgba(255, 213, 79, 0.35);
    box-shadow: 0 0 40px rgba(255, 179, 0, 0.15);
}
</style>