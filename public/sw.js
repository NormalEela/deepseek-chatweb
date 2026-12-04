/**
 * chat-demo 的 Service Worker。
 *
 * 只做两件事：
 *   1. 满足「可安装」条件（浏览器要求存在带 fetch 处理器的 Service Worker）；
 *   2. 让已安装的应用在网络抖动时还能打开一个缓存过的页面外壳。
 *
 * 刻意不做的：不缓存 /api/*。聊天、余额、会话列表都必须实时，缓存只会让人看到旧数据。
 * 缓存策略：
 *   - 页面导航：网络优先（部署新版本后一刷新就是新的），失败才回落到缓存的入口页；
 *   - /static/*：缓存优先。文件名带构建哈希，内容永远不会变，因此不存在「缓存过期」问题。
 */

const CACHE_PREFIX = 'chat-demo-'
const CACHE_NAME = `${CACHE_PREFIX}static-v1`
const SHELL_URL = new URL('/', self.location.origin).href
/** 静态资源缓存条目上限，避免长期使用后无限增长 */
const MAX_ENTRIES = 80

self.addEventListener('install', () => {
  // 新版本立即进入等待队列，配合页面的下一次刷新生效
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
      await self.clients.claim()
    })()
  )
})

/** 超出上限时按插入顺序删除最旧的条目 */
const trim = async (cache) => {
  const keys = await cache.keys()
  if (keys.length <= MAX_ENTRIES) {
    return
  }
  for (const key of keys.slice(0, keys.length - MAX_ENTRIES)) {
    await cache.delete(key)
  }
}

const cacheFirst = async (request) => {
  const cache = await caches.open(CACHE_NAME)
  const cached = await cache.match(request)
  if (cached) {
    return cached
  }
  const response = await fetch(request)
  if (response.ok) {
    await cache.put(request, response.clone())
    await trim(cache)
  }
  return response
}

const offlinePage = () =>
  new Response(
    '<!doctype html><meta charset="utf-8"><title>离线</title>' +
      '<body style="font:16px/1.6 system-ui;margin:0;display:grid;place-items:center;height:100vh;color:#555">' +
      '<p>当前离线，请检查网络后重试。<br>You are offline. Please check your connection.</p></body>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  )

/** 页面导航：网络优先，离线时回落到缓存的入口页 */
const navigate = async (request) => {
  try {
    const response = await fetch(request)
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME)
      // 用入口页覆盖到固定的 SHELL_URL，任何路径离线时都能打开应用外壳
      await cache.put(SHELL_URL, response.clone())
      await trim(cache)
    }
    return response
  } catch {
    const cache = await caches.open(CACHE_NAME)
    const cached = (await cache.match(SHELL_URL)) || (await cache.match(request, { ignoreSearch: true }))
    return cached || offlinePage()
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') {
    return
  }
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) {
    return
  }
  // 接口一律直连服务端，不经过缓存
  if (url.pathname.startsWith('/api/')) {
    return
  }
  if (request.mode === 'navigate') {
    event.respondWith(navigate(request))
    return
  }
  // 构建产物带内容哈希，缓存优先是安全的
  if (url.pathname.includes('/static/')) {
    event.respondWith(cacheFirst(request))
  }
})
