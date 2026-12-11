export type Lang = 'en' | 'ja' | 'ko'

export interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

export interface Sense {
  pos: string
  gloss: string
  gloss_lang: 'zh' | 'en'
}

export interface Example {
  text: string
  translation_zh: string
}

export interface WordSummary {
  id: number
  lang: Lang
  headword: string
  reading: string
  pos_tags: string[]
  exam_tags: string[]
  gloss: string
  gloss_lang: 'zh' | 'en'
  lemma_match?: boolean
}

export interface NoteSummary {
  id: number
  target_type: 'word' | 'grammar'
  target_id: number
  content: string
  target_label: string
  lang: Lang
  updated_at: string
}

export interface NoteList {
  items: NoteSummary[]
  total: number
}

export interface WordDetail {
  id: number
  lang: Lang
  headword: string
  reading: string
  romaji: string
  ipa: string
  pos_tags: string[]
  exam_tags: string[]
  freq_rank: number
  source: string
  senses: Sense[]
  examples: Example[]
  in_wordbook: boolean
  notes: NoteSummary[]
}

export interface GrammarSummary {
  id: number
  lang: Lang
  title: string
  level: '初级' | '中级' | '高级'
  meaning_zh: string
  structure: string
  tags: string[]
}

export interface GrammarDetail extends GrammarSummary {
  formation: string
  pitfalls: string
  examples: Example[]
  notes: NoteSummary[]
}

export interface RelatedWord {
  id: number
  headword: string
  reading: string
  gloss: string
  pos_tags: string[]
}

export interface WordRelations {
  groups: {
    synonym: RelatedWord[]
    antonym: RelatedWord[]
    confusable: RelatedWord[]
  }
}

export interface WordbookItem {
  word: WordSummary
  tag: string
  added_at: string
  card_state: number
  due_at: string | null
}

export interface WordbookList {
  items: WordbookItem[]
  total: number
  tags: string[]
}

export interface CsvImportFailure {
  line: number
  reason: string
}

export interface CsvImportResult {
  imported: number
  skipped: number
  failed: CsvImportFailure[]
}

export interface ReviewByLang {
  en: number
  ja: number
  ko: number
}

export interface ReviewQueueItem {
  card_id: number
  state: number
  due_at: string
  word: WordSummary
  senses: Sense[]
  example: Example | null
}

export interface ReviewQueue {
  items: ReviewQueueItem[]
  due_by_lang: ReviewByLang
  new_today_by_lang: ReviewByLang
  daily_new_limit: number
}

export interface ReviewAnswer {
  next_due: string
  state: number
  stability: number
  difficulty: number
  remaining: number
  done_today: number
}

export interface ReviewSummary {
  done_today: number
  good_ratio: number
  total_due: number
  due_by_lang: ReviewByLang
  goal: number
  streak: number
}

export interface StatsOverview {
  streak: number
  words_total: number
  words_by_lang: ReviewByLang
  total_reviews: number
  today_reviews: number
  today_new_words: number
  cards_total: number
  cards_mature: number
  practice_attempts: number
  practice_correct: number
}

export interface DashboardData {
  health: { up: boolean; words: number; grammar: number }
  grammar: GrammarSummary[]
  review: ReviewSummary
  overview: StatsOverview
}

export interface HeatmapPoint {
  date: string
  count: number
}

export interface DailyPoint {
  date: string
  reviews: number
  new_words: number
}

export interface RadarCard {
  card_id: number
  state: number
  due_at: string
  stability: number
  difficulty: number
  reps: number
  lapses: number
  last_review_at: string | null
  word: WordSummary
  example: Example | null
  risk: number
  retrievability: number
  days_until_due: number
  recent_forgets: number
  practice_wrongs: number
  reasons: string[]
}

export interface RadarResponse {
  cards: RadarCard[]
  total: number
  generated_at: string
}

export interface AiQuota {
  used: number
  limit: number
  date: string
}

export interface AiExplainResult {
  text: string
  quota: AiQuota
}

export interface AiChatMessage {
  role: 'user' | 'assistant'
  content: string
  assisted?: boolean
}

export interface AiChatRequest {
  scene: string
  lang: Lang
  messages: AiChatMessage[]
  correct: boolean
  support?: 'low' | 'medium' | 'high'
}

export interface AiChatHandlers {
  onDelta: (text: string) => void
  onDone: (quota: AiQuota) => void
}

export interface ScenarioDialogueLine {
  speaker: string
  is_user: boolean
  target: string
  translation: string
  note: string
}

export interface ScenarioKeyword {
  term: string
  translation: string
  example: string
  example_zh: string
}

export interface ScenarioFollowup {
  question: string
  question_zh: string
  suggested_answer: string
  suggested_answer_zh: string
}

export interface GeneratedScenario {
  title: string
  summary: string
  lang: Lang
  task: string
  deadline: string
  user_role: string
  partner_role: string
  duration_minutes: number
  dialogue: ScenarioDialogueLine[]
  keywords: ScenarioKeyword[]
  followups: ScenarioFollowup[]
  checklist: string[]
  origin?: 'ai' | 'example'
}

export interface ScenarioResult {
  scenario: GeneratedScenario
  quota: AiQuota
}

export interface DramaScene {
  index: number
  title: string
  situation: string
  npc_line: string
  npc_line_zh: string
  cue: string
  target_sentence: string
  target_zh: string
  required_phrase: string
  hint: string
}

export interface GeneratedDrama {
  title: string
  setting: string
  characters: string[]
  target_label: string
  lang: Lang
  scenes: DramaScene[]
  recap: string[]
  origin?: 'ai'
}

export interface DramaResult {
  drama: GeneratedDrama
  quota: AiQuota
}

export interface ConjugationForm {
  name: string
  value: string
  note: string
}

export interface PracticeQuestion {
  id: number
  lang: Lang
  type: 'choice' | 'fill' | 'translate'
  prompt: string
  options: string[]
  target_label: string
  grammar_id?: number | null
  word_id?: number | null
}

export interface PracticeAnswerResult {
  is_correct: boolean
  score?: number
  correct_answer: string
  explanation: string
  ai_feedback: string | null
  grading: string
  mistake_added: boolean
  card_created: boolean
  persisted: boolean
}

export interface PracticeMistake {
  question_id: number
  lang: Lang
  type: 'choice' | 'fill' | 'translate'
  prompt: string
  last_answer: string
  correct_answer?: string
  last_correct: boolean
  attempts: number
  wrong_count: number
  mastered: boolean
  target_label: string
  explanation: string
  grammar_id?: number | null
  word_id?: number | null
  last_at?: string | null
}

export interface PracticeMistakeList {
  items: PracticeMistake[]
  total: number
}

export interface SettingsData {
  daily_new_limit: number
  target_retention: number
  daily_review_goal: number
  reminder_time: string
  ai_daily_limit: number
}

export interface GrammarList {
  items: GrammarSummary[]
  total: number
}

export interface SearchResult {
  query: string
  lang: string
  groups: {
    words: WordSummary[]
    grammar: GrammarSummary[]
    notes: NoteSummary[]
  }
  has_more: {
    words: boolean
    grammar: boolean
    notes: boolean
  }
}

export interface SearchParams {
  q: string
  lang?: string
  pos?: string
  exam?: string
  limit?: number
}

export interface AuthInfo {
  authenticated: boolean
  expires_in?: number
}
