import type {
  AiChatHandlers,
  AiChatRequest,
  AiExplainResult,
  AiQuota,
  ApiResponse,
  AuthInfo,
  DramaResult,
  ConjugationForm,
  CsvImportResult,
  DailyPoint,
  DashboardData,
  GrammarDetail,
  GrammarList,
  HeatmapPoint,
  NoteList,
  NoteSummary,
  PracticeAnswerResult,
  PracticeMistakeList,
  PracticeQuestion,
  RadarResponse,
  ReviewAnswer,
  ReviewQueue,
  ReviewSummary,
  ScenarioResult,
  SearchResult,
  SettingsData,
  StatsOverview,
  WordDetail,
  WordRelations,
  WordSummary,
  WordbookList
} from '@shared/types'
import { reportApiFailure, reportApiSuccess } from '@/composables/useSystemStatus'

export const UNAUTHORIZED_EVENT = 'linguanote:unauthorized'

const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/+$/, '')

export class ApiError extends Error {
  code: number
  status: number

  constructor(message: string, code: number, status: number) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(API_BASE + path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init
  })
  const body = (await response.json().catch(() => null)) as ApiResponse<T> | null
  if (!response.ok || !body || body.code !== 0) {
    const error = new ApiError(body?.message ?? '网络请求失败', body?.code ?? 50001, response.status)
    reportApiFailure(error.code, error.message)
    if (
      response.status === 401 &&
      path !== '/api/auth/login' &&
      path !== '/api/auth/me' &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT))
    }
    throw error
  }
  reportApiSuccess(path)
  return body.data
}

function query(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export const api = {
  login: (password: string) =>
    request<{ expires_in: number }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password })
    }),
  logout: () => request<null>('/api/auth/logout', { method: 'POST' }),
  me: () => request<AuthInfo>('/api/auth/me'),
  search: (params: { q: string; lang?: string; pos?: string; exam?: string; limit?: number }) =>
    request<SearchResult>('/api/search' + query(params)),
  getWord: (id: number) => request<WordDetail>(`/api/words/${id}`),
  lookupWord: (term: string, lang = 'all') =>
    request<WordSummary>('/api/words/lookup' + query({ term, lang })),
  getRelations: (id: number) => request<WordRelations>(`/api/words/${id}/relations`),
  getConjugations: (id: number) =>
    request<{ forms: ConjugationForm[] }>(`/api/words/${id}/conjugations`),
  listGrammar: (params: { lang?: string; level?: string; q?: string; limit?: number; offset?: number }) =>
    request<GrammarList>('/api/grammar' + query(params)),
  getGrammar: (id: number) => request<GrammarDetail>(`/api/grammar/${id}`),
  listNotes: (params: { target_type?: string; target_id?: number; q?: string }) =>
    request<NoteList>('/api/notes' + query(params)),
  createNote: (payload: { target_type: 'word' | 'grammar'; target_id: number; content: string }) =>
    request<NoteSummary>('/api/notes', { method: 'POST', body: JSON.stringify(payload) }),
  updateNote: (id: number, content: string) =>
    request<NoteSummary>(`/api/notes/${id}`, { method: 'PATCH', body: JSON.stringify({ content }) }),
  deleteNote: (id: number) => request<null>(`/api/notes/${id}`, { method: 'DELETE' }),
  listWordbook: (params: { lang?: string; tag?: string; q?: string; sort?: string; limit?: number; offset?: number }) =>
    request<WordbookList>('/api/wordbook' + query(params)),
  addWordbook: (wordId: number, sourceContext = '') =>
    request<{ created: boolean }>('/api/wordbook', {
      method: 'POST',
      body: JSON.stringify({ word_id: wordId, source_context: sourceContext })
    }),
  removeWordbook: (wordId: number) => request<null>(`/api/wordbook/${wordId}`, { method: 'DELETE' }),
  updateWordbookTag: (wordId: number, tag: string) =>
    request<null>(`/api/wordbook/${wordId}`, { method: 'PATCH', body: JSON.stringify({ tag }) }),
  exportWordbookCsv: async (lang = 'all'): Promise<string> => {
    const response = await fetch(API_BASE + '/api/wordbook/export' + query({ lang }), {
      credentials: 'same-origin'
    })
    if (!response.ok) throw new ApiError('导出失败', 50001, response.status)
    return response.text()
  },
  importWordbookCsv: (csv: string) =>
    request<CsvImportResult>('/api/wordbook/import', { method: 'POST', body: JSON.stringify({ csv }) }),
  reviewQueue: (limit = 30, lang = 'all') =>
    request<ReviewQueue>('/api/review/queue' + query({ limit, lang })),
  answerReview: (cardId: number, rating: number) =>
    request<ReviewAnswer>('/api/review/answer', {
      method: 'POST',
      body: JSON.stringify({ card_id: cardId, rating })
    }),
  reviewSummary: () => request<ReviewSummary>('/api/review/summary'),
  reviewRadar: (limit = 8) => request<RadarResponse>('/api/review/radar' + query({ limit })),
  dashboard: () => request<DashboardData>('/api/dashboard'),
  statsOverview: () => request<StatsOverview>('/api/stats/overview'),
  statsHeatmap: (days = 182) => request<HeatmapPoint[]>('/api/stats/heatmap' + query({ days })),
  statsDaily: (days = 7) => request<DailyPoint[]>('/api/stats/daily' + query({ days })),
  getSettings: () => request<SettingsData>('/api/settings'),
  updateSettings: (patch: Partial<SettingsData>) =>
    request<SettingsData>('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) }),
  practiceQuestions: (params: { lang?: string; type?: string; grammar_id?: number; word_id?: number; limit?: number }) =>
    request<PracticeQuestion[]>('/api/practice/questions' + query(params)),
  practiceQuestion: (id: number) => request<PracticeQuestion>(`/api/practice/questions/${id}`),
  answerPractice: (questionId: number, answer: string) =>
    request<PracticeAnswerResult>('/api/practice/answer', {
      method: 'POST',
      body: JSON.stringify({ question_id: questionId, answer })
    }),
  practiceMistakes: (params: { lang?: string; mastered?: string }) =>
    request<PracticeMistakeList>('/api/practice/mistakes' + query(params)),
  aiQuota: () => request<AiQuota>('/api/ai/quota'),
  aiExplain: (payload: { text: string; lang: string; context?: string; mode?: 'explain' | 'examples' | 'translate' }) =>
    request<AiExplainResult>('/api/ai/explain', { method: 'POST', body: JSON.stringify(payload) }),
  generateScenario: (payload: { task: string; deadline?: string; lang: string }) =>
    request<ScenarioResult>('/api/ai/scenario', { method: 'POST', body: JSON.stringify(payload) }),
  generateDrama: (payload: {
    lang: string
    target_label: string
    prompt: string
    correct_answer: string
    last_answer?: string
    explanation?: string
  }) => request<DramaResult>('/api/ai/drama', { method: 'POST', body: JSON.stringify(payload) }),
  streamAiChat: async (
    payload: AiChatRequest,
    handlers: AiChatHandlers,
    options?: { signal?: AbortSignal }
  ): Promise<void> => {
    const response = await fetch(API_BASE + '/api/ai/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: options?.signal
    })
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as
        | { code?: number; message?: string }
        | null
      throw new ApiError(body?.message ?? 'AI 对话暂不可用', body?.code ?? 50301, response.status)
    }
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        let event = 'message'
        let data = ''
        for (const line of chunk.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim()
          else if (line.startsWith('data:')) data += line.slice(5).trim()
        }
        if (data) {
          try {
            const parsed = JSON.parse(data) as {
              text?: string
              code?: number
              message?: string
              quota?: AiQuota
            }
            if (event === 'delta' && parsed.text) handlers.onDelta(parsed.text)
            else if (event === 'done' && parsed.quota) handlers.onDone(parsed.quota)
            else if (event === 'error') {
              throw new ApiError(parsed.message ?? 'AI 对话出错', parsed.code ?? 50301, 503)
            }
          } catch (error) {
            if (error instanceof ApiError) throw error
          }
        }
        boundary = buffer.indexOf('\n\n')
      }
    }
  },
  health: () => request<{ up: boolean; words: number; grammar: number; db: string; version: string }>('/api/health')
}
