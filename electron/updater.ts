import { app, dialog, ipcMain } from 'electron'
import { autoUpdater } from 'electron-updater'
import { getMainWindow, hasUnsavedEditorChanges, markForceClose } from './window'

type UpdaterState = 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'

interface UpdaterStatus {
  state: UpdaterState
  message: string
  version?: string
  progress?: number
  checkedAt?: string
}

let updaterStatus: UpdaterStatus = {
  state: 'idle',
  message: 'Update check has not run yet.',
}

function publishUpdaterStatus(patch: Partial<UpdaterStatus>) {
  updaterStatus = {
    ...updaterStatus,
    ...patch,
  }
  getMainWindow()?.webContents.send('updater:status', updaterStatus)
}

function describeUpdaterError(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function promptToInstallUpdate(version?: string) {
  const options = {
    type: 'info' as const,
    buttons: hasUnsavedEditorChanges() ? ['Later'] : ['Restart and Install', 'Later'],
    defaultId: 0,
    cancelId: hasUnsavedEditorChanges() ? 0 : 1,
    title: 'Update Ready',
    message: version ? `Story Generator ${version} is ready to install.` : 'A Story Generator update is ready to install.',
    detail: hasUnsavedEditorChanges()
      ? 'You have unsaved changes. Save your work before restarting, or choose Later and install the update from Settings.'
      : 'Restart now to install the update, or choose Later to install it on next app quit.',
  }

  const win = getMainWindow()
  const result = win && !win.isDestroyed()
    ? await dialog.showMessageBox(win, options)
    : await dialog.showMessageBox(options)

  if (result.response === 0 && !hasUnsavedEditorChanges()) {
    markForceClose()
    autoUpdater.quitAndInstall(false, true)
  }
}

export function configureAutoUpdater() {
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  if (!app.isPackaged) {
    publishUpdaterStatus({
      state: 'idle',
      message: 'Auto update checks run only in packaged builds.',
    })
    return
  }

  autoUpdater.on('checking-for-update', () => {
    publishUpdaterStatus({
      state: 'checking',
      message: 'Checking for updates...',
      checkedAt: new Date().toISOString(),
    })
  })

  autoUpdater.on('update-available', info => {
    publishUpdaterStatus({
      state: 'available',
      message: 'Update found. Downloading...',
      version: info.version,
      checkedAt: new Date().toISOString(),
    })
  })

  autoUpdater.on('update-not-available', info => {
    publishUpdaterStatus({
      state: 'not-available',
      message: 'You are running the latest version.',
      version: info.version,
      progress: undefined,
      checkedAt: new Date().toISOString(),
    })
  })

  autoUpdater.on('download-progress', progress => {
    publishUpdaterStatus({
      state: 'downloading',
      message: 'Downloading update...',
      progress: Math.round(progress.percent),
    })
  })

  autoUpdater.on('update-downloaded', info => {
    publishUpdaterStatus({
      state: 'downloaded',
      message: 'Update downloaded and ready to install.',
      version: info.version,
      progress: 100,
      checkedAt: new Date().toISOString(),
    })
    void promptToInstallUpdate(info.version)
  })

  autoUpdater.on('error', error => {
    publishUpdaterStatus({
      state: 'error',
      message: describeUpdaterError(error),
      progress: undefined,
      checkedAt: new Date().toISOString(),
    })
  })
}

export async function checkForUpdates(manual = false) {
  if (!app.isPackaged) {
    publishUpdaterStatus({
      state: 'idle',
      message: 'Auto update checks run only in packaged builds.',
      checkedAt: new Date().toISOString(),
    })
    return updaterStatus
  }

  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    publishUpdaterStatus({
      state: 'error',
      message: describeUpdaterError(error),
      progress: undefined,
      checkedAt: new Date().toISOString(),
    })
    const win = getMainWindow()
    if (manual && win && !win.isDestroyed()) {
      await dialog.showMessageBox(win, {
        type: 'error',
        title: 'Update Check Failed',
        message: updaterStatus.message,
      })
    }
  }

  return updaterStatus
}

export function registerUpdaterIpc() {
  ipcMain.handle('updater:get-status', () => updaterStatus)
  ipcMain.handle('updater:check', () => checkForUpdates(true))
  ipcMain.handle('updater:install', () => {
    if (updaterStatus.state !== 'downloaded') return false
    markForceClose()
    autoUpdater.quitAndInstall(false, true)
    return true
  })
}
