/** How many times one Jira call is tried before its error is passed on. */
export const MAX_ATTEMPTS = 6
/** The longest single wait, whatever Retry-After asks for. */
export const MAX_WAIT_MS = 60_000

interface HttpError {
  response?: {status?: number; headers?: Record<string, string | undefined>}
}

/** Statuses that mean "try again later": rate limited, or Jira briefly unavailable. */
const isRetryable = (error: unknown): boolean => {
  const status = (error as HttpError)?.response?.status
  return status === 429 || status === 503
}

/**
 * The wait Jira asks for, in ms: Retry-After as seconds or as an HTTP date. Without a usable
 * header, exponential backoff from 1 s (1, 2, 4, 8 …). Capped at MAX_WAIT_MS.
 */
export const retryDelayMs = (
  error: unknown,
  attempt: number,
  now: number = Date.now()
): number => {
  const header = (error as HttpError)?.response?.headers?.['retry-after']
  let ms = NaN
  if (header !== undefined && header.trim() !== '') {
    const seconds = Number(header)
    ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now
  }
  if (!Number.isFinite(ms) || ms < 0) ms = 1000 * 2 ** (attempt - 1)
  return Math.min(ms, MAX_WAIT_MS)
}

const sleep = async (ms: number): Promise<void> =>
  new Promise(resolve => setTimeout(resolve, ms))

/**
 * Runs one Jira call, retrying it on 429 or 503 after the wait Jira asks for. Any other error,
 * or the last attempt's error, is passed on unchanged. Each retry is reported through warn.
 */
export async function withRetry<T>(
  label: string,
  call: () => Promise<T>,
  warn: (message: string) => void,
  wait: (ms: number) => Promise<void> = sleep
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call()
    } catch (error: unknown) {
      if (!isRetryable(error) || attempt >= MAX_ATTEMPTS) throw error
      const ms = retryDelayMs(error, attempt)
      warn(
        `${label}: Jira answered ${
          (error as HttpError).response?.status
        }, retrying in ${Math.round(ms / 100) / 10} s (attempt ${
          attempt + 1
        } of ${MAX_ATTEMPTS})`
      )
      await wait(ms)
    }
  }
}
