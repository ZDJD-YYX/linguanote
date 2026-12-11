export type GradeTier = 'correct' | 'partial' | 'wrong'

export function gradeTier(isCorrect: boolean, score?: number): GradeTier {
  if (!isCorrect) return 'wrong'
  return typeof score === 'number' && score < 85 ? 'partial' : 'correct'
}

export function gradeTierLabel(tier: GradeTier): string {
  return { correct: '回答正确', partial: '基本正确', wrong: '回答错误' }[tier]
}
