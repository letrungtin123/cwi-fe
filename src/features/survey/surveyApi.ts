import { getLang, t } from '@/i18n'
import { readSurveySourceCode } from './surveySource'
import type { SurveySubmissionPayload } from './surveySubmissionPayload'

// Without VITE_CWI_API_BASE_URL a production build calls its own origin (/api); only the dev
// server falls back to the local backend.
const apiBaseUrl = (import.meta.env.VITE_CWI_API_BASE_URL ?? (import.meta.env.DEV ? 'http://localhost:8088' : '')).replace(/\/+$/, '')

function apiUrl(path: string) {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const baseUrl = apiBaseUrl.replace(/\/api$/i, '')
  return `${baseUrl}${normalizedPath}`
}

function positiveEnvNumber(value: string | undefined, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

const submitTimeoutMs = positiveEnvNumber(import.meta.env.VITE_CWI_SUBMIT_TIMEOUT_MS, 15000)
const reportRequestTimeoutMs = positiveEnvNumber(import.meta.env.VITE_CWI_REPORT_REQUEST_TIMEOUT_MS, 15000)

export type ReportJobStatusValue = 'pending' | 'queued' | 'queued_ai' | 'generating' | 'generating_ai' | 'rendering_assets' | 'generating_pdf' | 'html_ready' | 'completed' | 'failed' | 'skipped' | 'sent'

export type ReportEmailStatus = 'not_sent' | 'queued' | 'sending' | 'sent' | 'failed' | 'unknown'

// resultDeferred: report generation is paused in the dashboard, so the report is
// emailed within deferredResultDays instead of appearing on the waiting page.
type ReportDeferral = {
  deferredResultDays?: number | null
  resultDeferred?: boolean
}

export type SurveyReportAccess = ReportDeferral & {
  accessToken: string
  accessTokenExpiresAt: string
  jobId: string
  status: ReportJobStatusValue
}

export type ReportJobStatusResult = ReportDeferral & {
  createdAt: string
  emailStatus: ReportEmailStatus
  htmlAvailable: boolean
  jobId: string
  pdfAvailable: boolean
  reportType: 'anonymous' | 'personalized'
  status: ReportJobStatusValue
  updatedAt: string
}

export function deferredResultDays(result: ReportDeferral | null | undefined) {
  return result?.resultDeferred ? result.deferredResultDays ?? 7 : null
}

export type SurveySubmitResult = {
  deduplicated: boolean
  report: SurveyReportAccess | null
  submissionId: string
  submittedAt: string
}

type EventRegistrationPayload = {
  clientMeta: Record<string, unknown>
  email: string
  fullName: string
  position?: string
  surveySubmissionIdempotencyKey?: string
}

// Every Roundtable registration carries phone and company, from the landing
// form or from the survey contact details.
export type RoundtableRegistrationPayload = EventRegistrationPayload & {
  companyName: string
  phone: string
}

export type RoundtableRegistrationResult = {
  deduplicated: boolean
  linkedSubmissionId: string | null
  registrationId: string
  registeredAt: string
}

export type RoundtableRegistrationStatusResult = {
  quarter?: string
  registered: boolean
}

export type RoundtableEvent = {
  eventLocation: string | null
  eventTime: string | null
  quarter: string
}

export type WebinarRegistrationPayload = EventRegistrationPayload & {
  companyName?: string
  phone?: string
  speakerQuestion?: string
}
export type WebinarRegistrationResult = RoundtableRegistrationResult
export type WebinarRegistrationStatusResult = RoundtableRegistrationStatusResult

type ApiSuccess<T> = {
  data: T
}

type ApiFailure = {
  error?: {
    code?: string
    details?: unknown
    message?: string
  }
}

export class SurveyApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'SurveyApiError'
    this.status = status
    this.code = code
  }
}

function createClientIdempotencyKey(prefix: string) {
  if (crypto.randomUUID) return `${prefix}:${crypto.randomUUID()}`
  const random = Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, '0')).join('')
  return `${prefix}:${Date.now()}:${random}`
}

export function createSurveySubmissionIdempotencyKey() {
  return createClientIdempotencyKey('cwi-fe-landing-page')
}

export function createRoundtableRegistrationIdempotencyKey() {
  return createClientIdempotencyKey('cwi-fe-landing-page-roundtable')
}

export function createWebinarRegistrationIdempotencyKey() {
  return createClientIdempotencyKey('cwi-fe-landing-page-webinar')
}

function getFriendlyError(status: number, code: string, message: string) {
  if (code === 'survey_version_mismatch') return t('Bộ câu hỏi khảo sát vừa được cập nhật. Vui lòng tải lại trang và thực hiện lại khảo sát.')
  if (status === 422) return t('Một số thông tin chưa đúng định dạng. Vui lòng kiểm tra lại và gửi lại.')
  if (status === 409 && code.startsWith('roundtable')) return t('Đăng ký CEO Roundtable này đã được ghi nhận trước đó.')
  if (status === 409 && code.startsWith('webinar')) return t('Đăng ký Webinar này đã được ghi nhận trước đó.')
  if (status === 409) return t('Kết quả này đã được ghi nhận trước đó.')
  if (status >= 500) return t('Hệ thống đang bận, vui lòng thử gửi lại sau ít phút.')
  return message || t('Không thể gửi dữ liệu lúc này.')
}

async function parseApiResponse<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as ApiSuccess<T> | ApiFailure | null

  if (!response.ok) {
    const error = body && 'error' in body ? body.error : undefined
    const code = error?.code ?? 'request_failed'
    throw new SurveyApiError(response.status, code, getFriendlyError(response.status, code, error?.message ?? ''))
  }

  if (!body || !('data' in body)) {
    throw new SurveyApiError(response.status, 'invalid_response', t('Phản hồi từ hệ thống không hợp lệ.'))
  }

  return body.data
}

function toNetworkError(error: unknown, timeoutMessage: string, networkMessage: string) {
  if (error instanceof SurveyApiError) return error
  if (error instanceof DOMException && error.name === 'AbortError') {
    return new SurveyApiError(408, 'request_timeout', timeoutMessage)
  }
  return new SurveyApiError(0, 'network_error', networkMessage)
}

// Waits before sending again a request that never reached the server. Exported for tests.
export const NETWORK_RETRY_DELAYS_MS = [1500, 3000]

function wait(ms: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, ms))
}

// A request that never reached the server (no connection, an unstable mobile network, the
// app sent to the background) is sent again with the same body and idempotency key, so the
// server keeps a single submission or registration. Timeouts and server answers are final.
async function postWithNetworkRetry<T>(path: string, body: string, idempotencyKey: string, timeoutMessage: string, networkMessage: string): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => controller.abort(), submitTimeoutMs)
    try {
      const response = await fetch(apiUrl(path), {
        body,
        headers: {
          'content-type': 'application/json',
          'idempotency-key': idempotencyKey,
          'x-cwi-source': 'cwi-fe-landing-page',
        },
        method: 'POST',
        signal: controller.signal,
      })
      return await parseApiResponse<T>(response)
    } catch (error) {
      const failure = toNetworkError(error, timeoutMessage, networkMessage)
      if (failure.code !== 'network_error' || attempt >= NETWORK_RETRY_DELAYS_MS.length) throw failure
    } finally {
      window.clearTimeout(timeoutId)
    }
    await wait(NETWORK_RETRY_DELAYS_MS[attempt])
  }
}

export async function submitSurveySubmission(payload: SurveySubmissionPayload, idempotencyKey: string): Promise<SurveySubmitResult> {
  return postWithNetworkRetry<SurveySubmitResult>(
    '/api/v1/survey-submissions',
    JSON.stringify({ ...payload, idempotencyKey }),
    idempotencyKey,
    t('Gửi dữ liệu quá thời gian chờ. Vui lòng thử lại.'),
    t('Mạng của Anh/Chị đang không ổn định nên chưa gửi được kết quả. Câu trả lời vẫn được giữ: Anh/Chị vui lòng không đóng trang, kiểm tra kết nối rồi bấm lại.'),
  )
}

export async function submitRoundtableRegistration(payload: RoundtableRegistrationPayload, idempotencyKey: string): Promise<RoundtableRegistrationResult> {
  return postWithNetworkRetry<RoundtableRegistrationResult>(
    '/api/v1/roundtable-registrations',
    // Every Roundtable registration (landing form or end of the survey) is credited to the
    // invitation source this browser remembers, and records the language it was shown in.
    JSON.stringify({ ...payload, idempotencyKey, language: getLang(), sourceCode: readSurveySourceCode() ?? undefined }),
    idempotencyKey,
    t('Gửi đăng ký quá thời gian chờ. Vui lòng thử lại.'),
    t('Mạng của Anh/Chị đang không ổn định nên chưa gửi được đăng ký. Thông tin đã nhập vẫn được giữ: Anh/Chị vui lòng không đóng trang, kiểm tra kết nối rồi bấm lại.'),
  )
}

export async function checkRoundtableRegistration(email: string, signal?: AbortSignal): Promise<RoundtableRegistrationStatusResult> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), Number.isFinite(submitTimeoutMs) ? submitTimeoutMs : 15000)
  const abortFromCaller = () => controller.abort()
  signal?.addEventListener('abort', abortFromCaller, { once: true })

  try {
    const response = await fetch(apiUrl('/api/v1/roundtable-registrations/check'), {
      body: JSON.stringify({ email }),
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'x-cwi-source': 'cwi-fe-landing-page',
      },
      method: 'POST',
      signal: controller.signal,
    })

    return await parseApiResponse<RoundtableRegistrationStatusResult>(response)
  } catch (error) {
    throw toNetworkError(error, t('Kiểm tra đăng ký quá thời gian chờ. Vui lòng thử lại.'), t('Không thể kiểm tra đăng ký Roundtable lúc này.'))
  } finally {
    signal?.removeEventListener('abort', abortFromCaller)
    window.clearTimeout(timeoutId)
  }
}

type Bilingual = { en: string; vi: string }

// The quarter cards under the survey intro, as edited in the dashboard ("Quý khảo sát").
export type SurveyQuarterCard = {
  description: Bilingual
  // Relative to the API (null: the page shows its own picture for that quarter).
  imageUrl: string | null
  // The newest quarter shown; its card is highlighted.
  isCurrent: boolean
  label: Bilingual
  surveyVersion: string
  title: Bilingual
}

export type SurveyQuarterList = {
  page: { description: Bilingual; kicker: Bilingual; title: Bilingual }
  quarters: SurveyQuarterCard[]
}

export async function getSurveyQuarters(signal?: AbortSignal): Promise<SurveyQuarterList> {
  const response = await fetch(apiUrl('/api/v1/public/survey-quarters'), {
    headers: { accept: 'application/json', 'x-cwi-source': 'cwi-fe-landing-page' },
    signal,
  })
  return parseApiResponse<SurveyQuarterList>(response)
}

export function surveyQuarterImageUrl(path: string) {
  return apiUrl(path)
}

// Time and location entered by an admin for the Roundtable open for registration.
export async function getRoundtableEvent(signal?: AbortSignal): Promise<RoundtableEvent> {
  const response = await fetch(apiUrl('/api/v1/roundtable-registrations/event'), {
    cache: 'no-store',
    headers: { accept: 'application/json', 'x-cwi-source': 'cwi-fe-landing-page' },
    signal,
  })
  return parseApiResponse<RoundtableEvent>(response)
}

export async function submitWebinarRegistration(payload: WebinarRegistrationPayload, idempotencyKey: string): Promise<WebinarRegistrationResult> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), Number.isFinite(submitTimeoutMs) ? submitTimeoutMs : 15000)

  try {
    const response = await fetch(apiUrl('/api/v1/webinar-registrations'), {
      body: JSON.stringify({ ...payload, idempotencyKey }),
      headers: {
        'content-type': 'application/json',
        'idempotency-key': idempotencyKey,
        'x-cwi-source': 'cwi-fe-landing-page',
      },
      method: 'POST',
      signal: controller.signal,
    })

    return await parseApiResponse<WebinarRegistrationResult>(response)
  } catch (error) {
    throw toNetworkError(error, t('Gửi đăng ký quá thời gian chờ. Vui lòng thử lại.'), t('Không kết nối được hệ thống đăng ký Webinar. Vui lòng kiểm tra kết nối và thử lại.'))
  } finally {
    window.clearTimeout(timeoutId)
  }
}

export async function checkWebinarRegistration(email: string, signal?: AbortSignal): Promise<WebinarRegistrationStatusResult> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), Number.isFinite(submitTimeoutMs) ? submitTimeoutMs : 15000)
  const abortFromCaller = () => controller.abort()
  signal?.addEventListener('abort', abortFromCaller, { once: true })

  try {
    const response = await fetch(apiUrl('/api/v1/webinar-registrations/check'), {
      body: JSON.stringify({ email }),
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'x-cwi-source': 'cwi-fe-landing-page',
      },
      method: 'POST',
      signal: controller.signal,
    })

    return await parseApiResponse<WebinarRegistrationStatusResult>(response)
  } catch (error) {
    throw toNetworkError(error, t('Kiểm tra đăng ký quá thời gian chờ. Vui lòng thử lại.'), t('Không thể kiểm tra đăng ký Webinar lúc này.'))
  } finally {
    signal?.removeEventListener('abort', abortFromCaller)
    window.clearTimeout(timeoutId)
  }
}

export async function getReportJobStatus(jobId: string, accessToken: string, signal?: AbortSignal): Promise<ReportJobStatusResult> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), Number.isFinite(reportRequestTimeoutMs) ? reportRequestTimeoutMs : 15000)
  const abortFromCaller = () => controller.abort()
  signal?.addEventListener('abort', abortFromCaller, { once: true })

  try {
    const response = await fetch(apiUrl(`/api/v1/public/report-jobs/${encodeURIComponent(jobId)}/status`), {
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        'x-cwi-report-token': accessToken,
      },
      signal: controller.signal,
    })
    return await parseApiResponse<ReportJobStatusResult>(response)
  } catch (error) {
    throw toNetworkError(error, t('Chưa thể kiểm tra trạng thái báo cáo. Vui lòng thử lại.'), t('Không thể kết nối để kiểm tra báo cáo. Vui lòng thử lại.'))
  } finally {
    signal?.removeEventListener('abort', abortFromCaller)
    window.clearTimeout(timeoutId)
  }
}

export async function getReportHtml(jobId: string, accessToken: string, signal?: AbortSignal): Promise<string> {
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), Number.isFinite(reportRequestTimeoutMs) ? reportRequestTimeoutMs : 15000)
  const abortFromCaller = () => controller.abort()
  signal?.addEventListener('abort', abortFromCaller, { once: true })

  try {
    const response = await fetch(apiUrl(`/api/v1/public/report-jobs/${encodeURIComponent(jobId)}/html`), {
      cache: 'no-store',
      headers: {
        accept: 'text/html',
        'x-cwi-report-token': accessToken,
      },
      signal: controller.signal,
    })

    if (!response.ok) {
      await parseApiResponse<never>(response)
    }

    const contentLength = Number(response.headers.get('content-length') ?? 0)
    if (contentLength > 8 * 1024 * 1024) {
      throw new SurveyApiError(502, 'report_too_large', t('Báo cáo có kích thước không hợp lệ. Vui lòng thử lại sau.'))
    }

    const html = await response.text()
    if (!html.trim()) throw new SurveyApiError(502, 'empty_report', t('Báo cáo chưa có nội dung. Vui lòng thử lại sau.'))
    if (html.length > 8 * 1024 * 1024) {
      throw new SurveyApiError(502, 'report_too_large', t('Báo cáo có kích thước không hợp lệ. Vui lòng thử lại sau.'))
    }
    return html
  } catch (error) {
    throw toNetworkError(error, t('Tải báo cáo quá thời gian chờ. Vui lòng thử lại.'), t('Không thể tải nội dung báo cáo. Vui lòng thử lại.'))
  } finally {
    signal?.removeEventListener('abort', abortFromCaller)
    window.clearTimeout(timeoutId)
  }
}
