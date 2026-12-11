export interface OutputEvent {
  id: string
  seconds: number
  source: 'free'
  note: string
  created_at: string
}

export interface OutputSummary {
  goal: number
  seconds: number
  remaining: number
  percent: number
  events: OutputEvent[]
  week_start: string
  week_end: string
}

export const WEEKLY_OUTPUT_GOAL_SECONDS = 15 * 60
export const MIN_OUTPUT_SECONDS = 10
const STORAGE_KEY = 'linguanote.output.v1'
const MAX_EVENTS = 300
export const OUTPUT_UPDATED_EVENT = 'linguanote:output-updated'

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function localDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function outputWeekBounds(reference = new Date()): { start: Date; end: Date } {
  const start = new Date(reference)
  const day = (start.getDay() + 6) % 7
  start.setDate(start.getDate() - day)
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  return { start, end }
}

function readEvents(): OutputEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (item): item is OutputEvent =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as OutputEvent).id === 'string' &&
          Number.isFinite((item as OutputEvent).seconds) &&
          typeof (item as OutputEvent).created_at === 'string'
      )
      .map((item) => ({
        ...item,
        seconds: Math.max(0, Number(item.seconds)),
        source: 'free' as const,
        note: typeof item.note === 'string' ? item.note : ''
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  } catch {
    return []
  }
}

function writeEvents(events: OutputEvent[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(events.slice(0, MAX_EVENTS)))
  } catch {
    // localStorage is best-effort
  }
}

export function summarizeOutputEvents(events: OutputEvent[], reference = new Date()): OutputSummary {
  const { start, end } = outputWeekBounds(reference)
  const startTime = start.getTime()
  const endTime = end.getTime()
  const weekly = events
    .filter((event) => {
      const time = new Date(event.created_at).getTime()
      return Number.isFinite(time) && time >= startTime && time < endTime
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const seconds = weekly.reduce((sum, event) => sum + Math.max(0, event.seconds), 0)
  return {
    goal: WEEKLY_OUTPUT_GOAL_SECONDS,
    seconds,
    remaining: Math.max(0, WEEKLY_OUTPUT_GOAL_SECONDS - seconds),
    percent: Math.min(100, Math.round((seconds / WEEKLY_OUTPUT_GOAL_SECONDS) * 100)),
    events: weekly,
    week_start: localDateKey(start),
    week_end: localDateKey(new Date(end.getTime() - 1))
  }
}

export function loadOutputEvents(): OutputEvent[] {
  return readEvents()
}

export function outputSummary(reference = new Date()): OutputSummary {
  return summarizeOutputEvents(readEvents(), reference)
}

export function recordOutput(seconds: number, note = ''): OutputEvent | null {
  const effective = Math.round(seconds)
  if (effective < MIN_OUTPUT_SECONDS) return null
  const event: OutputEvent = {
    id: newId(),
    seconds: effective,
    source: 'free',
    note: note.slice(0, 120),
    created_at: new Date().toISOString()
  }
  const events = [event, ...readEvents()]
  writeEvents(events)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OUTPUT_UPDATED_EVENT))
  }
  return event
}

export function formatOutputSeconds(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  if (safe < 60) return `${safe} 秒`
  const minutes = Math.floor(safe / 60)
  const rest = safe % 60
  return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`
}