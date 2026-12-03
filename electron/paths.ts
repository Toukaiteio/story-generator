import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import { app } from 'electron'

export const DATA_DIR = join(app.getPath('userData'), 'story-generator')
export const PROJECTS_DIR = join(DATA_DIR, 'projects')
export const VIBE_CHAT_DIR = join(DATA_DIR, 'vibe-chat')
const STORAGE_DIR = join(DATA_DIR, 'storage')

export function normalizeFsPath(value: string | null | undefined) {
  return typeof value === 'string'
    ? value.trim().replace(/[\\/]+$/, '').toLowerCase()
    : ''
}

export function ensureDirs() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true })
  if (!existsSync(PROJECTS_DIR)) mkdirSync(PROJECTS_DIR, { recursive: true })
  if (!existsSync(STORAGE_DIR)) mkdirSync(STORAGE_DIR, { recursive: true })
  if (!existsSync(VIBE_CHAT_DIR)) mkdirSync(VIBE_CHAT_DIR, { recursive: true })
}

export function sanitizeStorageKey(key: string) {
  return key.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 180) || 'storage'
}

export function getStorageFilePath(key: string) {
  return join(STORAGE_DIR, `${sanitizeStorageKey(key)}.json`)
}
