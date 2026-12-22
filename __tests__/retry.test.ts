import {withRetry, retryDelayMs, MAX_ATTEMPTS, MAX_WAIT_MS} from '../src/retry'

const warn = (): void => {}

const httpError = (status: number, retryAfter?: string) =>
  Object.assign(new Error(`status ${status}`), {
    response: {
      status,
      headers: retryAfter === undefined ? {} : {'retry-after': retryAfter}
    }
  })

describe('retryDelayMs', () => {
  it('reads Retry-After seconds', () => {
    expect(retryDelayMs(httpError(429, '7'), 1)).toBe(7000)
  })
  it('reads Retry-After as an HTTP date', () => {
    const now = Date.parse('2026-12-15T04:00:00Z')
    expect(
      retryDelayMs(httpError(429, 'Tue, 15 Dec 2026 04:00:05 GMT'), 1, now)
    ).toBe(5000)
  })
  it('backs off exponentially without a header', () => {
    expect([1, 2, 3].map(a => retryDelayMs(httpError(429), a))).toEqual([
      1000, 2000, 4000
    ])
  })
  it('caps the wait', () => {
    expect(retryDelayMs(httpError(429, '3600'), 1)).toBe(MAX_WAIT_MS)
  })
})

describe('withRetry', () => {
  it('retries a 429 after the wait Jira asks for and returns the result', async () => {
    const waits: number[] = []
    let calls = 0
    const out = await withRetry(
      'RANKER-1',
      async () => {
        calls++
        if (calls < 3) throw httpError(429, '2')
        return 'ok'
      },
      warn,
      async ms => {
        waits.push(ms)
      }
    )
    expect(out).toBe('ok')
    expect(waits).toEqual([2000, 2000])
  })
  it('does not retry other errors', async () => {
    let calls = 0
    await expect(
      withRetry(
        'RANKER-1',
        async () => {
          calls++
          throw httpError(400)
        },
        warn,
        async () => {}
      )
    ).rejects.toThrow('status 400')
    expect(calls).toBe(1)
  })
  it('gives up after MAX_ATTEMPTS and passes the error on', async () => {
    let calls = 0
    await expect(
      withRetry(
        'RANKER-1',
        async () => {
          calls++
          throw httpError(429)
        },
        warn,
        async () => {}
      )
    ).rejects.toThrow('status 429')
    expect(calls).toBe(MAX_ATTEMPTS)
  })
})
