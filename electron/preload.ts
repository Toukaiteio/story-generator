import { contextBridge, ipcRenderer } from 'electron'
import type { ProviderProxyRequest, ProviderProxyResponse, ProviderStreamEvent } from '../src/services/provider/transportTypes'

contextBridge.exposeInMainWorld('electronAPI', {
  window: {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close: () => ipcRenderer.send('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
    setUnsavedChanges: (payload: boolean | { hasUnsavedChanges: boolean; entries?: unknown[] }) => ipcRenderer.send('window:set-unsaved-changes', payload),
    onCloseRequested: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on('window:close-requested', listener)
      return () => ipcRenderer.removeListener('window:close-requested', listener)
    },
    confirmCloseHandled: (action: 'cancel' | 'discard') => ipcRenderer.send('window:close-request-response', action),
  },

  app: {
    getPath: (name: string) => ipcRenderer.invoke('app:get-path', name),
  },

  updater: {
    getStatus: () => ipcRenderer.invoke('updater:get-status'),
    check: () => ipcRenderer.invoke('updater:check'),
    install: () => ipcRenderer.invoke('updater:install'),
    onStatus: (callback: (status: any) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: any) => callback(status)
      ipcRenderer.on('updater:status', listener)
      return () => ipcRenderer.removeListener('updater:status', listener)
    },
  },

  storage: {
    readJson: (key: string) => ipcRenderer.sendSync('storage:read-json', key),
    writeJson: (key: string, value: any) => ipcRenderer.sendSync('storage:write-json', key, value),
    removeJson: (key: string) => ipcRenderer.sendSync('storage:remove-json', key),
  },

  shell: {
    reveal: (path: string) => ipcRenderer.invoke('shell:reveal', path),
  },

  net: {
    fetch: (url: string) => ipcRenderer.invoke('net:fetch', url),
  },

  project: {
    list: () => ipcRenderer.invoke('project:list'),
    load: (id: string, directoryPath?: string) => ipcRenderer.invoke('project:load', id, directoryPath),
    save: (project: any, directoryPath?: string) => ipcRenderer.invoke('project:save', project, directoryPath),
    delete: (id: string, directoryPath?: string, deleteFiles?: boolean) => ipcRenderer.invoke('project:delete', id, directoryPath, deleteFiles),
  },

  vibeChat: {
    load: (projectId: string, directoryPath: string | undefined, key: string) => ipcRenderer.invoke('vibe-chat:load', { projectId, directoryPath, key }),
    save: (projectId: string, directoryPath: string | undefined, key: string, payload: any) => ipcRenderer.invoke('vibe-chat:save', { projectId, directoryPath, key, payload }),
    delete: (projectId: string, directoryPath: string | undefined, key: string) => ipcRenderer.invoke('vibe-chat:delete', { projectId, directoryPath, key }),
  },

  provider: {
    listModels: (request: any) => ipcRenderer.invoke('provider:list-models', request),
    createEmbedding: (request: any) => ipcRenderer.invoke('provider:create-embedding', request),
    request: (request: ProviderProxyRequest) => ipcRenderer.invoke('provider:request', request) as Promise<ProviderProxyResponse>,
    cancelRequest: (requestId: string) => ipcRenderer.send('provider:request:cancel', requestId),
    startStream: (requestId: string, request: ProviderProxyRequest, callback: (event: ProviderStreamEvent) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: ProviderStreamEvent) => {
        if (payload?.requestId !== requestId) return
        try {
          callback(payload)
        } finally {
          if (payload.type === 'end' || payload.type === 'error') {
            cleanup()
          }
        }
      }
      const cleanup = () => ipcRenderer.removeListener('provider:stream:event', listener)
      ipcRenderer.on('provider:stream:event', listener)

      return ipcRenderer.invoke('provider:stream:start', { requestId, request })
        .then((response: ProviderProxyResponse) => {
          if (!response.ok) cleanup()
          return response
        })
        .catch(error => {
          cleanup()
          throw error
        })
    },
    cancelStream: (requestId: string) => ipcRenderer.send('provider:stream:cancel', requestId),
  },

  dialog: {
    openFile: (options?: any) => ipcRenderer.invoke('dialog:open-file', options),
    openFiles: (options?: any) => ipcRenderer.invoke('dialog:open-files', options),
    openDirectory: (options?: any) => ipcRenderer.invoke('dialog:open-directory', options),
    saveFile: (options?: any) => ipcRenderer.invoke('dialog:save-file', options),
  },

  file: {
    read: (path: string) => ipcRenderer.invoke('file:read', path),
    readBinary: (path: string) => ipcRenderer.invoke('file:read-binary', path),
    write: (path: string, content: string) => ipcRenderer.invoke('file:write', path, content),
    writeBinary: (path: string, base64: string) => ipcRenderer.invoke('file:write-binary', path, base64),
  },
})
