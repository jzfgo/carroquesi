import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

export function usePushNavigation() {
  const navigate = useNavigate()

  useEffect(() => {
    if (!navigator.serviceWorker) return
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | undefined
      if (data?.type === 'NAVIGATE' && data.url) navigate(data.url)
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () =>
      navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [navigate])
}
