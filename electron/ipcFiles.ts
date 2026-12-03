import { dialog, ipcMain, shell } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { getMainWindow } from './window'

export function registerFileIpc() {
  ipcMain.handle('shell:reveal', (_event, path: string) => {
    if (!path || !existsSync(path)) return false
    shell.showItemInFolder(path)
    return true
  })

  ipcMain.handle('dialog:open-file', async (_event, options: any) => {
    const win = getMainWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: options?.filters || [],
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('dialog:open-files', async (_event, options: any) => {
    const win = getMainWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      filters: options?.filters || [],
    })
    return result.canceled ? null : result.filePaths
  })

  ipcMain.handle('dialog:open-directory', async (_event, options: any) => {
    const win = getMainWindow()
    if (!win) return null
    const result = await dialog.showOpenDialog(win, {
      properties: ['openDirectory', 'createDirectory'],
      title: options?.title,
    })
    return result.canceled ? null : result.filePaths[0]
  })

  ipcMain.handle('dialog:save-file', async (_event, options: any) => {
    const win = getMainWindow()
    if (!win) return null
    const result = await dialog.showSaveDialog(win, {
      filters: options?.filters || [],
    })
    return result.canceled ? null : result.filePath
  })

  ipcMain.handle('file:read', (_event, filePath: string) => {
    if (!existsSync(filePath)) return null
    return readFileSync(filePath, 'utf-8')
  })

  ipcMain.handle('file:read-binary', (_event, filePath: string) => {
    if (!existsSync(filePath)) return null
    return readFileSync(filePath).toString('base64')
  })

  ipcMain.handle('file:write', (_event, filePath: string, content: string) => {
    writeFileSync(filePath, content, 'utf-8')
    return true
  })

  ipcMain.handle('file:write-binary', (_event, filePath: string, base64: string) => {
    const buffer = Buffer.from(base64, 'base64')
    writeFileSync(filePath, buffer)
    return true
  })
}
