import type { GeneratedScenario } from '@shared/types'

export interface SavedScenario extends GeneratedScenario {
  id: string
  created_at: string
  checked: number[]
}

const STORAGE_KEY = 'linguanote.scenarios.v1'
const MAX_SCENARIOS = 12

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function readAll(): SavedScenario[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is SavedScenario =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as SavedScenario).id === 'string' &&
          typeof (item as SavedScenario).title === 'string' &&
          Array.isArray((item as SavedScenario).dialogue)
      )
      .map((item) => ({
        ...item,
        checked: Array.isArray(item.checked) ? item.checked.filter((index) => Number.isInteger(index)) : []
      }))
  } catch {
    return []
  }
}

function writeAll(items: SavedScenario[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_SCENARIOS)))
  } catch {
    // localStorage is best-effort
  }
}

export function listSavedScenarios(): SavedScenario[] {
  return readAll().sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export function getSavedScenario(id: string): SavedScenario | null {
  return readAll().find((item) => item.id === id) ?? null
}

export function saveScenario(scenario: GeneratedScenario): SavedScenario {
  const saved: SavedScenario = {
    ...scenario,
    id: newId(),
    created_at: new Date().toISOString(),
    checked: []
  }
  const items = readAll()
  items.unshift(saved)
  writeAll(items)
  return saved
}

export function updateScenarioChecked(id: string, checked: number[]): void {
  const items = readAll()
  const target = items.find((item) => item.id === id)
  if (!target) return
  target.checked = checked.filter((index) => Number.isInteger(index))
  writeAll(items)
}

export function deleteSavedScenario(id: string): boolean {
  const items = readAll()
  const next = items.filter((item) => item.id !== id)
  if (next.length === items.length) return false
  writeAll(next)
  return true
}