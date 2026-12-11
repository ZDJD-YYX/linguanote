import type { GeneratedDrama } from '@shared/types'

export interface SavedDrama {
  group_key: string
  group_label: string
  created_at: string
  drama: GeneratedDrama
  scene_index: number
}

const STORAGE_KEY = 'linguanote.drama.v1'
const MAX_DRAMAS = 8

function readAll(): SavedDrama[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is SavedDrama =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as SavedDrama).group_key === 'string' &&
          typeof (item as SavedDrama).group_label === 'string' &&
          Array.isArray((item as SavedDrama).drama?.scenes)
      )
      .map((item) => ({
        ...item,
        scene_index: Number.isInteger(item.scene_index) ? Math.max(0, Math.min(6, item.scene_index)) : 0
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  } catch {
    return []
  }
}

function writeAll(items: SavedDrama[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_DRAMAS)))
  } catch {
    // localStorage is best-effort
  }
}

export function listSavedDramas(): SavedDrama[] {
  return readAll()
}

export function findSavedDrama(groupKey: string): SavedDrama | null {
  return readAll().find((item) => item.group_key === groupKey) ?? null
}

export function saveDrama(groupKey: string, groupLabel: string, drama: GeneratedDrama): SavedDrama {
  const items = readAll().filter((item) => item.group_key !== groupKey)
  const saved: SavedDrama = {
    group_key: groupKey,
    group_label: groupLabel,
    created_at: new Date().toISOString(),
    drama,
    scene_index: 0
  }
  items.unshift(saved)
  writeAll(items)
  return saved
}

export function updateDramaScene(groupKey: string, sceneIndex: number): void {
  const items = readAll()
  const target = items.find((item) => item.group_key === groupKey)
  if (!target) return
  target.scene_index = Math.max(0, Math.min(6, sceneIndex))
  writeAll(items)
}

export function deleteDrama(groupKey: string): boolean {
  const items = readAll()
  const next = items.filter((item) => item.group_key !== groupKey)
  if (next.length === items.length) return false
  writeAll(next)
  return true
}