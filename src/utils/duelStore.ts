export interface DuelProgress {
  streak: number
  scenarios: string[]
  out: boolean
  wrongs: number
  updated_at: string
}

export type DuelProgressMap = Record<string, DuelProgress>

const STORAGE_KEY = 'linguanote.duel.v1'

function readAll(): DuelProgressMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return {}
    const result: DuelProgressMap = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (!value || typeof value !== 'object') continue
      const row = value as Partial<DuelProgress>
      result[key] = {
        streak: Number.isFinite(row.streak) ? Math.max(0, Number(row.streak)) : 0,
        scenarios: Array.isArray(row.scenarios) ? row.scenarios.filter((item) => typeof item === 'string') : [],
        out: row.out === true,
        wrongs: Number.isFinite(row.wrongs) ? Math.max(0, Number(row.wrongs)) : 0,
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : ''
      }
    }
    return result
  } catch {
    return {}
  }
}

function writeAll(map: DuelProgressMap): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {
    // localStorage is best-effort
  }
}

export function loadDuelProgress(): DuelProgressMap {
  return readAll()
}

export function saveDuelProgress(map: DuelProgressMap): void {
  writeAll(map)
}

export function resetDuelProgress(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // ignore
  }
}

export function emptyProgress(): DuelProgress {
  return { streak: 0, scenarios: [], out: false, wrongs: 0, updated_at: '' }
}