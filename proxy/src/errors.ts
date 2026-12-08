import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { ApiErrorCode, ApiErrorResponse } from './contract.js'

export class ProxyError extends Error {
  readonly status: ContentfulStatusCode
  readonly code: ApiErrorCode

  constructor(status: ContentfulStatusCode, code: ApiErrorCode, message: string) {
    super(message)
    this.name = 'ProxyError'
    this.status = status
    this.code = code
  }
}

export function jsonError(c: Context, status: ContentfulStatusCode, code: ApiErrorCode, message: string): Response {
  const body: ApiErrorResponse = {
    error: {
      code,
      message,
    },
  }
  return c.json(body, status)
}
