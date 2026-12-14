import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NETWORK_RETRY_DELAYS_MS, submitRoundtableRegistration, SurveyApiError } from './surveyApi'

const payload = {
  clientMeta: {},
  companyName: 'Công ty CWI',
  email: 'an@company.com',
  fullName: 'Nguyễn Văn An',
  phone: '0901234567',
}

const created = () => new Response(JSON.stringify({ data: { registrationId: 'r-1', registeredAt: '2026-12-14T00:00:00.000Z' } }), { status: 201 })
const totalDelay = NETWORK_RETRY_DELAYS_MS.reduce((sum, ms) => sum + ms, 0)

describe('registration sent again when the request never reached the server', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.useFakeTimers()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('succeeds on a later attempt with the same body and idempotency key', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Load failed')).mockResolvedValueOnce(created())

    const result = submitRoundtableRegistration(payload, 'key-1')
    await vi.advanceTimersByTimeAsync(totalDelay)

    await expect(result).resolves.toMatchObject({ registrationId: 'r-1' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const [first, second] = fetchMock.mock.calls.map(([, init]) => init as RequestInit)
    expect(second.body).toBe(first.body)
    expect(new Headers(second.headers).get('idempotency-key')).toBe('key-1')
  })

  it('gives up after the retries with the unstable-connection message', async () => {
    fetchMock.mockRejectedValue(new TypeError('Load failed'))

    const result = submitRoundtableRegistration(payload, 'key-2')
    const settled = result.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(totalDelay)

    const error = await settled
    expect(error).toBeInstanceOf(SurveyApiError)
    expect((error as SurveyApiError).code).toBe('network_error')
    expect((error as SurveyApiError).message).toContain('không đóng trang')
    expect(fetchMock).toHaveBeenCalledTimes(NETWORK_RETRY_DELAYS_MS.length + 1)
  })

  it('does not send again when the server answered', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: 'validation_error', message: 'Email không hợp lệ.' } }), { status: 422 }))

    await expect(submitRoundtableRegistration(payload, 'key-3')).rejects.toMatchObject({ status: 422 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
