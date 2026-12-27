import type { DragEndEvent } from '@dnd-kit/core'
import {
  DndContext,
  MouseSensor,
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
import { Archive, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useLists } from '../hooks/useLists'
import { useOnline } from '../hooks/useOnline'
import { usePageTitle } from '../hooks/usePageTitle'
import type { FeedbackPayload } from '../lib/api'
import { createList, setDefaultList, submitFeedback } from '../lib/api'
import {
  ARCHIVE_COPY,
  archive,
  unarchive,
  type ArchiveNotice,
} from '../lib/listArchive'
import { CreateList } from './CreateList'
import './DashboardScreen.css'
import { FeedbackSheet } from './FeedbackSheet'
import { ListsLoadState } from './ListsLoadState'
import { SettingsSheet } from './SettingsSheet'
import { SortableListCard } from './SortableListCard'
import { Toast } from './Toast'

export function DashboardScreen() {
  const { user, getToken } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { lists, fetchError, refetch, reorder } = useLists()
  const isOffline = !useOnline()
  usePageTitle(undefined)
  const [toast, setToast] = useState<string | null>(null)
  const [notice, setNotice] = useState(
    () =>
      (location.state as { notice?: ArchiveNotice | null } | null)?.notice ??
      null,
  )
  useEffect(() => {
    if (location.state) navigate('/', { replace: true, state: null })
  }, [location.state, navigate])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false)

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
      reorder((prev) =>
        arrayMove(
          prev,
          prev.findIndex((l) => l.id === active.id),
          prev.findIndex((l) => l.id === over.id),
        ),
      )
    },
    [reorder],
  )

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 5 },
    }),
  )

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
      await refetch()
      return true
    },
    [getToken, refetch, isOffline],
  )

  const handleUndo = async ({ kind, listId, wasDefault }: ArchiveNotice) => {
    setNotice(null)
    if (isOffline) {
      setToast('No disponible sin conexión')
      return
    }
    const undoesArchive = kind === 'archived'
    try {
      await (undoesArchive ? unarchive : archive)(getToken, user!.id, listId)
    } catch {
      setToast(
        undoesArchive
          ? ARCHIVE_COPY.unarchiveFailed
          : ARCHIVE_COPY.archiveFailed,
      )
      return
    }
    if (wasDefault) {
      try {
        await setDefaultList(getToken, listId)
      } catch {
        setToast('No se pudo marcar como predeterminada')
      }
    }
    await refetch()
  }

  if (fetchError || lists === null) {
    return <ListsLoadState failed={fetchError} onRetry={() => void refetch()} />
  }

  const active = lists.filter((list) => !list.archived_at)
  const archivedCount = lists.length - active.length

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
            <CreateList isFirst onCreate={handleCreate} />
          </div>
        ) : (
          <section className="dashboard-screen__panel">
            {active.length === 0 && (
              <div className="dashboard-screen__none-active">
                <h2 className="dashboard-screen__none-active-title">
                  No tienes listas activas
                </h2>
                <p className="dashboard-screen__none-active-lead">
                  Crea una o recupera una archivada.
                </p>
              </div>
            )}
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={active.map((l) => l.id)}
                strategy={verticalListSortingStrategy}
              >
                {active.map((list) => (
                  <SortableListCard
                    key={list.id}
                    list={list}
                    onClick={() => navigate(`/lists/${list.id}`)}
                  />
                ))}
              </SortableContext>
            </DndContext>
            {archivedCount > 0 && (
              <button
                className="list-card dashboard-screen__archived"
                onClick={() => navigate('/archived')}
                aria-label={`Archivadas, ${archivedCount}`}
              >
                <span className="list-card__emoji" aria-hidden>
                  <Archive size={20} />
                </span>
                <span className="list-card__name">Archivadas</span>
                <span className="dashboard-screen__archived-count">
                  {archivedCount}
                  <ChevronRight size={14} aria-hidden />
                </span>
              </button>
            )}
            <CreateList onCreate={handleCreate} />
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
          onFeedback={() => {
            setSettingsOpen(false)
            setFeedbackOpen(true)
          }}
          onToast={setToast}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {notice && (
        <Toast
          message={ARCHIVE_COPY[notice.kind]}
          action={{
            label: 'Deshacer',
            onClick: () => void handleUndo(notice),
          }}
          onDismiss={() => setNotice(null)}
        />
      )}
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </div>
  )
}
