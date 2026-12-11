export function normalizeAnswer(value: string): string {
  return String(value)
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[。．.!！?？,，;；:：]+$/g, '')
}

export function similarity(a: string, b: string): number {
  const left = normalizeAnswer(a).replace(/\s+/g, '')
  const right = normalizeAnswer(b).replace(/\s+/g, '')
  if (!left && !right) return 1
  if (!left || !right) return 0
  if (left === right) return 1
  const grams = (text: string): string[] => {
    if (text.length < 2) return [text]
    const result: string[] = []
    for (let i = 0; i < text.length - 1; i += 1) result.push(text.slice(i, i + 2))
    return result
  }
  const leftGrams = grams(left)
  const rightGrams = grams(right)
  const counts = new Map<string, number>()
  for (const gram of leftGrams) counts.set(gram, (counts.get(gram) ?? 0) + 1)
  let overlap = 0
  for (const gram of rightGrams) {
    const count = counts.get(gram) ?? 0
    if (count > 0) {
      overlap += 1
      counts.set(gram, count - 1)
    }
  }
  return (2 * overlap) / (leftGrams.length + rightGrams.length)
}

export interface GradeResult {
  isCorrect: boolean
  score: number
  feedback: string
  grading: string
}

export function gradePracticeAnswer(
  type: 'choice' | 'fill' | 'translate',
  submitted: string,
  expected: string
): GradeResult {
  if (type === 'choice' || type === 'fill') {
    const correct = normalizeAnswer(submitted) === normalizeAnswer(expected)
    return {
      isCorrect: correct,
      score: correct ? 100 : 0,
      feedback: correct ? '回答正确。' : '与标准答案不完全一致。',
      grading: '精确匹配'
    }
  }
  const score = similarity(submitted, expected)
  const percent = Math.round(score * 100)
  const correct = score >= 0.6
  return {
    isCorrect: correct,
    score: percent,
    feedback: correct
      ? `自动批改：与参考译文相似度 ${percent}%，答案可用。AI 未启用或不可用时使用相似度兜底。`
      : `自动批改：与参考译文相似度 ${percent}%，建议对照参考译文修改。AI 未启用或不可用时使用相似度兜底。`,
    grading: '相似度批改（AI 兜底）'
  }
}
