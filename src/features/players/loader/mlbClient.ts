export interface ClientOptions {
  /** Default https://statsapi.mlb.com */
  baseUrl?: string
  /** Injected for tests. Defaults to the global fetch. */
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  /** Source of jitter in [0, 1). Defaults to Math.random. */
  random?: () => number
  /** Default 4 */
  maxConcurrency?: number
  /** Minimum delay between request starts. Default 100 */
  minDelayMs?: number
  /** Total attempts per request, including the first. Default 5 */
  maxAttempts?: number
  /** First backoff delay. Default 500 */
  baseBackoffMs?: number
  /** Upper bound for a computed backoff or Retry-After wait. Default 60000 */
  maxBackoffMs?: number
  userAgent?: string
}

export interface MlbClient {
  getJson<T>(path: string, query?: Record<string, string | number>): Promise<T>
}

export const DEFAULT_BASE_URL = 'https://statsapi.mlb.com'
export const DEFAULT_USER_AGENT = 'dyne-player-loader/0.1 (non-commercial)'

export class MlbHttpError extends Error {
  readonly status: number
  readonly url: string
  constructor(status: number, url: string, message?: string) {
    super(message ?? `MLB API request failed with HTTP ${status}: ${url}`)
    this.name = 'MlbHttpError'
    this.status = status
    this.url = url
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599)
}

/** Parses a Retry-After header (delta seconds or HTTP date) into milliseconds. */
export function parseRetryAfter(value: string | null | undefined, nowMs: number): number | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  if (trimmed === '') return null
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000)
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return null
  return Math.max(0, date - nowMs)
}

export function createMlbClient(opts: ClientOptions = {}): MlbClient {
  const baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
  const doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis)
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const now = opts.now ?? (() => Date.now())
  const random = opts.random ?? Math.random
  const maxConcurrency = Math.max(1, opts.maxConcurrency ?? 4)
  const minDelayMs = Math.max(0, opts.minDelayMs ?? 100)
  const maxAttempts = Math.max(1, opts.maxAttempts ?? 5)
  const baseBackoffMs = opts.baseBackoffMs ?? 500
  const maxBackoffMs = opts.maxBackoffMs ?? 60_000
  const userAgent = opts.userAgent ?? DEFAULT_USER_AGENT

  // ---- Queue: bounded concurrency and spacing between request starts ----
  let inFlight = 0
  let nextStartAt = Number.NEGATIVE_INFINITY
  const waiters: Array<() => void> = []

  async function acquire(): Promise<void> {
    if (inFlight >= maxConcurrency) {
      // The releasing task hands its slot to us, so inFlight is not decremented in between.
      await new Promise<void>((resolve) => waiters.push(resolve))
    } else {
      inFlight++
    }
    // Reserve a start time synchronously so concurrent callers are spaced apart.
    const current = now()
    const startAt = Math.max(current, nextStartAt)
    nextStartAt = startAt + minDelayMs
    const wait = startAt - current
    if (wait > 0) await sleep(wait)
  }

  function release(): void {
    const next = waiters.shift()
    if (next) next()
    else inFlight--
  }

  function backoffMs(attempt: number): number {
    const exp = baseBackoffMs * 2 ** (attempt - 1)
    // Equal jitter: between half and the full exponential delay.
    return Math.min(maxBackoffMs, Math.round(exp * (0.5 + random() * 0.5)))
  }

  function buildUrl(path: string, query?: Record<string, string | number>): string {
    const url = new URL(baseUrl + (path.startsWith('/') ? path : `/${path}`))
    if (query) {
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value))
    }
    return url.toString()
  }

  async function attemptOnce<T>(url: string): Promise<{ ok: true; value: T } | { ok: false; error: Error; retryable: boolean; waitMs: number | null }> {
    await acquire()
    try {
      let response: Response
      try {
        response = await doFetch(url, { headers: { 'User-Agent': userAgent, Accept: 'application/json' } })
      } catch (cause) {
        const error = cause instanceof Error ? cause : new Error(String(cause))
        return { ok: false, error, retryable: true, waitMs: null }
      }
      if (response.ok) {
        try {
          return { ok: true, value: (await response.json()) as T }
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause)
          return { ok: false, error: new Error(`Invalid JSON from ${url}: ${message}`), retryable: false, waitMs: null }
        }
      }
      return {
        ok: false,
        error: new MlbHttpError(response.status, url),
        retryable: isRetryableStatus(response.status),
        waitMs: parseRetryAfter(response.headers.get('Retry-After'), now()),
      }
    } finally {
      release()
    }
  }

  async function getJson<T>(path: string, query?: Record<string, string | number>): Promise<T> {
    const url = buildUrl(path, query)
    let lastError: Error = new Error(`No attempts made: ${url}`)
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const result = await attemptOnce<T>(url)
      if (result.ok) return result.value
      lastError = result.error
      if (!result.retryable || attempt === maxAttempts) throw lastError
      const wait = result.waitMs !== null ? Math.min(result.waitMs, maxBackoffMs) : backoffMs(attempt)
      await sleep(wait)
    }
    throw lastError
  }

  return { getJson }
}
