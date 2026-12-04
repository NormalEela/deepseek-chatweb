import { useSyncExternalStore } from 'react'

/**
 * 把网页装成桌面 / 主屏应用相关的逻辑：
 *   - 注册 Service Worker（浏览器判定「可安装」的前提之一）；
 *   - 记录浏览器的安装提示事件，供设置里的「安装到桌面」按钮使用。
 */

/** 浏览器内置的安装提示事件，lib.dom 里没有对应类型，按用到的成员自行声明 */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type InstallState = {
  /** 浏览器已经允许安装，可以主动弹出安装框 */
  canInstall: boolean
  /** 当前已在独立窗口中运行（已安装） */
  installed: boolean
}

const displayMode = window.matchMedia('(display-mode: standalone)')

/** 独立窗口 / iOS 主屏启动时视为已安装 */
const isStandalone = () =>
  displayMode.matches ||
  // iOS Safari 专有字段，标准里没有
  (navigator as Navigator & { standalone?: boolean }).standalone === true

let promptEvent: BeforeInstallPromptEvent | null = null
let snapshot: InstallState = { canInstall: false, installed: isStandalone() }
const listeners = new Set<() => void>()

const publish = (patch: Partial<InstallState>) => {
  const next = { ...snapshot, ...patch }
  if (next.canInstall === snapshot.canInstall && next.installed === snapshot.installed) {
    return
  }
  snapshot = next
  for (const listener of listeners) {
    listener()
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// 事件可能在 React 挂载之前就触发，所以在模块加载时就开始监听
window.addEventListener('beforeinstallprompt', (event) => {
  // 拦掉浏览器自带的安装横幅，改由设置里的按钮在合适的时机触发
  event.preventDefault()
  promptEvent = event as BeforeInstallPromptEvent
  publish({ canInstall: true })
})

window.addEventListener('appinstalled', () => {
  promptEvent = null
  publish({ canInstall: false, installed: true })
})

displayMode.addEventListener('change', () => publish({ installed: isStandalone() }))

export const useInstallState = () => useSyncExternalStore(subscribe, () => snapshot)

/** 触发安装流程，返回用户是否确认安装。事件只能使用一次。 */
export const promptInstall = async (): Promise<boolean> => {
  const event = promptEvent
  if (!event) {
    return false
  }
  promptEvent = null
  publish({ canInstall: false })
  await event.prompt()
  const choice = await event.userChoice
  return choice.outcome === 'accepted'
}

/**
 * 注册 Service Worker。
 * 只在生产构建 + 安全上下文（HTTPS 或 localhost）下注册：
 * 开发服务器由 rspack serve 提供，根路径没有 sw.js，注册只会报 404。
 */
export const registerServiceWorker = () => {
  if (__DEV__ || !('serviceWorker' in navigator)) {
    return
  }
  const secure =
    location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1'
  if (!secure) {
    return
  }
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
      // eslint-disable-next-line no-console
      console.warn('[pwa] service worker registration failed', error)
    })
  })
}
