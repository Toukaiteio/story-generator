export type { ProviderProxyRequest, ProviderProxyResponse, ProviderStreamEvent } from './transportTypes'

const nativeFetch = globalThis.fetch.bind(globalThis)

export async function providerFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return nativeFetch(input, init)
}

export function withProviderFetch<T>(factory: () => T): T {
  const originalFetch = globalThis.fetch
  globalThis.fetch = providerFetch
  try {
    return factory()
  } finally {
    globalThis.fetch = originalFetch
  }
}
