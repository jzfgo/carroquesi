import { ArchiveRestore, ArrowLeft } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useLists } from '../hooks/useLists'
import { useOnline } from '../hooks/useOnline'
import { usePageTitle } from '../hooks/usePageTitle'
import {
  archive,
  ARCHIVE_COPY,
  archivedLists,
  unarchive,
  type ArchiveNotice,
} from '../lib/listArchive'
import './ArchivedScreen.css'
import './ListHeader.css'
import { ListsLoadState } from './ListsLoadState'
import { Toast } from './Toast'

export function ArchivedScreen() {
  const { user, getToken } = useAuth()
  const navigate = useNavigate()
  const isOffline = !useOnline()
  const { lists, fetchError, settled, refetch } = useLists()
  const [notice, setNotice] = useState<ArchiveNotice | null>(null)
  const [error, setError] = useState<string | null>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  usePageTitle('Archivadas')

  const archived = lists && archivedLists(lists)
  const isEmpty = settled && archived?.length === 0

  useEffect(() => {
    if (isEmpty) navigate('/', { replace: true, state: { notice } })
  }, [isEmpty, navigate, notice])

  if (fetchError || archived === null) {
    return <ListsLoadState failed={fetchError} onRetry={() => void refetch()} />
  }

  const write = async (
    listId: string,
    send: typeof archive,
    failure: string,
  ) => {
    setNotice(null)
    setError(null)
    if (isOffline) {
      setError('No disponible sin conexión')
      return false
    }
    try {
      await send(getToken, user!.id, listId)
    } catch {
      setError(failure)
      void refetch()
      return false
    }
    return true
  }

  const handleUnarchive = async (listId: string) => {
    if (!(await write(listId, unarchive, ARCHIVE_COPY.unarchiveFailed))) return
    setNotice({ kind: 'unarchived', listId })
    titleRef.current?.focus()
    void refetch()
  }

  const handleUndo = async (listId: string) => {
    if (await write(listId, archive, ARCHIVE_COPY.archiveFailed)) void refetch()
  }

  return (
    <div className="archived-screen">
      <header className="list-header">
        <button
          className="list-header__back"
          onClick={() => navigate('/')}
          aria-label="Volver a las listas"
        >
          <ArrowLeft size={20} aria-hidden />
        </button>
        <h1
          ref={titleRef}
          tabIndex={-1}
          className="list-header__title archived-screen__title"
        >
          Archivadas
        </h1>
        <span className="list-header__back" aria-hidden />
      </header>
      <main>
        <ul className="archived-screen__lists">
          {archived.map((list) => (
            <li key={list.id} className="archived-screen__row">
              <button
                className="archived-screen__open"
                onClick={() => navigate(`/lists/${list.id}`)}
              >
                <span className="archived-screen__emoji" aria-hidden>
                  {list.emoji}
                </span>
                <span className="archived-screen__name">{list.name}</span>
              </button>
              <button
                className="archived-screen__restore"
                onClick={() => void handleUnarchive(list.id)}
                aria-label={`Desarchivar ${list.name}`}
              >
                <ArchiveRestore size={20} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </main>
      {notice && (
        <Toast
          key={notice.listId}
          message={ARCHIVE_COPY.unarchived}
          action={{
            label: 'Deshacer',
            onClick: () => void handleUndo(notice.listId),
          }}
          onDismiss={() => setNotice(null)}
        />
      )}
      {error && <Toast message={error} onDismiss={() => setError(null)} />}
    </div>
  )
}
