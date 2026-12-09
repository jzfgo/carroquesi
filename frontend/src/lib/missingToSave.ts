export interface MissingToSave {
  store: boolean
  date: boolean
  unnamedLines: number
  nothingToSave?: 'ticket' | 'cart' | null
}

const NOTHING_TO_SAVE = {
  ticket: 'marca al menos una línea',
  cart: 'deja al menos un producto del carro',
}

export function missingToSaveText({
  store,
  date,
  unnamedLines,
  nothingToSave = null,
}: MissingToSave): string | null {
  const fields = [store && 'la tienda', date && 'la fecha'].filter(Boolean)
  const steps = [
    fields.length > 0 && `indica ${fields.join(' y ')}`,
    unnamedLines > 0 &&
      `asigna un producto a ${unnamedLines} ${unnamedLines === 1 ? 'línea' : 'líneas'}`,
    nothingToSave && NOTHING_TO_SAVE[nothingToSave],
  ].filter(Boolean)
  if (steps.length === 0) return null
  const todo = steps.join(' y ')
  return `${todo.charAt(0).toUpperCase()}${todo.slice(1)} para guardar esta compra`
}
