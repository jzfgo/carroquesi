import type { CategoryRead } from '../types'
import { getCategories } from './api'
import { foldText } from './foldText'

const collator = new Intl.Collator('es')

let loaded: CategoryRead[] = []
let loading: Promise<CategoryRead[]> | null = null

export function loadCategories(
  getToken: () => Promise<string>,
): Promise<CategoryRead[]> {
  loading ??= getCategories(getToken).then(
    (categories) => {
      loaded = sortCategories(categories)
      return loaded
    },
    () => {
      loading = null
      return loaded
    },
  )
  return loading
}

export function categoryName(id: string): string | null {
  return loaded.find((category) => category.id === id)?.name ?? null
}

export function sortCategories(categories: CategoryRead[]): CategoryRead[] {
  return [...categories].sort((a, b) => collator.compare(a.name, b.name))
}

export function matchesCategory(name: string, query: string): boolean {
  const typed = foldText(query).split(/\s+/).filter(Boolean)
  const words = foldText(name).split(/[^\p{L}\p{N}]+/u)
  return typed.every((part) => words.some((word) => word.startsWith(part)))
}
