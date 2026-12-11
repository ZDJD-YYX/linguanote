import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs'

function createScheduler(requestRetention: number) {
  return fsrs(
    generatorParameters({
      request_retention: requestRetention,
      maximum_interval: 365
    })
  )
}

export interface CardStateFields {
  state: number
  due_at: string
  stability: number
  difficulty: number
  scheduled_days: number
  learning_steps: number
  reps: number
  lapses: number
  last_review_at: string | null
}

export interface CardRow extends CardStateFields {
  card_id: number
  word_id: number
}

export interface ScheduleResult {
  next: CardStateFields
  log: {
    state_before: number
    state_after: number
    elapsed_days: number
    scheduled_days: number
    stability_after: number
    difficulty_after: number
  }
}

function toIso(value: Date | undefined): string | null {
  return value ? value.toISOString() : null
}

function fromRow(row: CardRow): Card {
  return {
    due: new Date(row.due_at),
    stability: Number(row.stability),
    difficulty: Number(row.difficulty),
    scheduled_days: Number(row.scheduled_days),
    learning_steps: Number(row.learning_steps),
    reps: Number(row.reps),
    lapses: Number(row.lapses),
    state: Number(row.state) as State,
    last_review: row.last_review_at ? new Date(row.last_review_at) : undefined
  }
}

function toFields(card: Card): CardStateFields {
  return {
    state: Number(card.state),
    due_at: card.due.toISOString(),
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    last_review_at: toIso(card.last_review)
  }
}

export function emptyCardState(now = new Date()): CardStateFields {
  return toFields(createEmptyCard(now))
}

export function scheduleCard(
  row: CardRow,
  rating: 1 | 2 | 3 | 4,
  now = new Date(),
  requestRetention = 0.9
): ScheduleResult {
  const ratingMap: Record<1 | 2 | 3 | 4, Rating> = {
    1: Rating.Again,
    2: Rating.Hard,
    3: Rating.Good,
    4: Rating.Easy
  }
  const scheduler = createScheduler(requestRetention)
  const card = fromRow(row)
  const stateBefore = Number(card.state)
  const { card: nextCard } = scheduler.next(card, now, ratingMap[rating] as Grade)
  const elapsedDays = row.last_review_at
    ? Math.max(0, (now.getTime() - new Date(row.last_review_at).getTime()) / 86400000)
    : 0
  return {
    next: toFields(nextCard),
    log: {
      state_before: stateBefore,
      state_after: Number(nextCard.state),
      elapsed_days: Math.round(elapsedDays * 100) / 100,
      scheduled_days: nextCard.scheduled_days,
      stability_after: nextCard.stability,
      difficulty_after: nextCard.difficulty
    }
  }
}
