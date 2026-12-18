import { idbDeleteKv, idbGetAllKvEntries, idbGetKv, idbSetKv } from './idb'

type StorageChangeListener = (op: 'set' | 'remove', key: string, value?: unknown) => void

const memoryCache = new Map<string, unknown>()
let changeListener: StorageChangeListener | null = null

function canUseLocalStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
}

function toSerializableStorageValue<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

export function registerStorageChangeListener(listener: StorageChangeListener | null) {
  changeListener = listener
}

export function readJsonStorage<T>(key: string, fallback: T): T {
  if (memoryCache.has(key)) {
    return memoryCache.get(key) as T
  }

  if (!canUseLocalStorage()) return fallback

  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as T
    memoryCache.set(key, parsed)
    return parsed
  } catch {
    return fallback
  }
}

export function writeJsonStorage(key: string, value: unknown) {
  const serializableValue = toSerializableStorageValue(value)
  memoryCache.set(key, serializableValue)

  if (canUseLocalStorage()) {
    try {
      window.localStorage.setItem(key, JSON.stringify(serializableValue))
    } catch {
      // Ignore localStorage quota overflow; IndexedDB & File System Access persist the full payload.
    }
  }

  void idbSetKv(key, serializableValue)
  changeListener?.('set', key, serializableValue)
}

export function removeJsonStorage(key: string) {
  memoryCache.delete(key)

  if (canUseLocalStorage()) {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Ignore storage removal failures in constrained environments.
    }
  }

  void idbDeleteKv(key)
  changeListener?.('remove', key)
}

export async function hydrateStorageFromIdb(): Promise<void> {
  const entries = await idbGetAllKvEntries()
  const seenKeys = new Set<string>()
  for (const [key, value] of entries) {
    seenKeys.add(key)
    if (value !== undefined && value !== null) {
      memoryCache.set(key, value)
      if (canUseLocalStorage()) {
        try {
          window.localStorage.setItem(key, JSON.stringify(value))
        } catch {
          // Ignore quota errors for large payloads kept in IndexedDB.
        }
      }
    }
  }

  if (canUseLocalStorage()) {
    try {
      for (let index = 0; index < window.localStorage.length; index++) {
        const key = window.localStorage.key(index)
        if (!key || seenKeys.has(key) || !key.startsWith('story-generator.')) continue
        const raw = window.localStorage.getItem(key)
        if (!raw) continue
        try {
          const parsed = JSON.parse(raw)
          memoryCache.set(key, parsed)
          void idbSetKv(key, parsed)
        } catch {
          // Skip malformed entries.
        }
      }
    } catch {
      // Ignore storage enumeration failures.
    }
  }
}

export async function readAsyncJsonStorage<T>(key: string, fallback: T): Promise<T> {
  const idbVal = await idbGetKv<T>(key)
  if (idbVal !== null && idbVal !== undefined) {
    memoryCache.set(key, idbVal)
    return idbVal
  }
  return readJsonStorage(key, fallback)
}
