import { describe, expect, it } from 'vitest'
import { buildScenarioMessages, parseScenarioJson } from '../server/ai'

function scenarioPayload() {
  return {
    title: '在药店买感冒药',
    summary: '说明症状，买到合适的感冒药并问清用法。',
    user_role: '顾客',
    partner_role: '药剂师',
    dialogue: Array.from({ length: 8 }, (_, index) => ({
      speaker: index % 2 === 0 ? '顾客' : '药剂师',
      is_user: index % 2 === 0,
      target: `Line ${index + 1} in English.`,
      translation: `第 ${index + 1} 句中文。`,
      note: '提示'
    })),
    keywords: Array.from({ length: 10 }, (_, index) => ({
      term: `term ${index + 1}`,
      translation: `词 ${index + 1}`,
      example: `Example ${index + 1}.`,
      example_zh: `例句 ${index + 1}`
    })),
    followups: Array.from({ length: 3 }, (_, index) => ({
      question: `Question ${index + 1}?`,
      question_zh: `追问 ${index + 1}`,
      suggested_answer: `Answer ${index + 1}.`,
      suggested_answer_zh: `回答 ${index + 1}`
    })),
    checklist: ['先说症状', '确认剂量', '问清频次', '确认禁忌', '道谢离开']
  }
}

const context = { task: '明天去药店买感冒药', deadline: '明天下午', lang: 'en' as const }

describe('scenario generation contract', () => {
  it('parses JSON wrapped in Markdown fences and keeps the 5-minute structure', () => {
    const raw = `\`\`\`json\n${JSON.stringify(scenarioPayload())}\n\`\`\``
    const result = parseScenarioJson(raw, context)
    expect(result).toBeTruthy()
    expect(result?.title).toBe('在药店买感冒药')
    expect(result?.duration_minutes).toBe(5)
    expect(result?.origin).toBe('ai')
    expect(result?.dialogue).toHaveLength(8)
    expect(result?.keywords).toHaveLength(10)
    expect(result?.followups).toHaveLength(3)
    expect(result?.checklist).toHaveLength(5)
    expect(result?.dialogue[0].is_user).toBe(true)
  })

  it('accepts extra prose around the JSON object', () => {
    const raw = `Here is the scenario:\n${JSON.stringify(scenarioPayload())}\nDone.`
    expect(parseScenarioJson(raw, context)?.title).toBe('在药店买感冒药')
  })

  it('rejects incomplete dialogue', () => {
    const payload = scenarioPayload()
    payload.dialogue = payload.dialogue.slice(0, 3)
    expect(parseScenarioJson(JSON.stringify(payload), context)).toBeNull()
  })

  it('rejects too few keywords', () => {
    const payload = scenarioPayload()
    payload.keywords = payload.keywords.slice(0, 5)
    expect(parseScenarioJson(JSON.stringify(payload), context)).toBeNull()
  })

  it('rejects missing checklist and invalid JSON', () => {
    const payload = scenarioPayload()
    payload.checklist = []
    expect(parseScenarioJson(JSON.stringify(payload), context)).toBeNull()
    expect(parseScenarioJson('not json', context)).toBeNull()
  })

  it('builds a generation prompt that includes the task, deadline and language', () => {
    const messages = buildScenarioMessages(context)
    expect(messages).toHaveLength(2)
    expect(messages[1].content).toContain('明天去药店买感冒药')
    expect(messages[1].content).toContain('明天下午')
    expect(messages[1].content).toContain('英语')
    expect(messages[1].content).toContain('keywords 正好 10 个')
  })
})