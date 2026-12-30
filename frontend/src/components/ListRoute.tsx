import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useOnline } from '../hooks/useOnline'
import { usePageTitle } from '../hooks/usePageTitle'
import { ApiError, getList } from '../lib/api'
import { loadDashboardCache } from '../lib/dashboardCache'
import type { ArchiveNotice } from '../lib/listArchive'
import { deleteListCopy, loadListCopy } from '../lib/listStore'
import { isNetworkError } from '../lib/networkError'
import type { ApiList } from '../types'
import { ListScreen } from './ListScreen'

type OpenList = Pick<
  ApiList,
  'id' | 'name' | 'emoji' | 'owner_id' | 'is_default' | 'archived_at'
>

async function loadStoredList(
  userId: string,
  listId: string,
): Promise<OpenList | null> {
  const header = (await loadListCopy(listId))?.header
  if (!header) return null
  const onDashboard = loadDashboardCache(userId)?.find((l) => l.id === listId)
  return {
    ...header,
    is_default: onDashboard?.is_default ?? false,
    archived_at: onDashboard?.archived_at ?? null,
  }
}

export function ListRoute() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { getToken, user } = useAuth()
  const userId = user!.id
  const online = useOnline()
  const [list, setList] = useState<OpenList | null>(null)
  const [answeredId, setAnsweredId] = useState<string | null>(null)
  const isAnswered = answeredId === id
  const [failure, setFailure] = useState<{
    listId: string
    reason: 'not_found' | 'forbidden' | 'offline' | 'unknown'
  } | null>(null)
  const error = failure?.listId === id ? failure?.reason : undefined
  usePageTitle(list?.name ?? undefined)

  const loseList = useCallback(
    (listId: string, reason: 'not_found' | 'forbidden') => {
      void deleteListCopy(listId)
      setFailure({ listId, reason })
    },
    [],
  )

  useEffect(() => {
    if (!id || isAnswered) return
    let cancelled = false
    const stored = loadStoredList(userId, id)
    void stored.then((copy) => {
      if (copy && !cancelled) setList((prev) => (prev?.id === id ? prev : copy))
    })
    getList(getToken, id)
      .then((data) => {
        if (cancelled) return
        setList(data as ApiList)
        setAnsweredId(id)
        setFailure(null)
      })
      .catch(async (err: unknown) => {
        const isOpen = (await stored) !== null
        if (cancelled) return
        if (err instanceof ApiError && err.status === 404)
          loseList(id, 'not_found')
        else if (err instanceof ApiError && err.status === 403)
          loseList(id, 'forbidden')
        else if (!isOpen)
          setFailure({
            listId: id,
            reason: isNetworkError(err) ? 'offline' : 'unknown',
          })
      })
    return () => {
      cancelled = true
    }
  }, [id, userId, getToken, loseList, online, isAnswered])

  if (error) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100dvh',
          gap: 12,
        }}
      >
        <p style={{ color: 'var(--ink-2)' }}>
          {error === 'not_found'
            ? 'Lista no encontrada.'
            : error === 'forbidden'
              ? 'No tienes acceso a esta lista.'
              : error === 'offline'
                ? 'Sin conexión. Esta lista se abrirá cuando vuelva la señal.'
                : 'Error al cargar la lista.'}
        </p>
        <button
          onClick={() => navigate('/')}
          style={{
            color: 'var(--accent)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontSize: 'var(--fs-14)',
          }}
        >
          Volver al inicio
        </button>
      </div>
    )
  }

  if (!list) {
    return (
      <div
        role="status"
        aria-label="Cargando"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100dvh',
        }}
      >
        <span
          style={{
            width: 32,
            height: 32,
            borderRadius: '50%',
            border: '3px solid var(--border)',
            borderTopColor: 'var(--accent)',
            animation: 'spin 0.8s linear infinite',
            display: 'block',
          }}
        />
      </div>
    )
  }

  return (
    <ListScreen
      listId={list.id}
      listName={list.name}
      listEmoji={list.emoji}
      listOwnerId={list.owner_id}
      isDefault={list.is_default}
      isArchived={Boolean(list.archived_at)}
      onRename={(newName) =>
        setList((prev) => (prev ? { ...prev, name: newName } : null))
      }
      onSetDefault={(isDefault) =>
        setList((prev) => (prev ? { ...prev, is_default: isDefault } : null))
      }
      onArchived={(wasDefault) => {
        const notice: ArchiveNotice = {
          kind: 'archived',
          listId: list.id,
          wasDefault,
        }
        navigate('/', { replace: true, state: { notice } })
      }}
      onUnarchived={() =>
        setList((prev) => (prev ? { ...prev, archived_at: null } : null))
      }
      onBack={() => navigate(list.archived_at ? '/archived' : '/')}
      onListGone={loseList}
    />
  )
}
