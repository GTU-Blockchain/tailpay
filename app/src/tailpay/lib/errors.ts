import { ProxyApiError } from '@/src/api/proxyClient'

export const NETWORK_ERROR_TEXT = 'Couldn’t reach the network. Check your connection and try again.'

/**
 * Text for an error shown on screen. A request that never reached the proxy carries the platform's
 * raw message (e.g. "java.net.UnknownHostException: Unable to resolve host …"), which means nothing
 * to a user: show a plain sentence instead. Other errors already explain themselves.
 */
export function userFacingError(error: unknown, fallback: string): string {
  if (error instanceof ProxyApiError && error.code === 'NETWORK_ERROR') return NETWORK_ERROR_TEXT
  return error instanceof Error && error.message ? error.message : fallback
}
