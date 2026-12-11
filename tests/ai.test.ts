import { describe, expect, it } from 'vitest'
import { buildChatSystemPrompt, buildExplainMessages, parseGradeJson } from '../server/ai'

describe('parseGradeJson', () => {
  it('parses plain JSON scores', () => {
    expect(parseGradeJson('{"score": 88, "feedback": "表达自然"}')).toEqual({
      score: 88,
      feedback: '表达自然'
    })
  })

  it('parses JSON inside markdown fences and clamps scores', () => {
    expect(parseGradeJson('```json\n{"score": 120, "feedback": "很好"}\n```')).toEqual({
      score: 100,
      feedback: '很好'
    })
  })

  it('rejects malformed responses', () => {
    expect(parseGradeJson('no json here')).toBeNull()
    expect(parseGradeJson('{"feedback": "缺少分数"}')).toBeNull()
  })
})

describe('buildExplainMessages', () => {
  it('builds explain prompts with language and context', () => {
    const messages = buildExplainMessages({
      text: '食べる',
      lang: 'ja',
      context: '日语动词',
      mode: 'explain'
    })
    expect(messages[0].role).toBe('system')
    expect(messages[1].content).toContain('日语')
    expect(messages[1].content).toContain('食べる')
    expect(messages[1].content).toContain('日语动词')
  })

  it('builds example-generation prompts', () => {
    const messages = buildExplainMessages({ text: 'bath', lang: 'en', mode: 'examples' })
    expect(messages[1].content).toContain('3 个由易到难的双语例句')
  })

  it('builds compact translation prompts for glosses', () => {
    const messages = buildExplainMessages({ text: 'to eat; to have a meal', lang: 'ja', mode: 'translate' })
    expect(messages[1].content).toContain('翻译成简洁准确的简体中文')
    expect(messages[1].content).toContain('to eat; to have a meal')
    expect(messages[1].content).toContain('日语')
  })
})

describe('buildChatSystemPrompt', () => {
  it('includes scene, language and correction instructions', () => {
    const prompt = buildChatSystemPrompt('restaurant', 'en', true)
    expect(prompt).toContain('英语')
    expect(prompt).toContain('餐厅')
    expect(prompt).toContain('【纠错】')
  })

  it('omits correction instructions when disabled', () => {
    const prompt = buildChatSystemPrompt('daily', 'ko', false)
    expect(prompt).not.toContain('【纠错】')
  })

  it('adapts reply length instructions to the support level', () => {
    expect(buildChatSystemPrompt('daily', 'en', true, 'high')).toContain('6–16 个词')
    expect(buildChatSystemPrompt('daily', 'en', true, 'low')).toContain('20–40 个词')
    expect(buildChatSystemPrompt('daily', 'en', true, 'medium')).toContain('12–28 个词')
  })
})
