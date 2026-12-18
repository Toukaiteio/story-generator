import { computed, ref } from 'vue'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const deferredPrompt = ref<BeforeInstallPromptEvent | null>(null)
const isInstalled = ref(false)
const isOnline = ref(typeof navigator !== 'undefined' ? navigator.onLine : true)
const updateAvailable = ref(false)
const checkingUpdate = ref(false)
let waitingWorker: ServiceWorker | null = null
let registration: ServiceWorkerRegistration | null = null
let initialized = false

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)')?.matches
    || (window.navigator as { standalone?: boolean }).standalone === true
}

export function isIosOrIpadOs(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return /iPad|iPhone|iPod/.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function detectIosSafari(): boolean {
  return isIosOrIpadOs() && !detectStandalone()
}

export function initPwa() {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  isInstalled.value = detectStandalone()

  window.addEventListener('online', () => { isOnline.value = true })
  window.addEventListener('offline', () => { isOnline.value = false })

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    deferredPrompt.value = event as BeforeInstallPromptEvent
  })

  window.addEventListener('appinstalled', () => {
    isInstalled.value = true
    deferredPrompt.value = null
  })

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    const registerSw = () => {
      void navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then(reg => {
          registration = reg
          if (reg.waiting) {
            waitingWorker = reg.waiting
            updateAvailable.value = true
          }
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing
            if (!installing) return
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                waitingWorker = installing
                updateAvailable.value = true
              }
            })
          })
        })
        .catch(() => {
          // Service worker registration may fail on non-HTTPS origins other than localhost.
        })
    }

    if (document.readyState === 'complete') {
      registerSw()
    } else {
      window.addEventListener('load', registerSw, { once: true })
    }
  }
}

export function usePwa() {
  const canInstall = computed(() => Boolean(deferredPrompt.value) && !isInstalled.value)
  const isIosInstallable = computed(() => detectIosSafari() && !canInstall.value)

  async function installApp(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!deferredPrompt.value) return 'unavailable'
    const promptEvent = deferredPrompt.value
    deferredPrompt.value = null
    await promptEvent.prompt()
    const choice = await promptEvent.userChoice
    if (choice.outcome === 'accepted') {
      isInstalled.value = true
    }
    return choice.outcome
  }

  async function checkForUpdates(): Promise<boolean> {
    if (!registration) return false
    checkingUpdate.value = true
    try {
      await registration.update()
      if (registration.waiting) {
        waitingWorker = registration.waiting
        updateAvailable.value = true
      }
      return updateAvailable.value
    } catch {
      return false
    } finally {
      checkingUpdate.value = false
    }
  }

  function applyUpdate() {
    if (!waitingWorker) {
      window.location.reload()
      return
    }
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload()
    }, { once: true })
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  }

  return {
    canInstall,
    isIosInstallable,
    isInstalled,
    isOnline,
    updateAvailable,
    checkingUpdate,
    installApp,
    checkForUpdates,
    applyUpdate,
  }
}
