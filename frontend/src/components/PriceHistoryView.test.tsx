import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { bought, litre } from '../lib/priceHistory.fixtures'
import type { PriceHistoryEntry, PriceHistoryResponse } from '../types'
import { PriceHistoryView } from './PriceHistoryView'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T12:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
})

const MILK: PriceHistoryEntry[] = [
  bought('2026-12-20', 1.02, { brand: 'Río', pack: litre(1) }),
  bought('2026-12-12', 1.8, {
    brand: 'Lauki',
    store: 'Mercadona',
    pack: litre(1.5),
  }),
  bought('2026-11-10', 1.05, { brand: 'Lauki', pack: litre(1) }),
  bought('2026-10-10', 1.04, { pack: litre(1) }),
  bought('2026-09-10', 1.03, { brand: 'Lauki', pack: litre(1) }),
  bought('2026-04-10', 1.01, { brand: 'Lauki', pack: litre(1) }),
]

function renderView(
  entries: PriceHistoryEntry[] = MILK,
  over: Partial<PriceHistoryResponse> = {},
) {
  return render(
    <PriceHistoryView
      history={{
        entries,
        category: { id: 'en:whole-milks', name: 'Leche entera' },
        store_order: ['mercadona', 'ahorramas'],
        ...over,
      }}
      productName="Leche Río"
      displayStore={(raw) => raw}
      openable={new Set()}
      onOpenPurchase={() => {}}
    />,
  )
}

const rows = () =>
  screen.getAllByRole('button').filter((b) => b.classList.contains('phv__row'))
const row = (name: string) =>
  rows().find((r) => r.querySelector('.phv__name')?.textContent === name)!
const names = () =>
  rows().map((r) => r.querySelector('.phv__name')?.textContent)
const radio = (name: string) => screen.getByRole('radio', { name })
const chart = () => screen.getByRole('img', { name: /^Precio medio/ })
const recordsOf = (name: string) =>
  [
    ...row(name)
      .closest('.phv__group')!
      .querySelectorAll('.phv__record-detail'),
  ].map((e) => e.textContent)

test('the title is the category, with its purchases since the first', () => {
  renderView()
  expect(screen.getByRole('heading')).toHaveTextContent(
    'Categoría: Leche entera',
  )
  expect(screen.getByText('6 compras desde abril')).toBeInTheDocument()
})

test('a product with no category is titled with its name', () => {
  renderView([bought('2025-04-10', 1)], { category: null })
  expect(screen.getByRole('heading')).toHaveTextContent(/^Leche Río$/)
  expect(screen.getByText('1 compra desde abril de 2025')).toBeInTheDocument()
})

test('it opens by store, latest first, with every row closed', () => {
  renderView()
  expect(radio('Por tienda')).toBeChecked()
  expect(names()).toEqual(['Ahorramas', 'Mercadona'])
  expect(rows().every((r) => r.getAttribute('aria-expanded') === 'false')).toBe(
    true,
  )
  expect(row('Ahorramas')).toHaveTextContent('5 compras · última 20 dic')
  expect(row('Mercadona')).toHaveTextContent(/1,20\s€\/L/)
})

test('one row is open at a time, and four purchases show before the rest', () => {
  renderView()
  fireEvent.click(row('Ahorramas'))
  expect(recordsOf('Ahorramas')).toEqual([
    'Río · 1 L',
    'Lauki · 1 L',
    'Sin marca · 1 L',
    'Lauki · 1 L',
  ])
  fireEvent.click(screen.getByRole('button', { name: 'Ver las 5' }))
  expect(recordsOf('Ahorramas')).toHaveLength(5)
  expect(screen.getByRole('button', { name: 'Ver menos' })).toBeInTheDocument()
  fireEvent.click(row('Mercadona'))
  expect(row('Ahorramas')).toHaveAttribute('aria-expanded', 'false')
  expect(row('Mercadona')).toHaveAttribute('aria-expanded', 'true')
  expect(recordsOf('Ahorramas')).toHaveLength(4)
})

test('by brand, a change of view closes the rows and names the store', () => {
  renderView()
  fireEvent.click(row('Ahorramas'))
  fireEvent.click(radio('Por marca'))
  expect(names()).toEqual(['Río', 'Lauki', 'Sin marca'])
  expect(rows().every((r) => r.getAttribute('aria-expanded') === 'false')).toBe(
    true,
  )
  expect(recordsOf('Río')).toEqual(['Ahorramas · 1 L'])
})

test('by brand only the open row has a band', () => {
  const twice = MILK.concat(
    bought('2026-11-11', 1.5, { brand: 'Lauki', pack: litre(1) }),
  )
  const { container } = renderView(twice)
  const opacities = () =>
    [...container.querySelectorAll('.phv__band')].map((b) =>
      b.getAttribute('opacity'),
    )
  expect(opacities().every((o) => o === '1')).toBe(true)
  fireEvent.click(radio('Por marca'))
  expect(opacities().length).toBeGreaterThan(0)
  expect(opacities().every((o) => o === '0')).toBe(true)
  fireEvent.click(row('Lauki'))
  expect(opacities()).toContain('1')
  expect(container.querySelectorAll('.phv__line--open').length).toBeGreaterThan(
    0,
  )
})

test('the arrows move between the views', () => {
  renderView()
  fireEvent.keyDown(radio('Por tienda'), { key: 'ArrowRight' })
  expect(radio('Por marca')).toBeChecked()
  expect(radio('Por marca')).toHaveFocus()
  fireEvent.keyDown(radio('Por marca'), { key: 'ArrowRight' })
  expect(radio('Por tienda')).toBeChecked()
})

test('with one written brand there is no view control and no brand', () => {
  renderView([
    bought('2026-12-01', 2, { brand: 'Foxy' }),
    bought('2026-12-02', 2),
  ])
  expect(screen.queryByRole('radio', { name: 'Por marca' })).toBeNull()
  expect(recordsOf('Ahorramas')).toEqual([])
})

test('the name shows when the category holds several products', () => {
  renderView([
    bought('2026-12-02', 2, { name: 'Mini hamburguesa' }),
    bought('2026-12-01', 2, { name: 'Hamburguesa' }),
  ])
  expect(recordsOf('Ahorramas')).toEqual(['Mini hamburguesa', 'Hamburguesa'])
})

test('the range moves the chart and its note, never the list', () => {
  renderView()
  expect(radio('1 año')).toBeChecked()
  expect(screen.getByText(/^Entre 1,01 y 1,20\s€\/L$/)).toBeInTheDocument()
  expect(screen.getByText(/^Meses sin compras/)).toBeInTheDocument()
  fireEvent.click(radio('1 mes'))
  expect(screen.getByText(/^Entre 1,02 y 1,20\s€\/L$/)).toBeInTheDocument()
  expect(screen.getByText(/^Más de una semana sin compras/)).toBeInTheDocument()
  expect(row('Ahorramas')).toHaveTextContent('5 compras')
})

test('a row with nothing in the chart has no dot; a store keeps its colour', () => {
  renderView([
    ...MILK,
    bought('2026-12-01', 5, { store: 'Demurillo', price_per: 'KILOGRAM' }),
  ])
  const dot = (name: string) =>
    row(name).querySelector<HTMLElement>('.phv__dot')?.getAttribute('style')
  expect(dot('Mercadona')).toContain('--chart-1')
  expect(dot('Ahorramas')).toContain('--chart-2')
  expect(dot('Demurillo')).toBeUndefined()
  expect(row('Demurillo').querySelector('.phv__price--left')).toHaveTextContent(
    /5,00\s€\/kg/,
  )
})

test('ticking formats filters the chart and the list, and stays open', () => {
  renderView()
  fireEvent.click(screen.getByRole('button', { name: /^Formato/ }))
  const pop = screen.getByRole('group', { name: 'Formatos' })
  const boxes = within(pop).getAllByRole('checkbox')
  expect(boxes.map((b) => b.textContent)).toEqual([
    '1 L5 compras',
    '1,5 L1 compra',
  ])
  fireEvent.click(boxes[1])
  expect(names()).toEqual(['Mercadona'])
  expect(screen.getByText(/^Siempre 1,20\s€\/L$/)).toBeInTheDocument()
  expect(pop).toBeInTheDocument()
  fireEvent.click(boxes[0])
  expect(names()).toEqual(['Ahorramas', 'Mercadona'])
  expect(screen.getByRole('button', { name: /^Formato/ })).toHaveTextContent(
    'Formato1 L, 1,5 L',
  )
  fireEvent.click(within(pop).getByRole('button', { name: 'Ver todos' }))
  expect(screen.queryByRole('group', { name: 'Formatos' })).toBeNull()
  expect(screen.getByRole('button', { name: /^Formato/ })).toHaveTextContent(
    'Todos',
  )
})

test('a tap outside closes the formats and does nothing else', () => {
  renderView()
  fireEvent.click(screen.getByRole('button', { name: /^Formato/ }))
  fireEvent.click(row('Ahorramas'), { detail: 1 })
  expect(screen.queryByRole('group', { name: 'Formatos' })).toBeNull()
  expect(row('Ahorramas')).toHaveAttribute('aria-expanded', 'false')
})

test('a keyboard press outside closes the formats and still acts', () => {
  renderView()
  fireEvent.click(screen.getByRole('button', { name: /^Formato/ }))
  fireEvent.click(row('Ahorramas'))
  expect(screen.queryByRole('group', { name: 'Formatos' })).toBeNull()
  expect(row('Ahorramas')).toHaveAttribute('aria-expanded', 'true')
})

test('Escape closes the formats before the sheet hears it', () => {
  const heard = vi.fn()
  document.addEventListener('keydown', heard)
  renderView()
  fireEvent.click(screen.getByRole('button', { name: /^Formato/ }))
  fireEvent.keyDown(screen.getByRole('group', { name: 'Formatos' }), {
    key: 'Escape',
  })
  document.removeEventListener('keydown', heard)
  expect(screen.queryByRole('group', { name: 'Formatos' })).toBeNull()
  expect(heard).not.toHaveBeenCalled()
})

test('per package there is no format button, and a note says so', () => {
  renderView([
    bought('2026-12-02', 2),
    bought('2026-12-01', 3),
    bought('2026-11-02', 1, { pack: litre(1) }),
    bought('2026-11-01', 1, { pack: litre(2) }),
    bought('2026-10-01', 3),
  ])
  expect(screen.queryByRole('button', { name: /^Formato/ })).toBeNull()
  expect(screen.getByText(/^Precio medio cada 15 días$/)).toBeInTheDocument()
  expect(
    screen.getByText('Por unidad, sin contar el tamaño.'),
  ).toBeInTheDocument()
})

test('a reduced price is marked in the list and out of the chart', () => {
  renderView([
    bought('2026-12-02', 1, { reduced: true, price_before: 2 }),
    bought('2026-12-01', 2.5),
  ])
  expect(screen.getByText(/^Siempre 2,50\s€\/ud$/)).toBeInTheDocument()
  expect(screen.getAllByLabelText('Precio bajado')).toHaveLength(1)
  expect(screen.getByText(/^antes 2,00\s€\/ud$/)).toBeInTheDocument()
  expect(screen.getByText(/no cuenta para el gráfico/)).toBeInTheDocument()
  expect(chart()).toHaveAccessibleName(/por unidad, una línea por tienda/)
})

test('a purchase with no price counts and says so', () => {
  renderView([bought('2026-12-02', null), bought('2026-12-01', 2)])
  expect(row('Ahorramas')).toHaveTextContent('2 compras · última 2 dic')
  expect(row('Ahorramas')).toHaveTextContent(/2,00\s€\/ud/)
  expect(screen.getByText('sin precio')).toBeInTheDocument()
})

test('a period with no prices says so', () => {
  renderView([bought('2024-12-02', 2)])
  expect(screen.getByText('Sin precios en este periodo')).toBeInTheDocument()
  expect(screen.queryByText(/se mantiene el último precio/)).toBeNull()
})
