import type { DragEndEvent } from '@dnd-kit/core'
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useOnline } from '../hooks/useOnline'
import { usePageTitle } from '../hooks/usePageTitle'
import type { FeedbackPayload } from '../lib/api'
import { createList, getLists, submitFeedback } from '../lib/api'
import type { ApiList } from '../types'
import { CreateListCard } from './CreateListCard'
import './DashboardScreen.css'
import { FeedbackSheet } from './FeedbackSheet'
import { SettingsSheet } from './SettingsSheet'
import { SortableListCard } from './SortableListCard'
import { Toast } from './Toast'

function loadOrder(userId: string): string[] | null {
  try {
    const raw = localStorage.getItem(`list-order-${userId}`)
    return raw ? (JSON.parse(raw) as string[]) : null
  } catch {
    return null
  }
}

function saveOrder(userId: string, ids: string[]) {
  localStorage.setItem(`list-order-${userId}`, JSON.stringify(ids))
}

function applyOrder(lists: ApiList[], order: string[] | null): ApiList[] {
  if (!order) return lists
  const map = new Map(lists.map((l) => [l.id, l]))
  const sorted = order.flatMap((id) => (map.has(id) ? [map.get(id)!] : []))
  const rest = lists.filter((l) => !order.includes(l.id))
  return [...sorted, ...rest]
}

function loadDashboardCache(userId: string): ApiList[] | null {
  try {
    const raw = localStorage.getItem(`cqs_dashboard_cache_${userId}`)
    return raw ? (JSON.parse(raw) as ApiList[]) : null
  } catch {
    return null
  }
}

function saveDashboardCache(userId: string, lists: ApiList[]) {
  try {
    localStorage.setItem(`cqs_dashboard_cache_${userId}`, JSON.stringify(lists))
  } catch {
    return
  }
}

export function DashboardScreen() {
  const { user, getToken } = useAuth()
  const navigate = useNavigate()
  const [lists, setLists] = useState<ApiList[] | null>(null)
  const [fetchError, setFetchError] = useState(false)
  const isOffline = !useOnline()
  usePageTitle(undefined)
  const [toast, setToast] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false)

  const defaultList = lists?.find((l) => l.is_default) ?? null

  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3000)
    return () => clearTimeout(id)
  }, [toast])

  const fetchLists = useCallback(
    async (silent = false) => {
      const cached = loadDashboardCache(user!.id)
      if (cached) {
        const ordered = applyOrder(cached, loadOrder(user!.id))
        setLists(ordered)
      } else if (!silent) {
        setLists(null)
        setFetchError(false)
      }
      try {
        const data = (await getLists(getToken)) as ApiList[]
        const ordered = applyOrder(data, loadOrder(user!.id))
        setLists(ordered)
        saveDashboardCache(user!.id, data)
      } catch {
        if (!cached && !silent) setFetchError(true)
      }
    },
    [getToken, user],
  )

  const handleFeedbackSubmit = useCallback(
    async (payload: FeedbackPayload) => {
      if (isOffline) {
        setToast('No se pudo enviar el feedback')
        return
      }
      setFeedbackSubmitting(true)
      try {
        await submitFeedback(getToken, payload)
        setFeedbackOpen(false)
        setToast('Feedback enviado')
      } catch {
        setToast('No se pudo enviar el feedback')
      } finally {
        setFeedbackSubmitting(false)
      }
    },
    [getToken, isOffline],
  )

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event
      if (!over || active.id === over.id) return
      setLists((prev) => {
        if (!prev) return prev
        const oldIndex = prev.findIndex((l) => l.id === active.id)
        const newIndex = prev.findIndex((l) => l.id === over.id)
        const next = arrayMove(prev, oldIndex, newIndex)
        saveOrder(
          user!.id,
          next.map((l) => l.id),
        )
        return next
      })
    },
    [user],
  )

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 5 },
    }),
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional: shows cached data synchronously while fresh fetch is in flight
    void fetchLists()
  }, [fetchLists])

  const handleCreate = useCallback(
    async (name: string, emoji: string, createKey: string) => {
      if (isOffline) {
        setToast('No disponible sin conexión')
        return false
      }
      try {
        await createList(getToken, { name, emoji }, createKey)
      } catch {
        setToast('No se pudo confirmar si se creó la lista')
        return false
      }
      await fetchLists()
      return true
    },
    [getToken, fetchLists, isOffline],
  )

  if (fetchError) {
    return (
      <div className="dashboard-screen dashboard-screen--centered">
        <p style={{ margin: 0, color: 'var(--ink-2)' }}>
          No se pudieron cargar tus listas
        </p>
        <button
          className="dashboard-screen__retry"
          onClick={() => void fetchLists()}
        >
          Reintentar
        </button>
      </div>
    )
  }

  if (lists === null) {
    return (
      <div
        role="status"
        aria-label="Cargando"
        className="dashboard-screen dashboard-screen--centered"
      >
        <span className="dashboard-screen__spinner" />
      </div>
    )
  }

  return (
    <div className="dashboard-screen">
      <header className="dashboard-screen__header">
        <h1 className="dashboard-screen__title">Tus listas</h1>
        <button
          className="dashboard-screen__avatar"
          onClick={() => setSettingsOpen(true)}
          aria-label="Ajustes"
          aria-haspopup="dialog"
        >
          {user?.photoUrl ? (
            <img src={user.photoUrl} alt={user.displayName} />
          ) : (
            <span>{user?.displayName?.[0] ?? '?'}</span>
          )}
        </button>
      </header>
      <main className="dashboard-screen__lists">
        {lists.length === 0 ? (
          <div className="dashboard-screen__empty">
            <CreateListCard isFirst onCreate={handleCreate} />
          </div>
        ) : (
          <section className="dashboard-screen__panel">
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={lists.map((l) => l.id)}
                strategy={verticalListSortingStrategy}
              >
                {lists.map((list) => (
                  <SortableListCard
                    key={list.id}
                    list={list}
                    onClick={() => navigate(`/lists/${list.id}`)}
                  />
                ))}
              </SortableContext>
            </DndContext>
            <CreateListCard onCreate={handleCreate} />
          </section>
        )}
      </main>
      {feedbackOpen && (
        <FeedbackSheet
          defaultEmail={user?.email}
          isSubmitting={feedbackSubmitting}
          onSubmit={(payload) => void handleFeedbackSubmit(payload)}
          onClose={() => setFeedbackOpen(false)}
        />
      )}
      {settingsOpen && (
        <SettingsSheet
          defaultListName={defaultList?.name ?? null}
          onFeedback={() => {
            setSettingsOpen(false)
            setFeedbackOpen(true)
          }}
          onToast={setToast}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </div>
  )
}
