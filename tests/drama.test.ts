import { describe, expect, it } from 'vitest'
import { buildDramaMessages, parseDramaJson } from '../server/ai'

const context = {
  lang: 'en' as const,
  target_label: 'there be 句型',
  prompt: '___ a book on the desk.',
  correct_answer: 'There is',
  last_answer: 'It has',
  explanation: '表示某处有某物，用 there be 句型。'
}

function dramaPayload() {
  return {
    title: '办公室找书',
    setting: '你在办公室找一本手册，同事帮你一起找。',
    characters: ['你', '同事'],
    scenes: Array.from({ length: 6 }, (_, index) => ({
      title: `第 ${index + 1} 幕`,
      situation: '同事指着桌子说明情况。',
      npc_line: `Look over here. Is there a book?`,
      npc_line_zh: '看这里，有一本书吗？',
      cue: '用 there be 句型说明桌上有本书。',
      target_sentence: 'There is a book on the desk.',
      target_zh: '桌上有一本书。',
      required_phrase: 'there is',
      hint: '某处有某物用 there be。'
    })),
    recap: ['错误形式是 It has a book。', '正确形式是 There is a book on the desk。', '记住 there be 表示某处存在某物。']
  }
}

describe('drama generation contract', () => {
  it('parses a six-scene drama with a recap', () => {
    const result = parseDramaJson(JSON.stringify(dramaPayload()), context)
    expect(result).toBeTruthy()
    expect(result?.scenes).toHaveLength(6)
    expect(result?.scenes[0].required_phrase).toBe('there is')
    expect(result?.scenes[0].index).toBe(1)
    expect(result?.recap).toHaveLength(3)
    expect(result?.lang).toBe('en')
  })

  it('parses JSON wrapped in Markdown fences', () => {
    const raw = `\`\`\`json\n${JSON.stringify(dramaPayload())}\n\`\`\``
    expect(parseDramaJson(raw, context)?.title).toBe('办公室找书')
  })

  it('rejects fewer than six scenes', () => {
    const payload = dramaPayload()
    payload.scenes = payload.scenes.slice(0, 5)
    expect(parseDramaJson(JSON.stringify(payload), context)).toBeNull()
  })

  it('rejects a scene without a target sentence', () => {
    const payload = dramaPayload()
    payload.scenes[2].target_sentence = ''
    expect(parseDramaJson(JSON.stringify(payload), context)).toBeNull()
  })

  it('falls back to the full sentence when required_phrase is not inside it', () => {
    const payload = dramaPayload()
    payload.scenes[0].required_phrase = 'not in sentence'
    const result = parseDramaJson(JSON.stringify(payload), context)
    expect(result?.scenes[0].required_phrase).toBe('There is a book on the desk.')
  })

  it('falls back to scene sentences when recap is too short', () => {
    const payload = dramaPayload()
    payload.recap = ['只有一句']
    expect(parseDramaJson(JSON.stringify(payload), context)?.recap).toHaveLength(6)
  })

  it('builds a prompt containing the error context', () => {
    const messages = buildDramaMessages(context)
    expect(messages).toHaveLength(2)
    expect(messages[1].content).toContain('there be 句型')
    expect(messages[1].content).toContain('There is')
    expect(messages[1].content).toContain('It has')
    expect(messages[1].content).toContain('scenes 正好 6 幕')
  })
})