import { useEffect } from 'react'
import {
  getPreference,
  resolve,
  subscribe,
  type ThemePreference,
} from '../lib/theme'

const META_THEME_COLOR = { light: '#EEF1F5', dark: '#252731' } as const

function apply(pref: ThemePreference, systemDark: boolean) {
  const root = document.documentElement
  root.classList.toggle('theme-light', pref === 'light')
  root.classList.toggle('theme-dark', pref === 'dark')
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', META_THEME_COLOR[resolve(pref, systemDark)])
}

export function ThemeManager({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const applyCurrent = () => apply(getPreference(), mq.matches)
    applyCurrent()
    mq.addEventListener('change', applyCurrent)
    const unsubscribe = subscribe(applyCurrent)
    return () => {
      mq.removeEventListener('change', applyCurrent)
      unsubscribe()
    }
  }, [])
  return <>{children}</>
}
