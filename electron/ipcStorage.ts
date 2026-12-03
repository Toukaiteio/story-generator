import { ipcMain } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { ensureDirs, getStorageFilePath } from './paths'

export function registerStorageIpc() {
  ipcMain.on('storage:read-json', (event, key: string) => {
    try {
      ensureDirs()
      const filePath = getStorageFilePath(String(key || ''))
      if (!existsSync(filePath)) {
        event.returnValue = null
        return
      }
      event.returnValue = JSON.parse(readFileSync(filePath, 'utf-8'))
    } catch {
      event.returnValue = null
    }
  })

  ipcMain.on('storage:write-json', (event, key: string, value: any) => {
    try {
      ensureDirs()
      const filePath = getStorageFilePath(String(key || ''))
      writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf-8')
      event.returnValue = true
    } catch {
      event.returnValue = false
    }
  })

  ipcMain.on('storage:remove-json', (event, key: string) => {
    try {
      const filePath = getStorageFilePath(String(key || ''))
      if (existsSync(filePath)) unlinkSync(filePath)
      event.returnValue = true
    } catch {
      event.returnValue = false
    }
  })
}
