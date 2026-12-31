import { useState } from 'react'
import { canReceivePush, permissionState } from '../lib/push'
import { useEnablePush } from './useEnablePush'

const DISMISSED_KEY = 'push-priming-dismissed'
const DECLINE_MS = 200
const ACCEPT_MS = 600
const LEAVE_MS = 200

export type PushInviteKind = 'ask' | 'declining' | 'enabling' | 'install'

interface Options {
  eligible: boolean
  isIOS: boolean
  isInstalled: boolean
  getToken: () => Promise<string>
  onToast: (message: string) => void
}

function motion(ms: number): Promise<void> {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return Promise.resolve()
  }
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function usePushInvite({
  eligible,
  isIOS,
  isInstalled,
  getToken,
  onToast,
}: Options) {
  const { enable } = useEnablePush(getToken, onToast)
  const [answer, setAnswer] = useState<'declining' | 'enabling' | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [permission, setPermission] = useState(() => permissionState())
  const [enabled, setEnabled] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retired, setRetired] = useState(false)
  const [dismissed, setDismissed] = useState(() =>
    Boolean(localStorage.getItem(DISMISSED_KEY)),
  )

  const leave = () => {
    setLeaving(true)
    return motion(LEAVE_MS)
  }

  const accept = async () => {
    setAnswer('enabling')
    const shown = motion(ACCEPT_MS)
    await enable(async (result) => {
      await shown
      const settled = result !== 'failed' && permissionState() !== 'default'
      if (settled) await leave()
      setRetired(settled)
      setEnabled(result === 'enabled')
      setFailed(result === 'failed')
      setPermission(permissionState())
      setAnswer(null)
      setLeaving(false)
    })
  }

  const dismiss = async () => {
    localStorage.setItem(DISMISSED_KEY, '1')
    if (kind === 'ask') {
      setAnswer('declining')
      await motion(DECLINE_MS)
    }
    await leave()
    setRetired(true)
    setDismissed(true)
  }

  const kind = ((): PushInviteKind | null => {
    if (!eligible || dismissed) return null
    if (answer) return answer
    if (canReceivePush({ isIOS, isInstalled })) {
      return failed || permission === 'default' ? 'ask' : null
    }
    const unanswered = permission === 'default' || permission === 'unsupported'
    return isIOS && unanswered ? 'install' : null
  })()

  return { kind, leaving, enabled, retired, accept, dismiss }
}
