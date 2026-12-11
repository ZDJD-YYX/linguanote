export interface AudioAnalysis {
  durationSec: number
  peaks: number[]
  pauseCount: number
  pauseSeconds: number
}

function rootMeanSquare(data: Float32Array, start: number, end: number): number {
  let sum = 0
  for (let i = start; i < end; i += 1) sum += data[i] * data[i]
  return end > start ? Math.sqrt(sum / (end - start)) : 0
}

export function computePeaks(buffer: AudioBuffer, buckets = 96): number[] {
  const data = buffer.getChannelData(0)
  const safeBuckets = Math.max(8, Math.min(240, Math.round(buckets)))
  const block = Math.max(1, Math.floor(data.length / safeBuckets))
  const peaks: number[] = []
  for (let bucket = 0; bucket < safeBuckets; bucket += 1) {
    const start = bucket * block
    const end = Math.min(data.length, start + block)
    let peak = 0
    for (let i = start; i < end; i += 1) peak = Math.max(peak, Math.abs(data[i]))
    peaks.push(peak)
  }
  const max = Math.max(0.001, ...peaks)
  return peaks.map((value) => Math.min(1, value / max))
}

export function detectPauses(buffer: AudioBuffer): { pauseCount: number; pauseSeconds: number } {
  const data = buffer.getChannelData(0)
  const frameSize = Math.max(1, Math.floor(buffer.sampleRate * 0.05))
  const rms: number[] = []
  for (let start = 0; start < data.length; start += frameSize) {
    rms.push(rootMeanSquare(data, start, Math.min(data.length, start + frameSize)))
  }
  if (!rms.length) return { pauseCount: 0, pauseSeconds: 0 }
  const max = Math.max(...rms)
  if (max < 0.002) return { pauseCount: 0, pauseSeconds: 0 }
  const threshold = Math.max(0.002, max * 0.08)
  const voiced = rms.map((value) => value >= threshold)
  const first = voiced.indexOf(true)
  const last = voiced.lastIndexOf(true)
  if (first < 0 || last <= first) return { pauseCount: 0, pauseSeconds: 0 }

  let pauseCount = 0
  let pauseFrames = 0
  let silenceRun = 0
  for (let index = first; index <= last; index += 1) {
    if (voiced[index]) {
      if (silenceRun >= 6) {
        pauseCount += 1
        pauseFrames += silenceRun
      }
      silenceRun = 0
    } else {
      silenceRun += 1
    }
  }
  return { pauseCount, pauseSeconds: pauseFrames * 0.05 }
}

export async function analyzeRecordedBlob(blob: Blob, buckets = 96): Promise<AudioAnalysis> {
  const context = new AudioContext()
  try {
    const buffer = await blob.arrayBuffer()
    const decoded = await context.decodeAudioData(buffer.slice(0))
    const peaks = computePeaks(decoded, buckets)
    const pauses = detectPauses(decoded)
    return {
      durationSec: decoded.duration,
      peaks,
      pauseCount: pauses.pauseCount,
      pauseSeconds: pauses.pauseSeconds
    }
  } finally {
    void context.close()
  }
}