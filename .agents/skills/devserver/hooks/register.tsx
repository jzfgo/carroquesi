import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { DevLogs, DevServer, DevSnapshot } from '../types'
import { encodeQr, qrToBlocks, qrToSvg } from './qr'

const PANE = 'devserver'
const TOOL = 'dev_server'
const POLL_MS = 4000
const UP_WAIT_SECONDS = 90
const EMPTY: DevSnapshot = { servers: [], external: [], error: null }
const ACTIONS = ['up', 'down', 'restart', 'status', 'logs'] as const

type Action = (typeof ACTIONS)[number]
type Devctl = Record<string, unknown> & { error?: string }

const snapshot = atom({ plugin: 'devserver', key: 'snapshot' } as const, EMPTY, {
  shape: 'snapshot-1',
})
const busy = atom({ plugin: 'devserver', key: 'busy' } as const, null)
const logs = atom({ plugin: 'devserver', key: 'logs' } as const, null, {
  shape: 'logs-1',
})

const GLYPH: Record<DevServer['state'], string> = {
  up: '●',
  starting: '◐',
  degraded: '◑',
  down: '○',
}

const COLOR: Record<DevServer['state'], 'success' | 'warning' | 'error'> = {
  up: 'success',
  starting: 'warning',
  degraded: 'warning',
  down: 'error',
}

const LABEL: Record<DevServer['state'], string> = {
  up: 'en marcha',
  starting: 'arrancando',
  degraded: 'a medias',
  down: 'caído',
}

const BUSY_LABEL: Record<Action, string> = {
  up: 'Levantando…',
  down: 'Parando…',
  restart: 'Reiniciando…',
  status: 'Consultando…',
  logs: 'Leyendo logs…',
}

async function devctl($: EngineInterface, args: string[], timeoutMs = 30_000): Promise<Devctl> {
  const env = await $.process.hookEnv()
  const script = `${env.CLAUDE_PLUGIN_ROOT}/devctl/devctl.py`
  try {
    const ran = await $.process.run(['python3', script, ...args], { env, timeoutMs })
    try {
      return JSON.parse(ran.stdout) as Devctl
    } catch {
      return { error: ran.stderr.trim().split('\n').slice(-3).join(' ') || `devctl exited ${ran.exitCode}` }
    }
  } catch (error) {
    return { error: String(error) }
  }
}

async function ownerKey($: EngineInterface): Promise<string> {
  const env = await $.process.hookEnv()
  return `claude-${env.CLAUDE_PID ?? (await $.session.id())}`
}

function mineOf(snap: DevSnapshot, owner: string): DevServer | undefined {
  return snap.servers.find(server => server.owner.session === owner)
}

function shortPath(path: string): string {
  const parts = path.split('/').filter(Boolean)
  return parts.slice(-2).join('/')
}

const SERVICE_GLYPH: Record<string, string> = { up: '●', running: '●', starting: '◐', unhealthy: '◑', down: '○' }

const SERVICE_COLOR: Record<string, 'success' | 'warning' | 'error'> = {
  up: 'success',
  running: 'success',
  starting: 'warning',
  unhealthy: 'warning',
  down: 'error',
}

const SERVICE_LABEL: Record<string, string> = {
  up: 'responde',
  running: 'en marcha',
  starting: 'arrancando…',
  unhealthy: 'no responde',
  down: 'parado',
}

function ago(startedAtSeconds: number, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs / 1000 - startedAtSeconds) / 60))
  if (minutes < 1) return 'ahora mismo'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  return `hace ${hours} h ${minutes % 60} min`
}

const qrCache = new Map<string, ReturnType<typeof encodeQr>>()

function qrFor(url: string): ReturnType<typeof encodeQr> {
  if (!qrCache.has(url)) qrCache.set(url, encodeQr(url))
  return qrCache.get(url) ?? null
}

async function copyUrl($: EngineInterface, url: string, surface: string): Promise<void> {
  const copied = await $.ui.copy({ text: url, surface: surface as never })
  $.ui.toast(copied.isCopied ? `Copiada: ${url}` : `No se pudo copiar: ${url}`)
}

function statusLine(server: DevServer | undefined): string | undefined {
  if (!server) return undefined
  return `dev ${GLYPH[server.state]} :${server.services.frontend.port} ${server.branch}`
}

function describe(server: DevServer | undefined, snap: DevSnapshot): string {
  const lines: string[] = []
  if (snap.error) lines.push(`devctl: ${snap.error}`)
  if (!server) {
    lines.push('Esta sesión no tiene servidor de desarrollo.')
  } else {
    lines.push(
      `${GLYPH[server.state]} ${LABEL[server.state]} · ${server.branch} (${server.worktree})`,
      `frontend :${server.services.frontend.port} (${server.service_states.frontend}) · backend :${server.services.backend.port} (${server.service_states.backend})`,
      `local: ${server.urls.local}`,
    )
    if (server.urls.remote) lines.push(`móvil (Tailscale): ${server.urls.remote}`)
  }
  const others = snap.servers.filter(other => other.id !== server?.id)
  for (const other of others) {
    lines.push(`otra sesión: ${GLYPH[other.state]} :${other.services.frontend.port} ${other.branch}`)
  }
  if (snap.external.length > 0) {
    lines.push(`puertos ocupados fuera de devctl: ${snap.external.join(', ')}`)
  }
  return lines.join('\n')
}

let polling = false

async function refresh($: EngineInterface): Promise<DevSnapshot> {
  const answer = await devctl($, ['status'])
  const snap: DevSnapshot = answer.error
    ? { ...(await read($, snapshot)), error: answer.error }
    : { servers: (answer.servers as DevServer[]) ?? [], external: (answer.external as number[]) ?? [], error: null }
  const before = await read($, snapshot)
  if (JSON.stringify(before) !== JSON.stringify(snap)) await update($, snapshot, () => snap)
  const mine = mineOf(snap, await ownerKey($))
  $.ui.status(statusLine(mine))
  if (mine && (mine.state === 'degraded' || mine.state === 'down')) {
    const tail = await devctl($, ['logs', '--id', mine.id, '--lines', '12'])
    await update($, logs, () => (tail.error ? null : (tail as unknown as DevLogs)))
  } else {
    await update($, logs, () => null)
  }
  return snap
}

async function act($: EngineInterface, action: Action): Promise<string> {
  if ((await read($, busy)) !== null && action !== 'status') {
    return 'Ya hay una operación en curso.'
  }
  await update($, busy, () => BUSY_LABEL[action])
  try {
    const owner = await ownerKey($)
    let answer: Devctl = {}
    if (action === 'up' || action === 'restart') {
      const args = ['up', '--worktree', await $.session.cwd(), '--owner', owner, '--wait', String(UP_WAIT_SECONDS)]
      if (action === 'restart') args.push('--restart')
      answer = await devctl($, args, (UP_WAIT_SECONDS + 30) * 1000)
    } else if (action === 'down') {
      answer = await devctl($, ['down', '--owner', owner])
    }
    const snap = await refresh($)
    const mine = mineOf(snap, owner)
    const head = answer.error ? `Error: ${answer.error}\n` : ''
    if (action === 'logs' && mine) {
      const tail = await devctl($, ['logs', '--id', mine.id, '--lines', '40'])
      return `${head}${describe(mine, snap)}\n\n--- backend ---\n${((tail.backend as string[]) ?? []).join('\n')}\n\n--- frontend ---\n${((tail.frontend as string[]) ?? []).join('\n')}`
    }
    return `${head}${describe(mine, snap)}`
  } finally {
    await update($, busy, () => null)
  }
}

async function moveHere($: EngineInterface, owner: string, failure: string): Promise<void> {
  await update($, busy, () => 'Siguiendo al worktree…')
  try {
    const answer = await devctl($, ['up', '--worktree', await $.session.cwd(), '--owner', owner])
    if (answer.error) $.ui.toast(`${failure}: ${answer.error}`)
  } finally {
    await update($, busy, () => null)
  }
  await refresh($)
}

async function follow($: EngineInterface): Promise<void> {
  const owner = await ownerKey($)
  const mine = mineOf(await read($, snapshot), owner)
  if (!mine || (await read($, busy)) !== null) return
  await moveHere($, owner, 'El servidor sigue en el worktree anterior')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'dev',
      description: 'Servidor de desarrollo: /dev [up|down|restart|status|logs] (sin argumentos abre el panel)',
    })
    await $.tool.register({
      name: TOOL,
      title: 'Dev server',
      description:
        'Start, stop, restart or inspect the CarroQueSí dev server (Vite + FastAPI) for the worktree this session is in. ' +
        'One server per session; it follows the session across worktrees and stops when the session ends. ' +
        'Never touches servers other sessions or people started. Returns the URLs, ports and state; `logs` adds the last lines of both services.',
      inputSchema: {
        type: 'object',
        properties: { action: { type: 'string', enum: [...ACTIONS] } },
        required: ['action'],
        additionalProperties: false,
      },
      searchHint: 'dev server start stop restart status logs vite fastapi run the app',
      whenToUse: 'To run the app and check a change in the real frontend or backend, or to see which dev servers are running.',
    })
    await devctl($, ['reap'])
    await refresh($)
    void $.ui.open({ id: PANE, title: 'Servidor de desarrollo' })
    $.clock.every(POLL_MS, () => {
      if (polling) return
      polling = true
      void refresh($).finally(() => {
        polling = false
      })
    })
    return started
  })

  on('session.end', async ($, e, next) => {
    if (e.reason !== 'clear') {
      await devctl($, ['down', '--owner', await ownerKey($)])
      $.ui.status(undefined)
    }
    return next(e)
  })

  on('classic.CwdChanged', async ($, e, next) => {
    const answered = await next(e)
    await follow($)
    return answered
  })

  on('tool.call', { tool: 'EnterWorktree' }, async ($, e, next) => {
    const ran = await next(e)
    await follow($)
    return ran
  })

  on('tool.call', { tool: 'ExitWorktree' }, async ($, e, next) => {
    const owner = await ownerKey($)
    const mine = mineOf(await read($, snapshot), owner)
    if (mine && e.action === 'remove') {
      await devctl($, ['down', '--owner', owner])
    }
    const ran = await next(e)
    if (mine && e.action === 'remove') {
      const failure = ran.isError === true ? 'No se pudo volver a levantar el servidor' : 'No se pudo levantar el servidor aquí'
      await moveHere($, owner, failure)
    } else {
      await follow($)
    }
    return ran
  })

  on('command.run', { command: 'dev' }, async ($, e) => {
    const word = e.args.trim().split(/\s+/)[0] ?? ''
    if (word === '' || word === 'open') {
      await $.ui.open({ id: PANE, title: 'Servidor de desarrollo' })
      return { text: describe(mineOf(await refresh($), await ownerKey($)), await read($, snapshot)) }
    }
    if (!(ACTIONS as readonly string[]).includes(word)) {
      return { text: `Uso: /dev [${ACTIONS.join('|')}]` }
    }
    return { text: await act($, word as Action) }
  })

  on('tool.run', { tool: `mcp__devserver__${TOOL}` }, async ($, e) => {
    const action = (e as unknown as { action?: string }).action ?? 'status'
    if (!(ACTIONS as readonly string[]).includes(action)) {
      return { deny: `Unknown action ${action}; use one of ${ACTIONS.join(', ')}.` }
    }
    const text = await act($, action as Action)
    return { result: text }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button, Link, Code, Progress } = ui
    const snap = await read($, snapshot)
    const working = await read($, busy)
    const tail = await read($, logs)
    const mine = mineOf(snap, await ownerKey($))
    const others = snap.servers.filter(server => server.id !== mine?.id)
    const now = await $.clock.now()
    const isCard = e.surface !== 'terminal'
    const qrUrl = mine?.urls.remote && e.surface !== 'mobile' ? mine.urls.remote : null
    const qr = qrUrl ? qrFor(qrUrl) : null
    const qrFits = qr !== null && (isCard || qr.length + 4 <= e.props.bodyColumns)

    return (
      <Box flexDirection="column" gap={1}>
        <Box
          flexDirection="column"
          borderStyle="round"
          borderColor={mine ? COLOR[mine.state] : 'subtle'}
          paddingX={1}
        >
          {mine ? (
            <Box flexDirection="column">
              <Box flexDirection="row" justifyContent="space-between">
                <Text bold color={COLOR[mine.state]}>
                  {GLYPH[mine.state]} {LABEL[mine.state]}
                </Text>
                <Text dimColor>{ago(mine.started_at, now)}</Text>
              </Box>
              <Text bold>{mine.branch}</Text>
              <Text dimColor wrap="truncate-start">
                {shortPath(mine.worktree)}
              </Text>
            </Box>
          ) : (
            <Box flexDirection="column">
              <Text bold color="subtle">
                ○ parado
              </Text>
              <Text dimColor>Esta sesión no tiene servidor de desarrollo.</Text>
            </Box>
          )}
        </Box>

        {mine && (
          <Box flexDirection="column">
            {(['frontend', 'backend'] as const).map(name => {
              const state = mine.service_states[name] ?? 'down'
              return (
                <Box key={name} flexDirection="row" gap={1}>
                  <Text color={SERVICE_COLOR[state] ?? 'subtle'}>{SERVICE_GLYPH[state] ?? '○'}</Text>
                  <Text>{name === 'frontend' ? 'Vite   ' : 'FastAPI'}</Text>
                  <Text bold>:{mine.services[name].port}</Text>
                  <Text dimColor>{SERVICE_LABEL[state] ?? state}</Text>
                </Box>
              )
            })}
          </Box>
        )}

        {mine && (
          <Box flexDirection="column">
            {mine.urls.remote && !isCard && <Link href={mine.urls.remote} label={`📱 ${mine.urls.remote}`} />}
            {mine.urls.remote && isCard && (
              <Box flexDirection="row" gap={1} alignItems="center">
                <Button
                  key="copy-remote"
                  label="📱 Copiar URL"
                  onPress={() => void copyUrl($, mine.urls.remote ?? mine.urls.local, e.surface)}
                />
                <Text dimColor>{mine.urls.remote}</Text>
              </Box>
            )}
            <Link href={mine.urls.local} label={`💻 ${mine.urls.local}`} />
            <Link href={`http://localhost:${mine.services.backend.port}/docs`} label="📖 API docs" />
          </Box>
        )}

        {qr && qrFits && (
          <Box flexDirection="column" alignItems="flex-start">
            {isCard && 'Svg' in ui ? (
              <ui.Svg source={qrToSvg(qr)} alt={`QR de ${qrUrl}`} width={168} height={168} />
            ) : (
              <Box flexDirection="column">
                {qrToBlocks(qr).map((line, row) => (
                  <Text key={row} color="#000000" backgroundColor="#ffffff">
                    {line}
                  </Text>
                ))}
              </Box>
            )}
            <Text dimColor>Escanéalo con el móvil (Tailscale)</Text>
          </Box>
        )}

        {working !== null ? (
          <Progress label={working} color="warning" />
        ) : (
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            {!mine && (
              <Button key="up" hotkey="u" label="▶ Levantar" variant="primary" onPress={() => void act($, 'up')} />
            )}
            {mine && (
              <Button key="restart" hotkey="r" label="↻ Reiniciar" onPress={() => void act($, 'restart')} />
            )}
            {mine && <Button key="down" hotkey="s" label="■ Parar" onPress={() => void act($, 'down')} />}
          </Box>
        )}

        {tail && (
          <Box flexDirection="column">
            <Text bold color="error">
              Algo falla · últimas líneas
            </Text>
            {(['backend', 'frontend'] as const)
              .filter(name => tail[name].length > 0)
              .map(name => (
                <Box key={name} flexDirection="column">
                  <Text dimColor>{name}</Text>
                  {isCard ? (
                    <Code source={tail[name].slice(-8).join('\n')} language="text" />
                  ) : (
                    <Box flexDirection="column">
                      {tail[name].slice(-8).map((line, row) => (
                        <Text key={row} dimColor wrap="truncate-end">
                          {line}
                        </Text>
                      ))}
                    </Box>
                  )}
                </Box>
              ))}
          </Box>
        )}

        {others.length > 0 && (
          <Box flexDirection="column">
            <Text bold dimColor>
              Otras sesiones
            </Text>
            {others.map(other => (
              <Box key={other.id} flexDirection="row" gap={1}>
                <Text color={COLOR[other.state]}>{GLYPH[other.state]}</Text>
                <Text>:{other.services.frontend.port}</Text>
                <Text dimColor wrap="truncate-end">
                  {other.branch}
                  {other.owner_alive ? '' : ' · sesión terminada'}
                </Text>
              </Box>
            ))}
          </Box>
        )}

        {snap.external.length > 0 && (
          <Text dimColor>Ocupados fuera de devctl: {snap.external.map(port => `:${port}`).join(' ')}</Text>
        )}
        {snap.error && <Text color="error">devctl: {snap.error}</Text>}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Text, Button, Link, Progress } = $.ui.resolve(e)
    const mine = mineOf(await read($, snapshot), await ownerKey($))
    const working = await read($, busy)
    const isCard = e.surface !== 'terminal'

    return (
      <Box
        flexDirection="row"
        gap={1}
        alignItems="center"
        flexWrap="wrap"
        borderStyle={isCard ? 'round' : undefined}
        borderColor={mine ? COLOR[mine.state] : 'subtle'}
        paddingX={isCard ? 1 : 0}
      >
        <Text bold color={mine ? COLOR[mine.state] : 'subtle'}>
          {mine ? GLYPH[mine.state] : '○'} dev
        </Text>
        {mine ? (
          <Text>
            <Text bold>{mine.branch}</Text>
            <Text dimColor>
              {' '}
              :{mine.services.frontend.port} → :{mine.services.backend.port}
            </Text>
          </Text>
        ) : (
          <Text dimColor>parado</Text>
        )}
        {working !== null ? (
          <Progress label={working} color="warning" />
        ) : mine ? (
          <Box flexDirection="row" gap={1}>
            {isCard ? (
              <Button
                key="band-copy"
                label="📋 URL"
                onPress={() => void copyUrl($, mine.urls.remote ?? mine.urls.local, e.surface)}
              />
            ) : (
              <Link href={mine.urls.remote ?? mine.urls.local} label="↗ abrir" />
            )}
            <Button key="band-restart" hotkey="r" label="↻" onPress={() => void act($, 'restart')} />
            <Button key="band-down" hotkey="s" label="■" onPress={() => void act($, 'down')} />
          </Box>
        ) : (
          <Button key="band-up" hotkey="u" label="▶ levantar" variant="primary" onPress={() => void act($, 'up')} />
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const mine = mineOf(await read($, snapshot), await ownerKey($))
    if (!mine || e.props.maxColumns < 8) return next(e)
    const { Text } = $.ui.resolve(e)

    return (
      <Text color={COLOR[mine.state]}>
        {GLYPH[mine.state]} :{mine.services.frontend.port}
      </Text>
    )
  })
}
