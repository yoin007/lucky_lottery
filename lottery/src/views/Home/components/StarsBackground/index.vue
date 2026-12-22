<script setup lang='ts'>
import { useElementSize } from '@vueuse/core'
import localforage from 'localforage'
import Sparticles from 'sparticles'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

const props = defineProps({
    homeBackground: {
        type: Object,
        default: () => ({
            id: '',
            name: '',
            url: '',
        }),
    },
    backgroundColor: {
        type: String,
        default: '#8E1B1B',
    },
})
const imageDbStore = localforage.createInstance({
    name: 'imgStore',
})
const imgUrl = ref('')
const starRef = ref()
let sparticleInstance: any = null

const { width, height } = useElementSize(starRef)
const options = ref({ shape: 'star', parallax: 1.2, rotate: true, twinkle: true, speed: 10, count: 160 })
function addSparticles(node: any, w: number, h: number) {
    if (!node || !w || !h) {
        return
    }
    try {
        if (starRef.value) {
            starRef.value.innerHTML = ''
        }
        sparticleInstance = new Sparticles(node, options.value, w, h)
    }
    catch (e) {
        console.warn('粒子背景初始化失败', e)
    }
}
function onResize() {
    addSparticles(starRef.value, window.innerWidth, window.innerHeight)
}

async function getImageStoreItem(item: any): Promise<string> {
    let image = ''
    if (!item || !item.url) {
        return ''
    }
    if (item.url === 'Storage') {
        const key = item.id
        const imageData = await imageDbStore.getItem(key) as any
        if (imageData?.data) {
            image = URL.createObjectURL(imageData.data)
        }
    }
    else {
        image = item.url
    }
    return image
}

const bgStyle = computed(() => {
    const color = props.backgroundColor || '#8E1B1B'
    return {
        backgroundColor: color,
        backgroundImage: `radial-gradient(circle at 50% 35%, rgba(255,255,255,0.12) 0%, rgba(0,0,0,0) 45%), radial-gradient(circle at 50% 100%, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0) 60%)`,
    }
})

watch(() => props.homeBackground, (val) => {
    getImageStoreItem(val).then((image) => {
        imgUrl.value = image
    })
}, { deep: true, immediate: true })

onMounted(() => {
    getImageStoreItem(props.homeBackground).then((image) => {
        imgUrl.value = image
    })
    setTimeout(() => {
        addSparticles(starRef.value, window.innerWidth, window.innerHeight)
    }, 100)
    window.addEventListener('resize', onResize)
})
onUnmounted(() => {
    window.removeEventListener('resize', onResize)
    if (sparticleInstance && sparticleInstance.destroy) {
        try {
            sparticleInstance.destroy()
        }
        catch {}
    }
})
</script>

<template>
  <div class="fixed inset-0 z-0 w-screen h-screen overflow-hidden home-background" :style="bgStyle">
    <img v-if="imgUrl" :src="imgUrl" class="object-cover w-full h-full" alt="">
    <div ref="starRef" class="absolute inset-0 w-full h-full pointer-events-none" />
  </div>
</template>

<style lang='scss' scoped>
</style>