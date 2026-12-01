export const BOARD_NAMES = [
  'kraft',
  'lino',
  'salvia',
  'niebla',
  'barro',
  'pizarra',
] as const

export type BoardName = (typeof BOARD_NAMES)[number]

export function asBoardName(value: string | null | undefined): BoardName {
  return BOARD_NAMES.includes(value as BoardName)
    ? (value as BoardName)
    : 'kraft'
}
