import { ipcMain } from 'electron'
import { URL } from 'url'

export function registerNetIpc() {
  ipcMain.handle('net:fetch', async (_event, url: string) => {
    let parsed: URL
    try {
      parsed = new URL(String(url || '').trim())
    } catch {
      throw new Error('Invalid URL')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http(s) URLs are allowed')
    }
    const response = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(15000),
      headers: { 'user-agent': 'StoryGenerator/1.0' },
    })
    if (!response.ok) throw new Error(`Request failed: ${response.status}`)
    const text = await response.text()
    return text.slice(0, 40000)
  })
}
