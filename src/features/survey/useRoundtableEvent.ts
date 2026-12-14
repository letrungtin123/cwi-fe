import { useEffect, useState } from 'react'
import { t } from '@/i18n'
import { getRoundtableEvent, type RoundtableEvent } from './surveyApi'

export type RoundtableEventDetail = { label: string; value: string }

// After a failed load (no connection, unstable mobile network) the details are loaded again
// after these delays, and as soon as the device is back online.
const EVENT_RETRY_DELAYS_MS = [3000, 8000]

// Time and location are entered by an admin on the dashboard for the
// Roundtable that is currently open for registration.
export function useRoundtableEventDetails(active: boolean): RoundtableEventDetail[] {
  const [event, setEvent] = useState<RoundtableEvent | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    let loaded = false
    let retries = 0
    let retryTimer: number | undefined

    const load = () => {
      window.clearTimeout(retryTimer)
      getRoundtableEvent(controller.signal)
        .then((next) => {
          loaded = true
          setEvent(next)
          setStatus('ready')
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setStatus('failed')
          if (retries < EVENT_RETRY_DELAYS_MS.length) retryTimer = window.setTimeout(load, EVENT_RETRY_DELAYS_MS[retries++])
        })
    }
    const loadWhenOnline = () => {
      if (!loaded) load()
    }

    setStatus('loading')
    load()
    window.addEventListener('online', loadWhenOnline)
    return () => {
      controller.abort()
      window.clearTimeout(retryTimer)
      window.removeEventListener('online', loadWhenOnline)
    }
  }, [active])

  // Display labels, translated at render (the hook runs during render). The
  // admin-entered time and location are shown as entered; "Đang cập nhật" means the admin
  // has not entered them yet, a failed load says so.
  const fallback = status === 'loading'
    ? t('Đang tải...')
    : status === 'failed' ? t('Chưa tải được (kiểm tra kết nối)') : t('Đang cập nhật')
  return [
    { label: t('Thời gian'), value: event?.eventTime || fallback },
    { label: t('Địa điểm'), value: event?.eventLocation || fallback },
  ]
}
