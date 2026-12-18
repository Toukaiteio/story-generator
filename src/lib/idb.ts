const DB_NAME = 'story-generator-db'
const DB_VERSION = 1
const KV_STORE = 'kv'
const HANDLES_STORE = 'handles'

let dbPromise: Promise<IDBDatabase | null> | null = null

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null)
  if (dbPromise) return dbPromise

  dbPromise = new Promise(resolve => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(KV_STORE)) {
          db.createObjectStore(KV_STORE)
        }
        if (!db.objectStoreNames.contains(HANDLES_STORE)) {
          db.createObjectStore(HANDLES_STORE)
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })

  return dbPromise
}

async function runStoreRequest<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
  fallback: T,
): Promise<T> {
  const db = await openDatabase()
  if (!db) return fallback

  return new Promise(resolve => {
    try {
      const tx = db.transaction(storeName, mode)
      const store = tx.objectStore(storeName)
      const request = executor(store)
      request.onsuccess = () => resolve(request.result ?? fallback)
      request.onerror = () => resolve(fallback)
    } catch {
      resolve(fallback)
    }
  })
}

export async function idbGetKv<T>(key: string): Promise<T | null> {
  return runStoreRequest<T | null>(KV_STORE, 'readonly', store => store.get(key), null)
}

export async function idbSetKv(key: string, value: unknown): Promise<boolean> {
  const db = await openDatabase()
  if (!db) return false

  return new Promise(resolve => {
    try {
      const tx = db.transaction(KV_STORE, 'readwrite')
      tx.objectStore(KV_STORE).put(value, key)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function idbDeleteKv(key: string): Promise<boolean> {
  const db = await openDatabase()
  if (!db) return false

  return new Promise(resolve => {
    try {
      const tx = db.transaction(KV_STORE, 'readwrite')
      tx.objectStore(KV_STORE).delete(key)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function idbGetAllKvEntries(): Promise<Array<[string, unknown]>> {
  const db = await openDatabase()
  if (!db) return []

  return new Promise(resolve => {
    try {
      const tx = db.transaction(KV_STORE, 'readonly')
      const store = tx.objectStore(KV_STORE)
      const entries: Array<[string, unknown]> = []
      const req = store.openCursor()
      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor) {
          resolve(entries)
          return
        }
        entries.push([String(cursor.key), cursor.value])
        cursor.continue()
      }
      req.onerror = () => resolve([])
    } catch {
      resolve([])
    }
  })
}

export async function idbGetHandle(key: string): Promise<FileSystemDirectoryHandle | null> {
  return runStoreRequest<FileSystemDirectoryHandle | null>(
    HANDLES_STORE,
    'readonly',
    store => store.get(key),
    null,
  )
}

export async function idbSetHandle(key: string, handle: FileSystemDirectoryHandle): Promise<boolean> {
  const db = await openDatabase()
  if (!db) return false

  return new Promise(resolve => {
    try {
      const tx = db.transaction(HANDLES_STORE, 'readwrite')
      tx.objectStore(HANDLES_STORE).put(handle, key)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function idbDeleteHandle(key: string): Promise<boolean> {
  const db = await openDatabase()
  if (!db) return false

  return new Promise(resolve => {
    try {
      const tx = db.transaction(HANDLES_STORE, 'readwrite')
      tx.objectStore(HANDLES_STORE).delete(key)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}
