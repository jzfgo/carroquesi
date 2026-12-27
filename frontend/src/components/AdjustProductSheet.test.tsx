import { fireEvent, render, screen } from '@testing-library/react'
import { Activity } from 'react'
import { expect, test, vi } from 'vitest'
import { AdjustProductSheet, type DraftLine } from './AdjustProductSheet'

const base: DraftLine = {
  item_id: 'i1',
  name: 'Leche',
  brand: null,
  quantity: '6',
  price: null,
  price_per: null,
  included: true,
  suggested: null,
  ean: null,
  bought_by_weight: false,
  label: null,
  pack: null,
}

function renderSheet(over: Partial<DraftLine> = {}, isNew = false) {
  const onDone = vi.fn()
  const onRemove = vi.fn()
  const onBack = vi.fn()
  render(
    <AdjustProductSheet
      line={{ ...base, ...over }}
      isNew={isNew}
      onDone={onDone}
      onRemove={onRemove}
      onBack={onBack}
    />,
  )
  return { onDone, onRemove, onBack }
}

test('an edited editor stays dirty while hidden under Activity', () => {
  const onDirtyChange = vi.fn()
  const { rerender } = render(
    <Activity mode="visible">
      <AdjustProductSheet
        line={base}
        isNew={false}
        onDone={vi.fn()}
        onRemove={vi.fn()}
        onBack={vi.fn()}
        onDirtyChange={onDirtyChange}
      />
    </Activity>,
  )
  fireEvent.change(screen.getByPlaceholderText('Nombre del producto'), {
    target: { value: 'Leche entera' },
  })
  expect(onDirtyChange).toHaveBeenLastCalledWith(true)

  rerender(
    <Activity mode="hidden">
      <AdjustProductSheet
        line={base}
        isNew={false}
        onDone={vi.fn()}
        onRemove={vi.fn()}
        onBack={vi.fn()}
        onDirtyChange={onDirtyChange}
      />
    </Activity>,
  )
  expect(onDirtyChange).toHaveBeenLastCalledWith(true)
})

test('Hecho with no edits preserves a €/kg line without rounding or dropping its unit', () => {
  const original: DraftLine = {
    ...base,
    name: 'Ternera',
    quantity: null,
    price: 1.239,
    price_per: 'KILOGRAM',
  }
  const { onDone } = renderSheet(original)
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(onDone).toHaveBeenCalledWith(original)
})

test('editing only the name of a €/kg line keeps its raw price and KILOGRAM unit', () => {
  const original: DraftLine = {
    ...base,
    name: 'Ternera',
    quantity: null,
    price: 2.999,
    price_per: 'KILOGRAM',
  }
  const { onDone } = renderSheet(original)
  fireEvent.change(screen.getByPlaceholderText('Nombre del producto'), {
    target: { value: 'Ternera gallega' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'Ternera gallega',
      price: 2.999,
      price_per: 'KILOGRAM',
    }),
  )
})

test('changing only the quantity of a €/kg line keeps its raw price and re-derives the unit', () => {
  const original: DraftLine = {
    ...base,
    name: 'Ternera',
    quantity: null,
    price: 2.999,
    price_per: 'KILOGRAM',
  }
  const { onDone } = renderSheet(original)
  fireEvent.change(screen.getByPlaceholderText('6'), {
    target: { value: '3' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({
      quantity: '3',
      price: 2.999,
      price_per: null,
    }),
  )
})

test('typing a weight as the quantity of a /ud line saves it as €/kg', () => {
  const { onDone } = renderSheet({ quantity: '6', price: 2, price_per: null })
  fireEvent.change(screen.getByPlaceholderText('6'), {
    target: { value: '1,2 kg' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({
      quantity: '1,2 kg',
      price: 2,
      price_per: 'KILOGRAM',
    }),
  )
})

test('a €/kg line with no quantity shows /kg and no line total', () => {
  renderSheet({ quantity: null, price: 2.999, price_per: 'KILOGRAM' })
  expect(screen.getByText('/kg')).toBeInTheDocument()
  expect(screen.queryByText('/ud')).not.toBeInTheDocument()
  expect(screen.getByText('—')).toBeInTheDocument()
})

test('repricing a €/kg line with no quantity keeps it €/kg', () => {
  const { onDone } = renderSheet({
    quantity: null,
    price: 2.999,
    price_per: 'KILOGRAM',
  })
  fireEvent.change(screen.getByDisplayValue('3,00'), {
    target: { value: '3,49' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({ price: 3.49, price_per: 'KILOGRAM' }),
  )
})

test('the unit is derived from the quantity — /ud for a count, /kg for a weight', () => {
  renderSheet({ quantity: '6' })
  expect(screen.getByText('/ud')).toBeInTheDocument()

  fireEvent.change(screen.getByPlaceholderText('6'), {
    target: { value: '500 ml' },
  })
  expect(screen.getByText('/kg')).toBeInTheDocument()
})

test('the line total is quantity × price', () => {
  renderSheet({ quantity: '6' })
  fireEvent.change(screen.getByPlaceholderText('0,00'), {
    target: { value: '1,15' },
  })
  expect(screen.getByText(/6,90/)).toBeInTheDocument()
})

test('«Quitar del carro» drops the line', () => {
  const { onRemove } = renderSheet()
  fireEvent.click(screen.getByText('Quitar del carro'))
  expect(onRemove).toHaveBeenCalled()
})

test('a blank line shows «Descartar» instead of «Quitar del carro»', () => {
  renderSheet({ item_id: null, name: '' }, true)
  expect(screen.getByText('Descartar')).toBeInTheDocument()
  expect(screen.queryByText('Quitar del carro')).not.toBeInTheDocument()
})

test('confirming the suggested price sets it; Hecho then saves that price', () => {
  const { onDone } = renderSheet({
    quantity: '1 kg',
    suggested: { price: 2.49, price_per: 'KILOGRAM' },
  })
  expect(
    screen.getByText('¿Usar el último precio registrado en esta tienda?'),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Usar el precio sugerido'))
  fireEvent.click(screen.getByText('Hecho'))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({ price: 2.49, price_per: 'KILOGRAM' }),
  )
})

test('confirming a €/kg suggestion on a line with no quantity saves it €/kg', () => {
  const { onDone } = renderSheet({
    quantity: null,
    suggested: { price: 2.49, price_per: 'KILOGRAM' },
  })
  expect(screen.getByText('/kg')).toBeInTheDocument()
  fireEvent.click(screen.getByLabelText('Usar el precio sugerido'))
  expect(screen.getByText('/kg')).toBeInTheDocument()
  fireEvent.click(screen.getByText('Hecho'))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({ price: 2.49, price_per: 'KILOGRAM' }),
  )
})

test('confirming a per-unit suggestion on a line weighed by its quantity saves it per unit', () => {
  const { onDone } = renderSheet({
    quantity: '500 g',
    suggested: { price: 3, price_per: null },
  })
  fireEvent.click(screen.getByLabelText('Usar el precio sugerido'))
  fireEvent.click(screen.getByText('Hecho'))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({ price: 3, price_per: null }),
  )
})

test('confirming a suggestion after typing a quantity takes the unit from the quantity', () => {
  const { onDone } = renderSheet({
    quantity: null,
    suggested: { price: 2.49, price_per: 'KILOGRAM' },
  })
  fireEvent.change(screen.getByPlaceholderText('6'), {
    target: { value: '3' },
  })
  fireEvent.click(screen.getByLabelText('Usar el precio sugerido'))
  fireEvent.click(screen.getByText('Hecho'))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({ quantity: '3', price: 2.49, price_per: null }),
  )
})

test('typing a price other than the suggestion takes the unit from the quantity', () => {
  const { onDone } = renderSheet({
    quantity: null,
    suggested: { price: 2.49, price_per: 'KILOGRAM' },
  })
  fireEvent.change(screen.getByPlaceholderText('2,49'), {
    target: { value: '1,99' },
  })
  fireEvent.click(screen.getByText('Hecho'))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({ price: 1.99, price_per: null }),
  )
})

test('an untouched suggestion saves without a price (bought, unpriced)', () => {
  const { onDone } = renderSheet({
    suggested: { price: 2.49, price_per: null },
  })
  fireEvent.click(screen.getByText('Hecho'))
  expect(onDone).toHaveBeenCalledWith(expect.objectContaining({ price: null }))
})

test('Hecho is disabled until the product has a name', () => {
  renderSheet({ name: '' })
  expect(screen.getByText('Hecho')).toBeDisabled()
})

test('with no format, «Formato» folds into one «Añadir formato» row', () => {
  renderSheet()
  expect(
    screen.queryByRole('textbox', { name: 'Peso de cada unidad' }),
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Añadir formato/ }))
  expect(
    screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
  ).toBeInTheDocument()
})

test('a format opens the block and shows the price per litre at once', () => {
  renderSheet({
    quantity: '2',
    price: 3.48,
    pack: { count: 6, content: 1.5, unit: 'l' },
  })
  expect(screen.getByText('Precio / L')).toBeInTheDocument()
  expect(screen.getByText(/^0,39\s€$/)).toBeInTheDocument()
  expect(screen.getByText('18 L')).toBeInTheDocument()
})

test('Hecho saves the typed format on the line', () => {
  const { onDone } = renderSheet({ price: 3.6, quantity: '1' })
  fireEvent.click(screen.getByRole('button', { name: /Añadir formato/ }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Unidades por envase' }),
    { target: { value: '12' } },
  )
  expect(screen.getByText('Precio / ud')).toBeInTheDocument()
  expect(screen.getByText('12 ud')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({
      pack: { count: 12, content: null, unit: null },
      packEdited: true,
    }),
  )
})

test('a weight with no unit keeps Hecho disabled', () => {
  renderSheet()
  fireEvent.click(screen.getByRole('button', { name: /Añadir formato/ }))
  fireEvent.change(
    screen.getByRole('textbox', { name: 'Peso de cada unidad' }),
    { target: { value: '500' } },
  )
  expect(screen.getByRole('alert')).toHaveTextContent('Añade la unidad')
  expect(screen.getByRole('button', { name: 'Hecho' })).toBeDisabled()
})

test('a weighed line has no «Formato»', () => {
  renderSheet({ quantity: '1,02 kg' })
  expect(
    screen.queryByRole('button', { name: /Añadir formato/ }),
  ).not.toBeInTheDocument()
})

const cutFromName: Partial<DraftLine> = {
  name: 'Medias',
  quantity: '1',
  ean: '8410188012374',
  pack: { count: 1, content: null, unit: null, container: 'malla' },
  packFromName: true,
  nameAsEntered: 'Medias de malla',
}

test('undoing a format from the name puts the text back and empties the format', () => {
  const { onDone } = renderSheet(cutFromName)

  fireEvent.click(
    screen.getByRole('button', {
      name: 'Deshacer: dejar «malla» en el nombre',
    }),
  )

  expect(screen.getByPlaceholderText('Nombre del producto')).toHaveValue(
    'Medias de malla',
  )
  expect(screen.getByRole('textbox', { name: 'Envase' })).toHaveValue('')
  expect(
    screen.getByText('«malla» vuelve al nombre y se queda en él.'),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Hecho' }))
  expect(onDone).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'Medias de malla',
      pack: null,
      packEdited: false,
      packUndone: true,
      ean: '8410188012374',
    }),
  )
})

test('a format from the name with no typed name to go back to has no undo', () => {
  renderSheet({ ...cutFromName, nameAsEntered: null })
  expect(screen.getByText(/Sacado del nombre del producto/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^Deshacer/ })).toBeNull()
})

test('limits the length of the brand', () => {
  renderSheet({ brand: 'Hacendado' })
  expect(screen.getByDisplayValue('Hacendado')).toHaveAttribute(
    'maxlength',
    '200',
  )
})
