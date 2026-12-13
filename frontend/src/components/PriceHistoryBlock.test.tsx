import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { PriceEntry } from '../types'
import { PriceHistoryBlock } from './PriceHistoryBlock'

function entry(over: Partial<PriceEntry> = {}): PriceEntry {
  return {
    amount: 5.34,
    is_sin_precio: false,
    reduced: false,
    price_before: null,
    pack: null,
    price_per: null,
    purchased_at: '2026-07-22T10:00:00Z',
    quantity: '1 ud',
    store: 'Mercadona',
    ...over,
  }
}

const identity = (raw: string) => raw

test('a store expands in place and its records appear', () => {
  render(
    <PriceHistoryBlock
      entries={[
        entry({
          store: 'Mercadona',
          purchased_at: '2026-07-22T10:00:00Z',
          amount: 5.34,
        }),
        entry({
          store: 'Mercadona',
          purchased_at: '2026-07-15T10:00:00Z',
          amount: 5.1,
        }),
      ]}
      displayStore={identity}
    />,
  )

  expect(screen.queryByText('Mínimo')).not.toBeInTheDocument()

  fireEvent.click(screen.getByText('Mercadona'))

  expect(screen.getByText('Mínimo')).toBeInTheDocument()
  expect(screen.getByText('Máximo')).toBeInTheDocument()
  expect(screen.getByText('Último')).toBeInTheDocument()
  expect(screen.getByText('22 jul')).toBeInTheDocument()
  expect(screen.getByText('15 jul')).toBeInTheDocument()
})

test('a reduced price is marked, keeps its old price, and is explained', () => {
  render(
    <PriceHistoryBlock
      entries={[
        entry({
          purchased_at: '2026-07-22T10:00:00Z',
          amount: 8.82,
          price_per: 'KILOGRAM',
          quantity: '0,346 kg',
          reduced: true,
          price_before: 12.6,
          pack: null,
        }),
        entry({
          purchased_at: '2026-07-15T10:00:00Z',
          amount: 12.6,
          price_per: 'KILOGRAM',
          quantity: '0,346 kg',
        }),
      ]}
      displayStore={identity}
    />,
  )
  fireEvent.click(screen.getByText('Mercadona'))

  expect(screen.getByRole('img', { name: 'Precio bajado' })).toBeInTheDocument()
  expect(screen.getByText(/^antes 12,60\s€\/kg$/)).toBeInTheDocument()
  expect(
    screen.getByText(
      'Precio bajado: no cuenta para el mínimo ni para la curva.',
    ),
  ).toBeInTheDocument()
})

test('no reduced price, no footnote', () => {
  render(<PriceHistoryBlock entries={[entry()]} displayStore={identity} />)
  fireEvent.click(screen.getByText('Mercadona'))
  expect(screen.queryByText(/Precio bajado/)).not.toBeInTheDocument()
})

test('expanding one store leaves its siblings at full ink — no dimming', () => {
  render(
    <PriceHistoryBlock
      entries={[
        entry({ store: 'Mercadona', purchased_at: '2026-07-22T10:00:00Z' }),
        entry({
          store: 'Alcampo',
          purchased_at: '2026-06-03T10:00:00Z',
          amount: 5.79,
        }),
      ]}
      displayStore={identity}
    />,
  )

  fireEvent.click(screen.getByText('Mercadona'))

  const sibling = screen.getByText('Alcampo').closest('button')!
  expect(sibling.className).not.toMatch(/dim/i)
  const opacity = getComputedStyle(sibling).opacity
  expect(['', '1']).toContain(opacity)
})

test('a price-less purchase renders a real "sin precio" record, never hidden', () => {
  render(
    <PriceHistoryBlock
      entries={[
        entry({
          store: 'Mercadona',
          purchased_at: '2026-07-22T10:00:00Z',
          amount: 5.34,
        }),
        entry({
          store: 'Mercadona',
          purchased_at: '2026-07-01T10:00:00Z',
          amount: null,
          is_sin_precio: true,
        }),
      ]}
      displayStore={identity}
    />,
  )

  fireEvent.click(screen.getByText('Mercadona'))

  expect(screen.getByText('sin precio')).toBeInTheDocument()
  expect(screen.getByText('1 jul')).toBeInTheDocument()
})

test('a normalized amount carries its ≈ €/kg marker', () => {
  render(
    <PriceHistoryBlock
      entries={[
        entry({
          store: 'Mercadona',
          purchased_at: '2026-07-22T10:00:00Z',
          amount: 2.0,
          quantity: '500 g',
          price_per: null,
        }),
      ]}
      displayStore={identity}
    />,
  )

  fireEvent.click(screen.getByText('Mercadona'))

  expect(screen.getByText(/≈ 4,00 €\/kg/)).toBeInTheDocument()
})

test('the ficha price block carries no scope switcher', () => {
  render(<PriceHistoryBlock entries={[entry()]} displayStore={identity} />)
  expect(screen.queryByText('Esta lista')).not.toBeInTheDocument()
  expect(screen.queryByText('Mis listas')).not.toBeInTheDocument()
  expect(screen.queryByText('Todos')).not.toBeInTheDocument()
})

test('the "Registrar un precio" row appears only when a handler is given', () => {
  const { rerender } = render(
    <PriceHistoryBlock entries={[entry()]} displayStore={identity} />,
  )
  expect(screen.queryByText('Registrar un precio')).not.toBeInTheDocument()

  rerender(
    <PriceHistoryBlock
      entries={[entry()]}
      displayStore={identity}
      onLogPrice={() => {}}
    />,
  )
  expect(screen.getByText('Registrar un precio')).toBeInTheDocument()
})

const SIX = { count: 6, content: 1.5, unit: 'l' as const }

function waterHistory() {
  render(
    <PriceHistoryBlock
      entries={[
        entry({
          amount: 3.48,
          pack: SIX,
          purchased_at: '2026-11-10T10:00:00Z',
        }),
        entry({
          amount: 1.4,
          pack: { count: 1, content: 5, unit: 'l' },
          purchased_at: '2026-10-13T10:00:00Z',
        }),
        entry({ amount: 3.3, purchased_at: '2026-09-29T10:00:00Z' }),
      ]}
      displayStore={identity}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Mercadona/ }))
}

test('a history with formats leads each row with the price per litre', () => {
  waterHistory()
  expect(screen.getAllByText('6 × 1,5 L').length).toBeGreaterThan(0)
  expect(screen.getByText('5 L')).toBeInTheDocument()
  expect(screen.getByText(/^1,40\s€\/ud$/)).toBeInTheDocument()
  expect(screen.getAllByText(/^0,28\s€\/L$/)).toHaveLength(2)
})

test('an entry with no format keeps its own price, in grey', () => {
  waterHistory()
  expect(screen.getByText('sin formato')).toBeInTheDocument()
  expect(screen.getByText(/^3,30\s€\/ud$/)).toHaveClass(
    'phb__record-figure--left',
  )
  expect(
    screen.getByText(/Sin tamaño: no entra en el precio por litro/),
  ).toBeInTheDocument()
})

test('an entry with a container alone is grey, under its container', () => {
  render(
    <PriceHistoryBlock
      entries={[
        entry({
          amount: 3.48,
          pack: { ...SIX, container: 'botella' },
          purchased_at: '2026-11-10T10:00:00Z',
        }),
        entry({
          amount: 0.6,
          pack: { count: 1, content: null, unit: null, container: 'botella' },
          purchased_at: '2026-10-13T10:00:00Z',
        }),
      ]}
      displayStore={identity}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Mercadona/ }))
  expect(screen.getByText('6 × 1,5 L · botella')).toBeInTheDocument()
  expect(screen.getByText('botella')).toBeInTheDocument()
  expect(screen.getByText(/^0,60\s€\/ud$/)).toHaveClass(
    'phb__record-figure--left',
  )
  expect(
    screen.getByText(/Sin tamaño: no entra en el precio por litro/),
  ).toBeInTheDocument()
})

test('the footnote shows only when an entry is left out', () => {
  render(
    <PriceHistoryBlock
      entries={[
        entry({ amount: 3.48, pack: SIX }),
        entry({ amount: 3.3, pack: SIX, purchased_at: '2026-10-06T10:00:00Z' }),
      ]}
      displayStore={identity}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: /Mercadona/ }))
  expect(screen.queryByText(/no entra en el precio/)).not.toBeInTheDocument()
})
