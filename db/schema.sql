PRAGMA foreign_keys = ON;

CREATE TABLE languages (
  code TEXT PRIMARY KEY,
  name_zh TEXT NOT NULL,
  tts_locale TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE words (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lang TEXT NOT NULL REFERENCES languages(code),
  headword TEXT NOT NULL,
  normalized TEXT NOT NULL,
  reading TEXT NOT NULL DEFAULT '',
  romaji TEXT NOT NULL DEFAULT '',
  ipa TEXT NOT NULL DEFAULT '',
  pos_tags TEXT NOT NULL DEFAULT '[]',
  pos_cats TEXT NOT NULL DEFAULT '[]',
  pos_codes TEXT NOT NULL DEFAULT '[]',
  conj_class TEXT NOT NULL DEFAULT '',
  exam_tags TEXT NOT NULL DEFAULT '[]',
  freq_rank INTEGER NOT NULL DEFAULT 999999,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (lang, headword, reading)
);

CREATE TABLE senses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
  pos TEXT NOT NULL DEFAULT '',
  gloss_zh TEXT NOT NULL,
  gloss_lang TEXT NOT NULL DEFAULT 'zh' CHECK (gloss_lang IN ('zh', 'en')),
  order_no INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE examples (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word_id INTEGER REFERENCES words(id) ON DELETE CASCADE,
  grammar_id INTEGER REFERENCES grammar_points(id) ON DELETE CASCADE,
  lang TEXT NOT NULL REFERENCES languages(code),
  text TEXT NOT NULL,
  translation_zh TEXT NOT NULL DEFAULT '',
  order_no INTEGER NOT NULL DEFAULT 0,
  CHECK ((word_id IS NULL) <> (grammar_id IS NULL))
);

CREATE TABLE grammar_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lang TEXT NOT NULL REFERENCES languages(code),
  title TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('初级', '中级', '高级')),
  structure TEXT NOT NULL DEFAULT '',
  meaning_zh TEXT NOT NULL,
  formation TEXT NOT NULL DEFAULT '',
  pitfalls TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  target_type TEXT NOT NULL CHECK (target_type IN ('word', 'grammar')),
  target_id INTEGER NOT NULL,
  content TEXT NOT NULL CHECK (length(content) <= 5000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE wordbook (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word_id INTEGER NOT NULL UNIQUE REFERENCES words(id) ON DELETE CASCADE,
  lang TEXT NOT NULL REFERENCES languages(code),
  source_context TEXT NOT NULL DEFAULT '',
  tag TEXT NOT NULL DEFAULT '',
  added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word_id INTEGER NOT NULL UNIQUE REFERENCES words(id) ON DELETE CASCADE,
  lang TEXT NOT NULL REFERENCES languages(code),
  state INTEGER NOT NULL DEFAULT 0 CHECK (state IN (0, 1, 2, 3)),
  due_at TEXT NOT NULL,
  stability REAL NOT NULL DEFAULT 0,
  difficulty REAL NOT NULL DEFAULT 0,
  scheduled_days REAL NOT NULL DEFAULT 0,
  learning_steps INTEGER NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  last_review_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating IN (1, 2, 3, 4)),
  reviewed_at TEXT NOT NULL,
  elapsed_days REAL NOT NULL,
  scheduled_days REAL NOT NULL,
  state_before INTEGER NOT NULL,
  state_after INTEGER NOT NULL,
  stability_after REAL NOT NULL,
  difficulty_after REAL NOT NULL
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE ai_usage (
  usage_date TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_hash TEXT NOT NULL UNIQUE,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE word_relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
  related_word_id INTEGER NOT NULL REFERENCES words(id) ON DELETE CASCADE,
  relation_type TEXT NOT NULL CHECK (relation_type IN ('synonym', 'antonym', 'confusable')),
  note TEXT NOT NULL DEFAULT '',
  order_no INTEGER NOT NULL DEFAULT 0,
  UNIQUE (word_id, related_word_id, relation_type)
);

CREATE TABLE practice_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lang TEXT NOT NULL REFERENCES languages(code),
  type TEXT NOT NULL CHECK (type IN ('choice', 'fill', 'translate')),
  grammar_id INTEGER REFERENCES grammar_points(id) ON DELETE CASCADE,
  word_id INTEGER REFERENCES words(id) ON DELETE CASCADE,
  prompt TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '[]',
  answer TEXT NOT NULL,
  explanation TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL CHECK (source IN ('seed', 'ai')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (grammar_id IS NOT NULL OR word_id IS NOT NULL)
);

CREATE TABLE practice_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL REFERENCES practice_questions(id) ON DELETE CASCADE,
  answered_at TEXT NOT NULL,
  user_answer TEXT NOT NULL,
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  ai_feedback TEXT NOT NULL DEFAULT ''
);

CREATE VIRTUAL TABLE words_fts USING fts5(headword, reading, gloss_text, tokenize = 'trigram');
CREATE VIRTUAL TABLE grammar_fts USING fts5(title, body, tokenize = 'trigram');
CREATE VIRTUAL TABLE notes_fts USING fts5(content, tokenize = 'trigram');

CREATE INDEX idx_words_lang_norm ON words(lang, normalized);
CREATE INDEX idx_words_lang_reading ON words(lang, reading);
CREATE INDEX idx_words_lang_freq ON words(lang, freq_rank);
CREATE INDEX idx_senses_word ON senses(word_id);
CREATE INDEX idx_senses_gloss ON senses(gloss_zh);
CREATE INDEX idx_examples_word ON examples(word_id);
CREATE INDEX idx_examples_grammar ON examples(grammar_id);
CREATE INDEX idx_grammar_lang_level ON grammar_points(lang, level);
CREATE INDEX idx_notes_target ON notes(target_type, target_id);
CREATE INDEX idx_cards_lang_due ON cards(lang, due_at);
CREATE INDEX idx_reviews_card ON reviews(card_id, reviewed_at);
CREATE INDEX idx_wordbook_lang ON wordbook(lang);
CREATE INDEX idx_wordbook_tag ON wordbook(lang, tag);
CREATE INDEX idx_relations_word ON word_relations(word_id, relation_type);
CREATE INDEX idx_questions_lang_type ON practice_questions(lang, type);
CREATE INDEX idx_attempts_question ON practice_attempts(question_id, answered_at);

INSERT INTO languages (code, name_zh, tts_locale, sort_order) VALUES
  ('en', '英语', 'en-US', 1),
  ('ja', '日语', 'ja-JP', 2),
  ('ko', '韩语', 'ko-KR', 3);

INSERT INTO settings (key, value) VALUES
  ('schema_version', '1'),
  ('target_retention', '0.90'),
  ('daily_new_limit', '20'),
  ('daily_review_goal', '30'),
  ('reminder_time', '20:00'),
  ('ai_daily_limit', '50');
