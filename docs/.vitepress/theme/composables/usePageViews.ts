import { ref } from 'vue'

const SITE_ORIGIN = 'https://whatevertogo.github.io'
const SITE_BASE = '/my-blog/'
const VERCOUNT_ENDPOINT = 'https://events.vercount.one/api/v2/log'

const sitePv = ref<number | null>(null)
const siteUv = ref<number | null>(null)
const pagePv = ref<number | null>(null)
const loading = ref(false)

let lastTrackedCanonicalUrl = ''
let activeController: AbortController | null = null

export function normalizeCanonicalPath(rawPath: string): string {
  const clean = String(rawPath || '')
    .split(/[?#]/)[0]
    .replace(/^\/my-blog\//, '/')
    .replace(/^\/+/, '')
    .replace(/\.(md|html)$/, '')
    .replace(/(^|\/)index$/, '')
    .replace(/\/+$/, '')

  return clean ? `${SITE_BASE}${clean}` : SITE_BASE
}

export function formatCount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return value.toLocaleString('en-US')
}

export async function trackPageView(rawPath: string): Promise<void> {
  if (typeof window === 'undefined') return

  const host = window.location.hostname
  // 本地开发预览不向线上计数器写入脏数据
  if (host === 'localhost' || host === '127.0.0.1') {
    return
  }

  const canonicalUrl = `${SITE_ORIGIN}${normalizeCanonicalPath(rawPath)}`
  if (canonicalUrl === lastTrackedCanonicalUrl && pagePv.value !== null) {
    return
  }
  lastTrackedCanonicalUrl = canonicalUrl
  pagePv.value = null
  loading.value = true

  if (activeController) {
    activeController.abort()
  }
  const controller = new AbortController()
  activeController = controller
  const timeoutId = window.setTimeout(() => controller.abort(), 6000)

  try {
    const response = await fetch(VERCOUNT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url: canonicalUrl }),
      signal: controller.signal,
    })

    if (!response.ok) return
    const payload = await response.json()
    const stats = payload?.data ?? payload
    if (typeof stats?.site_pv === 'number') sitePv.value = stats.site_pv
    if (typeof stats?.site_uv === 'number') siteUv.value = stats.site_uv
    if (typeof stats?.page_pv === 'number') pagePv.value = stats.page_pv
  } catch {
    // 网络拦截或广告屏蔽插件拦截时静默降级，不影响正文阅读
  } finally {
    window.clearTimeout(timeoutId)
    if (activeController === controller) {
      loading.value = false
      activeController = null
    }
  }
}

export function usePageViews() {
  return {
    sitePv,
    siteUv,
    pagePv,
    loading,
    trackPageView,
    formatCount,
  }
}
