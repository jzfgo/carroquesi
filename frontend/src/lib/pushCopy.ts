export interface PushPayload {
  list_id: string
  list_name: string
  actor_name: string
  event: 'added' | 'purchased'
  item_name: string
  unseen_count?: string
}

interface BuiltNotification {
  title: string
  body: string
  tag: string
  url: string
}

export function buildNotification(payload: PushPayload): BuiltNotification {
  const count = Number(payload.unseen_count ?? '1') || 1
  const verb = payload.event === 'purchased' ? 'compró' : 'añadió'
  const single = `${payload.actor_name} ${verb} ${payload.item_name}`

  let body: string
  if (count <= 1) body = single
  else if (count === 2) body = `${single} y 1 cambio más`
  else body = `${count} cambios en tu lista`

  return {
    title: payload.list_name,
    body,
    tag: `list-${payload.list_id}`,
    url: `/lists/${payload.list_id}`,
  }
}
