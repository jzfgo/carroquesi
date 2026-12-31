import { useCallback, useState } from 'react'
import { enablePush, type EnablePushResult } from '../lib/push'

type Outcome = EnablePushResult | 'failed'

export function useEnablePush(
  getToken: () => Promise<string>,
  onToast: (message: string) => void,
) {
  const [enabling, setEnabling] = useState(false)

  const enable = useCallback(
    async (beforeToast?: (outcome: Outcome) => Promise<void>) => {
      setEnabling(true)
      const outcome = await enablePush(getToken).catch((): Outcome => 'failed')
      await beforeToast?.(outcome)
      setEnabling(false)
      if (outcome === 'failed') {
        onToast('No se pudieron activar las notificaciones')
      }
    },
    [getToken, onToast],
  )

  return { enabling, enable }
}
