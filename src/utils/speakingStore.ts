export interface SpeakingTake {
  id?: number
  sentence_key: string
  sentence: string
  lang: string
  transcript: string
  score: number
  duration_sec: number
  pause_count: number
  peaks: number[]
  created_at: string
  audio: Blob
}

const DB_NAME = 'linguanote-speaking'
const STORE = 'takes'
const DB_VERSION = 1
let dbPromise: Promise<IDBDatabase> | null = null

export function sentenceStorageKey(sentence: string): string {
  return sentence.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
}

function openDb(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) return Promise.reject(new Error('当前浏览器不支持本机录音存储'))
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true })
        store.createIndex('sentence_key', 'sentence_key', { unique: false })
        store.createIndex('created_at', 'created_at', { unique: false })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('录音存储打开失败'))
  })
  return dbPromise
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('录音存储请求失败'))
  })
}

export async function saveSpeakingTake(take: SpeakingTake): Promise<number> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    const request = transaction.objectStore(STORE).add(take)
    request.onsuccess = () => resolve(Number(request.result))
    request.onerror = () => reject(request.error ?? new Error('录音保存失败'))
  })
}

export async function getLatestSpeakingTake(sentenceKey: string): Promise<SpeakingTake | null> {
  const db = await openDb()
  const transaction = db.transaction(STORE, 'readonly')
  const index = transaction.objectStore(STORE).index('sentence_key')
  const rows = await requestResult(index.getAll(sentenceKey))
  if (!rows.length) return null
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null
}

export async function listSpeakingTakes(limit = 20): Promise<SpeakingTake[]> {
  const db = await openDb()
  const transaction = db.transaction(STORE, 'readonly')
  const rows = await requestResult(transaction.objectStore(STORE).getAll())
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, Math.max(1, limit))
}