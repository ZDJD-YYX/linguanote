import type { PenpalLetterData } from './penpalPackage'

export interface PenpalLetter extends PenpalLetterData {
  direction: 'sent' | 'received'
  audio: Blob
}

const DB_NAME = 'linguanote-penpal'
const STORE = 'letters'
const DB_VERSION = 1
let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) return Promise.reject(new Error('当前浏览器不支持本机笔友信箱'))
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('thread_id', 'thread_id', { unique: false })
        store.createIndex('created_at', 'created_at', { unique: false })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('笔友信箱打开失败'))
  })
  return dbPromise
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('笔友信箱请求失败'))
  })
}

export async function savePenpalLetter(letter: PenpalLetter): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    const request = transaction.objectStore(STORE).put(letter)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('笔友信保存失败'))
  })
}

export async function listPenpalLetters(): Promise<PenpalLetter[]> {
  const db = await openDb()
  const transaction = db.transaction(STORE, 'readonly')
  const rows = await requestResult(transaction.objectStore(STORE).getAll())
  return rows.sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function deletePenpalLetter(id: string): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE, 'readwrite')
    const request = transaction.objectStore(STORE).delete(id)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('删除失败'))
  })
}

export async function hasPenpalLetter(id: string): Promise<boolean> {
  const db = await openDb()
  const transaction = db.transaction(STORE, 'readonly')
  const row = await requestResult(transaction.objectStore(STORE).get(id))
  return Boolean(row)
}