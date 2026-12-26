import { fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import type { PackFormat } from '../lib/itemCost'
import { PackFormatField } from './PackFormatField'

function renderField(
  props: Partial<Parameters<typeof PackFormatField>[0]> = {},
) {
  const onChange = vi.fn()
  render(
    <PackFormatField
      initial={null}
      price={1.45}
      units={1}
      onChange={onChange}
      {...props}
    />,
  )
  return { onChange }
}

const container = () => screen.getByRole('textbox', { name: 'Envase' })

test('a container alone is a format, priced per pack', () => {
  const { onChange } = renderField()
  fireEvent.change(container(), { target: { value: 'Brik' } })
  expect(onChange).toHaveBeenLastCalledWith({
    count: 1,
    content: null,
    unit: null,
    container: 'brik',
  })
  expect(
    screen.getByText(
      'Sin peso, el precio es por envase. Añade el peso para comparar por litro.',
    ),
  ).toBeInTheDocument()
})

test('the container field opens with the stored container', () => {
  const pack: PackFormat = {
    count: 6,
    content: 1.5,
    unit: 'l',
    container: 'botella',
  }
  renderField({ initial: pack })
  expect(container()).toHaveValue('botella')
})

test('typing suggests the containers already used, then the fixed list', () => {
  renderField({ containers: ['bolsa'] })
  fireEvent.change(container(), { target: { value: 'bo' } })
  const options = screen
    .getAllByRole('option')
    .map((option) => option.textContent)
  expect(options).toEqual(['bolsa', 'bote', 'botella', 'botellín'])
})

test('a picked suggestion fills the field and closes the list', () => {
  const { onChange } = renderField()
  fireEvent.change(container(), { target: { value: 'gar' } })
  fireEvent.click(screen.getByRole('option', { name: 'garrafa' }))
  expect(container()).toHaveValue('garrafa')
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  expect(onChange).toHaveBeenLastCalledWith(
    expect.objectContaining({ container: 'garrafa' }),
  )
})

test('the list closes when the field loses focus', () => {
  renderField()
  fireEvent.change(container(), { target: { value: 'b' } })
  fireEvent.blur(container())
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
})

test('a line with a barcode warns once a format field is touched', () => {
  renderField({ hasEan: true })
  const warning = /se quita el código de barras/
  expect(screen.queryByText(warning)).not.toBeInTheDocument()
  fireEvent.change(container(), { target: { value: 'lata' } })
  expect(screen.getByText(warning)).toBeInTheDocument()
})

test('a line with no barcode never warns', () => {
  renderField()
  fireEvent.change(container(), { target: { value: 'lata' } })
  expect(
    screen.queryByText(/se quita el código de barras/),
  ).not.toBeInTheDocument()
})

test('the source note goes once a field is touched', () => {
  renderField({
    initial: { count: 1, content: 1, unit: 'l', container: 'brik' },
    sourceNote: 'Sacado de la línea del ticket. Corrígelo si no es así.',
  })
  expect(screen.getByText(/Sacado de la línea del ticket/)).toBeInTheDocument()
  fireEvent.change(container(), { target: { value: 'botella' } })
  expect(
    screen.queryByText(/Sacado de la línea del ticket/),
  ).not.toBeInTheDocument()
})

const suggestionList = () =>
  screen.queryByRole('listbox', { name: 'Sugerencias de envase' })

test('Escape closes only the list, and a tap on the field opens it again', () => {
  const onDocumentKey = vi.fn()
  document.addEventListener('keydown', onDocumentKey)
  renderField()
  fireEvent.focus(container())
  expect(suggestionList()).toBeInTheDocument()

  fireEvent.keyDown(container(), { key: 'Escape' })
  expect(suggestionList()).not.toBeInTheDocument()
  expect(onDocumentKey).not.toHaveBeenCalled()

  fireEvent.click(container())
  expect(suggestionList()).toBeInTheDocument()

  fireEvent.keyDown(container(), { key: 'Escape' })
  fireEvent.keyDown(container(), { key: 'Escape' })
  expect(onDocumentKey).toHaveBeenCalledOnce()
  document.removeEventListener('keydown', onDocumentKey)
})

test('a tap outside closes the list and keeps the text', () => {
  renderField()
  fireEvent.focus(container())
  fireEvent.change(container(), { target: { value: 'bo' } })
  fireEvent.pointerDown(suggestionList()!)
  expect(suggestionList()).toBeInTheDocument()

  fireEvent.pointerDown(screen.getByText('Unidades'))
  expect(suggestionList()).not.toBeInTheDocument()
  expect(container()).toHaveValue('bo')
})

test('a swipe over the list never reaches the sheet', () => {
  const onTouchStart = vi.fn()
  render(
    <div onTouchStart={onTouchStart}>
      <PackFormatField initial={null} price={1} units={1} onChange={vi.fn()} />
    </div>,
  )
  fireEvent.focus(container())
  fireEvent.touchStart(suggestionList()!)
  expect(onTouchStart).not.toHaveBeenCalled()
  fireEvent.touchStart(container())
  expect(onTouchStart).toHaveBeenCalledOnce()
})
