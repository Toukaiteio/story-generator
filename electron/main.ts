import { app, BrowserWindow, ipcMain } from 'electron'
import { URL } from 'url'
import http from 'http'
import https from 'https'
import type { ProviderProxyRequest, ProviderProxyResponse, ProviderStreamEvent } from '../src/services/provider/transportTypes'
import { ensureDirs } from './paths'
import { createWindow, registerWindowIpc } from './window'
import { checkForUpdates, configureAutoUpdater, registerUpdaterIpc } from './updater'
import { registerStorageIpc } from './ipcStorage'
import { registerNetIpc } from './ipcNet'
import { registerFileIpc } from './ipcFiles'
import { registerProjectIpc } from './ipcProjects'

let updateCheckTimer: ReturnType<typeof setInterval> | null = null

registerWindowIpc()
registerUpdaterIpc()
registerStorageIpc()
registerNetIpc()
registerFileIpc()
registerProjectIpc()

app.whenReady().then(() => {
  ensureDirs()
  createWindow()
  configureAutoUpdater()
  setTimeout(() => {
    void checkForUpdates(false)
  }, 3000)
  updateCheckTimer = setInterval(() => {
    void checkForUpdates(false)
  }, 6 * 60 * 60 * 1000)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  if (updateCheckTimer) {
    clearInterval(updateCheckTimer)
    updateCheckTimer = null
  }
})

// Provider proxy and model/embedding endpoints. The active-request map must be
// shared between request and stream handlers so cancels abort the right fetch.
const activeProviderRequests = new Map<string, AbortController>()

function normalizeProviderProxyRequest(request: ProviderProxyRequest) {
  if (!request?.requestId || !request?.url) {
    throw new Error('Invalid provider proxy request')
  }

  const url = new URL(request.url)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Provider proxy only supports http and https URLs')
  }

  const blockedHeaders = new Set(['connection', 'content-length', 'host', 'origin', 'referer'])
  const headers: Record<string, string> = {}
  for (const [key, value] of Object.entries(request.headers ?? {})) {
    const normalizedKey = key.toLowerCase()
    if (blockedHeaders.has(normalizedKey) || normalizedKey.startsWith('sec-')) continue
    if (typeof value === 'string') headers[key] = value
  }

  return {
    requestId: request.requestId,
    url: url.toString(),
    method: String(request.method || 'GET').toUpperCase(),
    headers,
    body: request.body,
  }
}

function serializeProviderResponse(response: Response, body: string): ProviderProxyResponse {
  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    headers: Object.fromEntries(response.headers.entries()),
    body,
  }
}

function sendProviderStreamEvent(sender: Electron.WebContents, event: ProviderStreamEvent) {
  if (!sender.isDestroyed()) sender.send('provider:stream:event', event)
}

ipcMain.handle('provider:request', async (_event, request: ProviderProxyRequest): Promise<ProviderProxyResponse> => {
  const normalized = normalizeProviderProxyRequest(request)
  const controller = new AbortController()
  activeProviderRequests.set(normalized.requestId, controller)

  try {
    const response = await fetch(normalized.url, {
      method: normalized.method,
      headers: normalized.headers,
      body: normalized.body,
      signal: controller.signal,
    })
    return serializeProviderResponse(response, await response.text())
  } finally {
    if (activeProviderRequests.get(normalized.requestId) === controller) {
      activeProviderRequests.delete(normalized.requestId)
    }
  }
})

ipcMain.handle('provider:stream:start', async (event, payload: { requestId: string; request: ProviderProxyRequest }): Promise<ProviderProxyResponse> => {
  const request = normalizeProviderProxyRequest({
    ...payload?.request,
    requestId: payload?.requestId || payload?.request?.requestId,
  })
  const controller = new AbortController()
  activeProviderRequests.set(request.requestId, controller)

  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: controller.signal,
    })

    const responseMeta = serializeProviderResponse(response, '')
    if (!response.ok || !response.body) {
      const body = await response.text()
      if (activeProviderRequests.get(request.requestId) === controller) {
        activeProviderRequests.delete(request.requestId)
      }
      return serializeProviderResponse(response, body)
    }

    const reader = response.body.getReader()
    void (async () => {
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (value?.byteLength) {
            sendProviderStreamEvent(event.sender, {
              requestId: request.requestId,
              type: 'chunk',
              data: Buffer.from(value).toString('base64'),
            })
          }
        }
        sendProviderStreamEvent(event.sender, {
          requestId: request.requestId,
          type: 'end',
        })
      } catch (error: any) {
        const aborted = controller.signal.aborted
        sendProviderStreamEvent(event.sender, {
          requestId: request.requestId,
          type: 'error',
          error: {
            name: aborted ? 'AbortError' : error?.name,
            message: aborted ? 'The provider stream was aborted.' : error instanceof Error ? error.message : String(error),
          },
        })
      } finally {
        if (activeProviderRequests.get(request.requestId) === controller) {
          activeProviderRequests.delete(request.requestId)
        }
      }
    })()

    return responseMeta
  } catch (error) {
    if (activeProviderRequests.get(request.requestId) === controller) {
      activeProviderRequests.delete(request.requestId)
    }
    throw error
  }
})

ipcMain.on('provider:request:cancel', (_event, requestId: string) => {
  activeProviderRequests.get(requestId)?.abort()
})

ipcMain.on('provider:stream:cancel', (_event, requestId: string) => {
  activeProviderRequests.get(requestId)?.abort()
})

function buildModelListEndpoints(type: string, baseUrl: string) {
  const normalizedBase = baseUrl.replace(/\/+$/, '')
  let endpoints: string[]

  if (type === 'anthropic') {
    endpoints = [
      normalizedBase.endsWith('/v1') ? `${normalizedBase}/models` : `${normalizedBase}/v1/models`,
      normalizedBase.endsWith('/v1') ? `${normalizedBase.replace(/\/v1$/, '')}/v1/models` : `${normalizedBase}/models`,
    ]
  } else if (type === 'google') {
    endpoints = [
      `${normalizedBase}/v1beta/models`,
      `${normalizedBase}/v1/models`,
    ]
  } else {
    endpoints = [
      `${normalizedBase}/models`,
      normalizedBase.endsWith('/v1') ? `${normalizedBase.replace(/\/v1$/, '')}/v1/models` : `${normalizedBase}/v1/models`,
    ]
  }

  return [...new Set(endpoints.filter(Boolean))]
}

function requestJson(endpoint: string, headers: Record<string, string>) {
  return new Promise<any>((resolve, reject) => {
    const url = new URL(endpoint)
    const client = url.protocol === 'https:' ? https : http

    let body = ''

    const request = client.request(
      url,
      { method: 'GET', headers },
      response => {
        response.on('data', chunk => {
          body += chunk.toString('utf8')
        })

        response.on('end', () => {
          if ((response.statusCode ?? 0) >= 200 && (response.statusCode ?? 0) < 300) {
            try {
              resolve(JSON.parse(body))
            } catch {
              reject(new Error(`Invalid JSON response from ${endpoint}`))
            }
            return
          }

          reject(new Error(`HTTP ${response.statusCode ?? 0} - ${body}`))
        })
      })

    request.on('error', error => {
      reject(error)
    })

    request.end()
  })
}

function requestJsonPost(endpoint: string, headers: Record<string, string>, body: unknown) {
  return new Promise<any>((resolve, reject) => {
    const url = new URL(endpoint)
    const client = url.protocol === 'https:' ? https : http
    const payload = JSON.stringify(body ?? {})

    const request = client.request(
      url,
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      response => {
        let text = ''
        response.on('data', chunk => {
          text += chunk.toString('utf8')
        })
        response.on('end', () => {
          if ((response.statusCode ?? 0) >= 200 && (response.statusCode ?? 0) < 300) {
            try {
              resolve(JSON.parse(text))
            } catch {
              reject(new Error(`Invalid JSON response from ${endpoint}`))
            }
            return
          }

          reject(new Error(`HTTP ${response.statusCode ?? 0} - ${text}`))
        })
      }
    )

    request.on('error', error => {
      reject(error)
    })

    request.write(payload)
    request.end()
  })
}

ipcMain.handle('provider:list-models', async (_event, request: { type: string; apiKey: string; baseUrl: string }) => {
  const type = request?.type === 'anthropic' ? 'anthropic' : request?.type === 'google' ? 'google' : request?.type === 'openai-responses' ? 'openai-responses' : 'openai'
  if (!request?.baseUrl) {
    throw new Error('Invalid provider model sync request')
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  if ((type === 'openai' || type === 'openai-responses') && request.apiKey) {
    headers.Authorization = `Bearer ${request.apiKey}`
  } else if (type === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01'
    if (request.apiKey) {
      headers['x-api-key'] = request.apiKey
    }
  } else if (type === 'google' && request.apiKey) {
    headers['x-goog-api-key'] = request.apiKey
  }

  const endpoints = buildModelListEndpoints(type, request.baseUrl)
  let lastError: Error | null = null

  for (const endpoint of endpoints) {
    try {
      return await requestJson(endpoint, headers)
    } catch (error: any) {
      lastError = error instanceof Error ? error : new Error(String(error))
    }
  }

  const attempted = endpoints.join(' | ')
  throw new Error(
    `${type} model sync failed after trying: ${attempted}${lastError ? `; last error: ${lastError.message}` : ''}`
  )
})

ipcMain.handle('provider:create-embedding', async (_event, request: { type: string; apiKey: string; baseUrl: string; model: string; text: string }) => {
  const type = request?.type === 'anthropic' ? 'anthropic' : request?.type === 'google' ? 'google' : request?.type === 'openai-responses' ? 'openai-responses' : 'openai'
  if (!request?.baseUrl || !request?.model || typeof request?.text !== 'string') {
    throw new Error('Invalid provider embedding request')
  }

  if (type === 'anthropic') {
    throw new Error('Anthropic does not currently expose a supported embedding endpoint in this app')
  }

  const normalizedBase = request.baseUrl.replace(/\/+$/, '')
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  if (type === 'google') {
    if (request.apiKey) {
      headers['x-goog-api-key'] = request.apiKey
    }
    const endpoint = `${normalizedBase}/v1beta/models/${request.model}:embedContent`
    try {
      return await requestJsonPost(endpoint, headers, {
        content: { parts: [{ text: request.text }] },
      })
    } catch (error: any) {
      throw new Error(`Google embedding request failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const endpoints = [
    `${normalizedBase}/embeddings`,
    normalizedBase.endsWith('/v1') ? `${normalizedBase.replace(/\/v1$/, '')}/v1/embeddings` : `${normalizedBase}/v1/embeddings`,
  ]

  if (request.apiKey) {
    headers.Authorization = `Bearer ${request.apiKey}`
  }

  let lastError: Error | null = null
  for (const endpoint of endpoints) {
    try {
      return await requestJsonPost(endpoint, headers, {
        model: request.model,
        input: request.text,
      })
    } catch (error: any) {
      lastError = error instanceof Error ? error : new Error(String(error))
    }
  }

  throw new Error(
    `embedding request failed after trying: ${endpoints.join(' | ')}${lastError ? `; last error: ${lastError.message}` : ''}`
  )
})
