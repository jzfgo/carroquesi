import { expect, test } from 'claude-code/testing'

import type { DevServer, DevSnapshot } from '../types'

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

const PANE = {
  plugin: 'devserver',
  component: 'Pane',
  requestId: 'devserver',
  props: {
    title: 'Servidor de desarrollo',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const SERVER: DevServer = {
  id: 'abc12345',
  worktree: '/repo/.claude/worktrees/feat-x',
  branch: 'feat/x',
  owner: { session: 'claude-4242', pid: 4242, start: 'Mon Dec 14 10:00:00 2026' },
  remote_host: '100.85.154.121',
  started_at: 0,
  services: {
    backend: { port: 8000, pid: 1, start: 's', log: '/tmp/b.log' },
    frontend: { port: 5173, pid: 2, start: 's', log: '/tmp/f.log' },
  },
  state: 'up',
  service_states: { backend: 'up', frontend: 'up' },
  urls: { local: 'http://localhost:5173', remote: 'http://100.85.154.121:5173' },
  owner_alive: true,
}

type TestOn = Parameters<Extract<Parameters<typeof test>[1], (...args: never[]) => unknown>>[1]

function seed(on: TestOn, snap: DevSnapshot) {
  on('clock.now', () => ({ value: 120_000 }))
  on('process.hookEnv', () => ({ value: { CLAUDE_PID: '4242', CLAUDE_PLUGIN_ROOT: '/plugin' } }))
  on('state.get', { key: 'snapshot' }, () => ({ value: { value: { shape: 'snapshot-1', value: snap }, version: 1 } }))
}

test('without a server the pane offers to start one, on every surface', async ($, on) => {
  seed(on, { servers: [], external: [5173], error: null })
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /no tiene servidor/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Ocupados fuera de devctl: :5173/ })).toBeDefined()
    expect(await ui.find({ key: 'up' })).toBeDefined()
    await ui.unmount()
  }
})

test("the session's server shows its state and ports, on every surface", async ($, on) => {
  const other: DevServer = {
    ...SERVER,
    id: 'other999',
    branch: 'develop',
    owner: { session: 'claude-7', pid: 7, start: 'x' },
    services: {
      backend: { ...SERVER.services.backend, port: 8001 },
      frontend: { ...SERVER.services.frontend, port: 5174 },
    },
  }
  seed(on, { servers: [SERVER, other], external: [], error: null })
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /en marcha/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^feat\/x$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /develop/ })).toBeDefined()
    expect(await ui.findAll({ type: 'Text', text: /^feat\/x$/ })).toHaveLength(1)
    await ui.unmount()
  }
})

test('the band shows the server on every surface', async ($, on) => {
  seed(on, { servers: [SERVER], external: [], error: null })
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: 'devserver',
      component: 'AbovePrompt',
      requestId: 'band',
      props: { bodyColumns: 60, hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 4, view: {} },
      surface,
    } as never)
    expect(await ui.find({ type: 'Text', text: /feat\/x/ })).toBeDefined()
    await ui.unmount()
  }
})

test('the pane shows a scannable QR where the phone is not', async ($, on) => {
  seed(on, { servers: [SERVER], external: [], error: null })
  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /▀|▄|█/ })).toBeDefined()
  expect(await terminal.find({ type: 'Text', text: /Escanéalo/ })).toBeDefined()
  await terminal.unmount()
  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await desktop.find({ type: 'Svg' })).toBeDefined()
  await desktop.unmount()
  const mobile = await $.ui.mount({ ...PANE, surface: 'mobile' })
  expect(await mobile.find({ type: 'Text', text: /Escanéalo/ })).toBeUndefined()
  await mobile.unmount()
})
