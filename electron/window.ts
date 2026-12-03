import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'

declare const __dirname: string

let mainWindow: BrowserWindow | null = null
let hasUnsavedChanges = false
let forceClosing = false

export function getMainWindow() {
  return mainWindow
}

export function hasUnsavedEditorChanges() {
  return hasUnsavedChanges
}

export function markForceClose() {
  forceClosing = true
}

function resolveAppIcon() {
  const candidates = [
    process.env.VITE_DEV_SERVER_URL ? join(process.cwd(), 'build/icon.png') : '',
    join(process.resourcesPath || '', 'build/icon.png'),
    join(app.getAppPath(), 'build/icon.png'),
    join(process.cwd(), 'build/icon.png'),
  ].filter(Boolean)
  return candidates.find(candidate => existsSync(candidate))
}

export function createWindow() {
  forceClosing = false
  hasUnsavedChanges = false
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#F2F2F7',
    icon: resolveAppIcon(),
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow?.webContents.openDevTools({ mode: 'detach' })
    })
  } else {
    mainWindow.loadFile(join(__dirname, '../dist/index.html'))
  }

  mainWindow.on('close', event => {
    if (!hasUnsavedChanges || forceClosing) return
    event.preventDefault()
    mainWindow?.webContents.send('window:close-requested')
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

export function registerWindowIpc() {
  ipcMain.on('window:minimize', () => mainWindow?.minimize())
  ipcMain.on('window:maximize', () => {
    if (mainWindow?.isMaximized()) mainWindow.unmaximize()
    else mainWindow?.maximize()
  })
  ipcMain.on('window:close', () => mainWindow?.close())
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false)
  ipcMain.on('window:set-unsaved-changes', (_event, payload: boolean | { hasUnsavedChanges?: boolean }) => {
    hasUnsavedChanges = typeof payload === 'boolean'
      ? payload
      : Boolean(payload?.hasUnsavedChanges)
  })
  ipcMain.on('window:close-request-response', (_event, action: 'cancel' | 'discard') => {
    if (action !== 'discard') return
    forceClosing = true
    hasUnsavedChanges = false
    const target = mainWindow
    if (!target || target.isDestroyed()) return
    target.destroy()
  })
}
