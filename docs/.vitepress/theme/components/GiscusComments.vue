<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'

const props = defineProps<{
  term: string
}>()

const GISCUS_ORIGIN = 'https://giscus.app'
const REPO = 'whatevertogo/my-blog'
const REPO_ID = 'R_kgDOR3E5dQ'
const CATEGORY = 'Announcements'
const CATEGORY_ID = 'DIC_kwDOR3E5dc4DNwC8'
const PROD_THEME_URL = 'https://whatevertogo.github.io/my-blog/giscus-paper.css'

const containerRef = ref<HTMLElement | null>(null)
const appNotInstalled = ref(false)

const discussionsUrl = computed(
  () => `https://github.com/${REPO}/discussions`,
)

function resolveTheme(): string {
  if (typeof window === 'undefined') return 'noborder_light'
  const host = window.location.hostname
  if (host === 'localhost' || host === '127.0.0.1') {
    return 'noborder_light'
  }
  return PROD_THEME_URL
}

function mountGiscus(term: string) {
  const el = containerRef.value
  if (!el || !term) return

  appNotInstalled.value = false
  el.innerHTML = ''

  const script = document.createElement('script')
  script.src = `${GISCUS_ORIGIN}/client.js`
  script.async = true
  script.crossOrigin = 'anonymous'
  script.setAttribute('data-repo', REPO)
  script.setAttribute('data-repo-id', REPO_ID)
  script.setAttribute('data-category', CATEGORY)
  script.setAttribute('data-category-id', CATEGORY_ID)
  script.setAttribute('data-mapping', 'specific')
  script.setAttribute('data-term', term)
  script.setAttribute('data-strict', '0')
  script.setAttribute('data-reactions-enabled', '1')
  script.setAttribute('data-emit-metadata', '0')
  script.setAttribute('data-input-position', 'top')
  script.setAttribute('data-theme', resolveTheme())
  script.setAttribute('data-lang', 'zh-CN')
  script.setAttribute('data-loading', 'lazy')

  el.appendChild(script)
}

function updateTermOrRemount(newTerm: string) {
  if (!newTerm || typeof window === 'undefined') return
  const iframe = containerRef.value?.querySelector<HTMLIFrameElement>(
    'iframe.giscus-frame',
  )
  if (iframe?.contentWindow && !appNotInstalled.value) {
    iframe.contentWindow.postMessage(
      {
        giscus: {
          setConfig: {
            term: newTerm,
          },
        },
      },
      GISCUS_ORIGIN,
    )
  } else {
    mountGiscus(newTerm)
  }
}

function handleMessage(event: MessageEvent) {
  if (event.origin !== GISCUS_ORIGIN) return
  const data = event.data
  if (typeof data !== 'object' || !data?.giscus) return

  const err = String(data.giscus.error || '')
  if (err.toLowerCase().includes('not installed')) {
    appNotInstalled.value = true
  }
}

onMounted(() => {
  window.addEventListener('message', handleMessage)
  mountGiscus(props.term)
})

onUnmounted(() => {
  window.removeEventListener('message', handleMessage)
})

watch(
  () => props.term,
  (nextTerm, prevTerm) => {
    if (nextTerm && nextTerm !== prevTerm) {
      updateTermOrRemount(nextTerm)
    }
  },
)
</script>

<template>
  <section class="giscus-section mt-12 pt-8 border-t border-paper-dark">
    <div class="flex items-center justify-between gap-4 mb-5 font-sans">
      <div class="text-xs font-semibold uppercase tracking-[0.2em] text-ink-faint flex items-center gap-2">
        <span class="inline-block w-3.5 h-px bg-ink-faint"></span>
        <span>评论与讨论 · Discussions</span>
      </div>
      <a
        :href="discussionsUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="giscus-ext-link text-xs text-ink-light hover:text-ink transition-colors no-underline"
      >
        GitHub Discussions ↗
      </a>
    </div>

    <div
      v-if="appNotInstalled"
      class="border border-paper-dark bg-paper-alt/40 px-5 py-4 font-sans text-sm text-ink-light flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <span>评论服务基于 GitHub Discussions，当前可直接前往仓库讨论区留言交流。</span>
      <a
        :href="discussionsUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="giscus-ext-link inline-flex items-center justify-center px-3.5 py-1.5 border border-ink bg-ink text-paper text-xs tracking-wider uppercase hover:bg-ink/90 transition-colors no-underline flex-shrink-0"
      >
        前往讨论区 ↗
      </a>
    </div>

    <div v-show="!appNotInstalled" ref="containerRef" class="giscus-wrapper"></div>
  </section>
</template>

<style scoped>
.giscus-ext-link {
  text-decoration: none !important;
}
.giscus-ext-link::after {
  display: none !important;
}
</style>
