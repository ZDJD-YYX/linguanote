import type { SpeakingTake } from './speakingStore'

export interface PeakPosition {
  index: number
  position: number
  value: number
}

export function calcWpm(transcript: string, durationSec: number): number {
  const cleaned = transcript.trim()
  if (!cleaned || cleaned.includes('未识别到') || durationSec <= 0) return 0
  const words = cleaned.split(/\s+/).filter(Boolean).length
  return Math.round((words / durationSec) * 60)
}

export function dayIndex(first: SpeakingTake, take: SpeakingTake): number {
  const firstDate = new Date(first.created_at)
  const date = new Date(take.created_at)
  if (Number.isNaN(firstDate.getTime()) || Number.isNaN(date.getTime())) return 1
  const firstDay = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate()).getTime()
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  return Math.max(1, Math.floor((day - firstDay) / 86_400_000) + 1)
}

export function localDayKey(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function topPeakPositions(peaks: number[], count = 3): PeakPosition[] {
  if (!peaks.length) return []
  const safeCount = Math.max(1, Math.min(6, count))
  const minimumGap = Math.max(2, Math.floor(peaks.length / 12))
  const candidates = peaks
    .map((value, index) => ({ index, value }))
    .sort((a, b) => b.value - a.value)
  const selected: Array<{ index: number; value: number }> = []
  for (const candidate of candidates) {
    if (selected.some((item) => Math.abs(item.index - candidate.index) < minimumGap)) continue
    selected.push(candidate)
    if (selected.length >= safeCount) break
  }
  const divisor = Math.max(1, peaks.length - 1)
  return selected
    .sort((a, b) => a.index - b.index)
    .map((item) => ({
      index: item.index,
      position: Math.round((item.index / divisor) * 100),
      value: Math.round(item.value * 100)
    }))
}

export function rhythmSimilarity(firstPeaks: number[], latestPeaks: number[]): number {
  const length = Math.min(firstPeaks.length, latestPeaks.length)
  if (length < 2) return 0
  const a = firstPeaks.slice(0, length)
  const b = latestPeaks.slice(0, length)
  const meanA = a.reduce((sum, value) => sum + value, 0) / length
  const meanB = b.reduce((sum, value) => sum + value, 0) / length
  let numerator = 0
  let denomA = 0
  let denomB = 0
  for (let index = 0; index < length; index += 1) {
    const da = a[index] - meanA
    const db = b[index] - meanB
    numerator += da * db
    denomA += da * da
    denomB += db * db
  }
  if (denomA <= 0 || denomB <= 0) return 0
  const correlation = numerator / Math.sqrt(denomA * denomB)
  return Math.round(Math.max(-1, Math.min(1, correlation)) * 50 + 50)
}

export function diffSegmentRatio(firstPeaks: number[], latestPeaks: number[]): number {
  const length = Math.min(firstPeaks.length, latestPeaks.length)
  if (length < 2) return 0.5
  let bestIndex = 0
  let bestDifference = -1
  for (let index = 0; index < length; index += 1) {
    const difference = Math.abs((firstPeaks[index] ?? 0) - (latestPeaks[index] ?? 0))
    if (difference > bestDifference) {
      bestDifference = difference
      bestIndex = index
    }
  }
  return bestIndex / Math.max(1, length - 1)
}

export function peakStability(firstPositions: PeakPosition[], latestPositions: PeakPosition[]): boolean {
  if (!firstPositions.length || !latestPositions.length) return false
  const count = Math.min(firstPositions.length, latestPositions.length)
  let total = 0
  for (let index = 0; index < count; index += 1) {
    total += Math.abs(firstPositions[index].position - latestPositions[index].position)
  }
  return total / count <= 8
}

export function milestoneTake(
  dailyTakes: Array<{ take: SpeakingTake; day: number }>,
  targetDay: number,
  tolerance: number
): SpeakingTake | null {
  let best: { take: SpeakingTake; distance: number } | null = null
  for (const item of dailyTakes) {
    const distance = Math.abs(item.day - targetDay)
    if (distance > tolerance) continue
    if (!best || distance < best.distance) best = { take: item.take, distance }
  }
  return best?.take ?? null
}