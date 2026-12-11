// 演示词库：英语高频词 48 条，集中在内存维护，不依赖后端。
// 音标在运行时从 /data/ipa/en/*.json（ipa-dict 资产）读取；正式接入时可将本文件替换为词库接口适配层。

export type MemorizeLevel = 'starter' | 'explorer' | 'advanced'

export interface MemorizeSense {
  zh: string
  en: string
}

export interface MemorizeWord {
  key: string
  headword: string
  level: MemorizeLevel
  pos: string
  senses: MemorizeSense[]
  example: string
  exampleZh: string
  hint: string
}

export interface MemorizeLevelInfo {
  id: MemorizeLevel
  label: string
  caption: string
  note: string
}

export const MEMORIZE_LEVELS: MemorizeLevelInfo[] = [
  { id: 'starter', label: '入门', caption: 'A2 · 日常高频', note: '先学会描述身边的人和事' },
  { id: 'explorer', label: '进阶', caption: 'B1 · 表达观点', note: '能讨论、解释、做判断' },
  { id: 'advanced', label: '高阶', caption: 'B2+ · 抽象表达', note: '阅读与写作里的熟面孔' }
]

export const MEMORIZE_DECK: MemorizeWord[] = [
  {
    key: 'curious',
    headword: 'curious',
    level: 'starter',
    pos: 'adj.',
    senses: [{ zh: '好奇的；求知的', en: 'wanting to know or learn about something' }],
    example: 'The curious child opened every drawer in the room.',
    exampleZh: '好奇的孩子把房间里的每个抽屉都打开了。',
    hint: 'cur = care（关心）：对世界多关心一点，就是好奇。'
  },
  {
    key: 'fragile',
    headword: 'fragile',
    level: 'starter',
    pos: 'adj.',
    senses: [{ zh: '易碎的；脆弱的', en: 'easily broken or damaged' }],
    example: 'Handle the fragile vase with both hands.',
    exampleZh: '用双手拿这个易碎的花瓶。',
    hint: 'frag = break（打碎）：一碰就碎。'
  },
  {
    key: 'generous',
    headword: 'generous',
    level: 'starter',
    pos: 'adj.',
    senses: [{ zh: '慷慨的；大方的', en: 'willing to give more than is necessary' }],
    example: 'She was generous enough to share her lunch with a stranger.',
    exampleZh: '她慷慨地把午餐分给了一个陌生人。',
    hint: 'gener = birth / kind（生出善意）：愿意多给一点。'
  },
  {
    key: 'hesitate',
    headword: 'hesitate',
    level: 'starter',
    pos: 'v.',
    senses: [{ zh: '犹豫；迟疑', en: 'to pause before doing something because you are unsure' }],
    example: 'Do not hesitate to ask if you need help.',
    exampleZh: '如果需要帮助，别犹豫，尽管问。',
    hint: 'hesit = stick（黏住）：脚步被黏住，就是犹豫。'
  },
  {
    key: 'improve',
    headword: 'improve',
    level: 'starter',
    pos: 'v.',
    senses: [{ zh: '改善；提高', en: 'to become better or make something better' }],
    example: 'A little practice every day will improve your pronunciation.',
    exampleZh: '每天一点练习会改善你的发音。',
    hint: 'im + prove（证明）：不断证明自己，就会进步。'
  },
  {
    key: 'journey',
    headword: 'journey',
    level: 'starter',
    pos: 'n.',
    senses: [{ zh: '旅程；行程', en: 'an act of travelling from one place to another' }],
    example: 'The train journey took us through three quiet villages.',
    exampleZh: '这趟火车旅程带我们穿过三个安静的村庄。',
    hint: 'jour = day（一天）：原意是“一天的路程”。'
  },
  {
    key: 'notice',
    headword: 'notice',
    level: 'starter',
    pos: 'v./n.',
    senses: [
      { zh: '注意到；留意', en: 'to see or become aware of something' },
      { zh: '通知；告示', en: 'a sign or piece of information that tells people something' }
    ],
    example: 'Did you notice the small sign beside the door?',
    exampleZh: '你注意到门旁的小牌子了吗？',
    hint: 'not = know（知道）：看见并知道，就是注意到。'
  },
  {
    key: 'prepare',
    headword: 'prepare',
    level: 'starter',
    pos: 'v.',
    senses: [{ zh: '准备；预备', en: 'to make something ready for use' }],
    example: 'We need an hour to prepare dinner for six people.',
    exampleZh: '我们需要一小时为六个人准备晚餐。',
    hint: 'pre + pare（安排）：提前安排妥当。'
  },
  {
    key: 'quiet',
    headword: 'quiet',
    level: 'starter',
    pos: 'adj.',
    senses: [{ zh: '安静的；轻声的', en: 'making very little noise' }],
    example: 'The library stays quiet even on rainy afternoons.',
    exampleZh: '图书馆即使在下雨的午后也很安静。',
    hint: '和 quite 只差一个字母：quiet 是安静，quite 是“相当”。'
  },
  {
    key: 'remind',
    headword: 'remind',
    level: 'starter',
    pos: 'v.',
    senses: [{ zh: '提醒；使想起', en: 'to make someone remember something' }],
    example: 'Please remind me to call my grandmother tonight.',
    exampleZh: '请提醒我今晚给祖母打电话。',
    hint: 're + mind：让某事再次进入心里。'
  },
  {
    key: 'satisfy',
    headword: 'satisfy',
    level: 'starter',
    pos: 'v.',
    senses: [{ zh: '使满意；满足', en: 'to make someone pleased by giving them what they want' }],
    example: 'A simple answer may not satisfy a curious reader.',
    exampleZh: '一个简单的答案可能无法让好奇的读者满意。',
    hint: 'satis = enough（足够）：给到足够，就满意了。'
  },
  {
    key: 'typical',
    headword: 'typical',
    level: 'starter',
    pos: 'adj.',
    senses: [{ zh: '典型的；有代表性的', en: 'having the usual qualities of a particular kind of person or thing' }],
    example: 'This is a typical example of British understatement.',
    exampleZh: '这是英式轻描淡写的典型例子。',
    hint: 'typ = type（类型）：属于某一类型的。'
  },
  {
    key: 'unusual',
    headword: 'unusual',
    level: 'starter',
    pos: 'adj.',
    senses: [{ zh: '不寻常的；少见的', en: 'different from what is usual or expected' }],
    example: 'It is unusual to see snow here in April.',
    exampleZh: '四月在这里看到雪很不寻常。',
    hint: 'un + usual（平常）：不平常。'
  },
  {
    key: 'valuable',
    headword: 'valuable',
    level: 'starter',
    pos: 'adj.',
    senses: [{ zh: '有价值的；宝贵的', en: 'worth a lot of money or very useful' }],
    example: 'Her advice was valuable because it came from experience.',
    exampleZh: '她的建议很有价值，因为来自经验。',
    hint: 'value + able：能带来价值的。'
  },
  {
    key: 'wander',
    headword: 'wander',
    level: 'starter',
    pos: 'v.',
    senses: [
      { zh: '漫步；徘徊', en: 'to walk slowly around a place without a clear direction' },
      { zh: '走神', en: 'if your mind wanders, you stop paying attention' }
    ],
    example: 'Sometimes I let my thoughts wander during the long meeting.',
    exampleZh: '有时我会在漫长的会议中走神。',
    hint: '和 wonder（想知道）区分：wander 是“走”，wonder 是“想”。'
  },
  {
    key: 'achieve',
    headword: 'achieve',
    level: 'starter',
    pos: 'v.',
    senses: [{ zh: '实现；达到', en: 'to succeed in doing something after effort' }],
    example: 'Small steps help you achieve a difficult goal.',
    exampleZh: '小步前进能帮你实现一个困难的目标。',
    hint: 'a + chieve（chief 头）：做到头，即达成。'
  },
  {
    key: 'abandon',
    headword: 'abandon',
    level: 'explorer',
    pos: 'v.',
    senses: [{ zh: '放弃；抛弃', en: 'to stop doing something or leave someone or something behind' }],
    example: 'They had to abandon the plan when the storm arrived.',
    exampleZh: '暴风雨来临时，他们不得不放弃计划。',
    hint: 'a + bandon（控制）：交出控制权，就是放弃。'
  },
  {
    key: 'accurate',
    headword: 'accurate',
    level: 'explorer',
    pos: 'adj.',
    senses: [{ zh: '准确的；精确的', en: 'correct and exact in every detail' }],
    example: 'The report gives an accurate picture of the costs.',
    exampleZh: '这份报告准确描述了成本情况。',
    hint: 'ac + cur（care）：用心做到精确。'
  },
  {
    key: 'benefit',
    headword: 'benefit',
    level: 'explorer',
    pos: 'n./v.',
    senses: [
      { zh: '益处；好处', en: 'an advantage or a helpful effect' },
      { zh: '使受益；得益于', en: 'to be helped by something or to help someone' }
    ],
    example: 'Both sides benefit from an honest conversation.',
    exampleZh: '双方都能从坦诚的对话中获益。',
    hint: 'bene = good（好）：带来好处。'
  },
  {
    key: 'conscious',
    headword: 'conscious',
    level: 'explorer',
    pos: 'adj.',
    senses: [{ zh: '有意识的；察觉到的', en: 'aware of something or deliberately doing something' }],
    example: 'She made a conscious effort to slow down her speech.',
    exampleZh: '她有意识地放慢了语速。',
    hint: 'con + sci（know）：共同知道，即意识到。'
  },
  {
    key: 'contribute',
    headword: 'contribute',
    level: 'explorer',
    pos: 'v.',
    senses: [{ zh: '贡献；促成', en: 'to give something such as money, ideas, or effort to help' }],
    example: 'Everyone can contribute one idea to the discussion.',
    exampleZh: '每个人都可以为讨论贡献一个想法。',
    hint: 'con + tribute（给予）：一起给出。'
  },
  {
    key: 'deliberate',
    headword: 'deliberate',
    level: 'explorer',
    pos: 'adj.',
    senses: [{ zh: '刻意的；深思熟虑的', en: 'done on purpose after careful thought' }],
    example: 'The pause was deliberate, not a nervous habit.',
    exampleZh: '那次停顿是刻意的，不是紧张的习惯。',
    hint: 'de + liber（衡量）：仔细衡量过的。'
  },
  {
    key: 'efficient',
    headword: 'efficient',
    level: 'explorer',
    pos: 'adj.',
    senses: [{ zh: '高效的；效率高的', en: 'working well without wasting time or energy' }],
    example: 'A short checklist makes the morning routine more efficient.',
    exampleZh: '一张简短的清单让早晨的流程更高效。',
    hint: 'ef + fic（do）：做出来的效果。'
  },
  {
    key: 'evidence',
    headword: 'evidence',
    level: 'explorer',
    pos: 'n.',
    senses: [{ zh: '证据；依据', en: 'facts or signs that show something is true' }],
    example: 'There is little evidence that the method works.',
    exampleZh: '几乎没有证据表明这种方法有效。',
    hint: 'e + vid（see）：看得见的东西。'
  },
  {
    key: 'frequent',
    headword: 'frequent',
    level: 'explorer',
    pos: 'adj.',
    senses: [{ zh: '频繁的；经常发生的', en: 'happening often' }],
    example: 'Frequent small reviews beat one long session.',
    exampleZh: '频繁的小复习胜过一次长时间学习。',
    hint: 'frequ = crowded（密集）：经常发生。'
  },
  {
    key: 'gradually',
    headword: 'gradually',
    level: 'explorer',
    pos: 'adv.',
    senses: [{ zh: '逐渐地；逐步地', en: 'slowly over a period of time' }],
    example: 'The noise gradually faded into the distance.',
    exampleZh: '噪音逐渐消失在远处。',
    hint: 'grad = step（步）：一步一步地。'
  },
  {
    key: 'maintain',
    headword: 'maintain',
    level: 'explorer',
    pos: 'v.',
    senses: [{ zh: '维持；保持', en: 'to keep something at the same level or in good condition' }],
    example: 'It is hard to maintain focus after midnight.',
    exampleZh: '午夜后很难保持专注。',
    hint: 'main = hand（手）：用手握住，维持住。'
  },
  {
    key: 'modest',
    headword: 'modest',
    level: 'explorer',
    pos: 'adj.',
    senses: [
      { zh: '谦虚的', en: 'not talking proudly about your abilities or achievements' },
      { zh: '适度的；不大的', en: 'not very large in size or amount' }
    ],
    example: 'He is modest about his impressive results.',
    exampleZh: '面对出色的成绩，他很谦虚。',
    hint: 'mod = measure（尺度）：说话有分寸。'
  },
  {
    key: 'persuade',
    headword: 'persuade',
    level: 'explorer',
    pos: 'v.',
    senses: [{ zh: '说服；劝说', en: 'to make someone agree to do something by giving good reasons' }],
    example: 'She used data to persuade the team to change course.',
    exampleZh: '她用数据说服团队改变方向。',
    hint: 'per + suade（劝）：彻底劝动。'
  },
  {
    key: 'reluctant',
    headword: 'reluctant',
    level: 'explorer',
    pos: 'adj.',
    senses: [{ zh: '不情愿的；勉强的', en: 'not willing to do something' }],
    example: 'He was reluctant to speak before the whole class.',
    exampleZh: '他不愿在全班面前发言。',
    hint: 're + luct（挣扎）：内心在挣扎。'
  },
  {
    key: 'sufficient',
    headword: 'sufficient',
    level: 'explorer',
    pos: 'adj.',
    senses: [{ zh: '足够的；充足的', en: 'enough for a particular purpose' }],
    example: 'Two hours of sleep is not sufficient before an exam.',
    exampleZh: '考试前睡两小时是不够的。',
    hint: 'suf + fic（under + do）：做到够用。'
  },
  {
    key: 'tolerate',
    headword: 'tolerate',
    level: 'explorer',
    pos: 'v.',
    senses: [{ zh: '容忍；忍受', en: 'to accept something unpleasant without complaining' }],
    example: 'The teacher will not tolerate repeated lateness.',
    exampleZh: '老师不会容忍一再迟到。',
    hint: 'toler = bear（承受）：忍得住。'
  },
  {
    key: 'ambiguous',
    headword: 'ambiguous',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '模棱两可的；含糊的', en: 'having more than one possible meaning' }],
    example: 'His answer was deliberately ambiguous.',
    exampleZh: '他的回答故意含糊其辞。',
    hint: 'ambi = both（两边）：两边都说得通。'
  },
  {
    key: 'coherent',
    headword: 'coherent',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '连贯的；条理清楚的', en: 'logical and well organized so that it is easy to understand' }],
    example: 'A good essay needs a coherent structure.',
    exampleZh: '一篇好文章需要连贯的结构。',
    hint: 'co + here（黏在一起）：前后黏合。'
  },
  {
    key: 'compensate',
    headword: 'compensate',
    level: 'advanced',
    pos: 'v.',
    senses: [{ zh: '补偿；弥补', en: 'to give something to make up for loss or damage' }],
    example: 'Nothing can fully compensate for the lost time.',
    exampleZh: '没有什么能完全补偿失去的时间。',
    hint: 'com + pens（称量）：一起称量，补足差额。'
  },
  {
    key: 'constrain',
    headword: 'constrain',
    level: 'advanced',
    pos: 'v.',
    senses: [{ zh: '限制；约束', en: 'to limit someone or something' }],
    example: 'A tight budget can constrain creative choices.',
    exampleZh: '紧张的预算会限制创意选择。',
    hint: 'con + strain（拉紧）：拉紧就是束缚。'
  },
  {
    key: 'deteriorate',
    headword: 'deteriorate',
    level: 'advanced',
    pos: 'v.',
    senses: [{ zh: '恶化；退化', en: 'to become worse' }],
    example: 'Without practice, speaking skills deteriorate quickly.',
    exampleZh: '不练习，口语能力会迅速退化。',
    hint: 'deterior = worse（更坏）：一路变坏。'
  },
  {
    key: 'elaborate',
    headword: 'elaborate',
    level: 'advanced',
    pos: 'adj./v.',
    senses: [
      { zh: '详尽的；复杂的', en: 'having many details or parts' },
      { zh: '详细说明', en: 'to explain something in more detail' }
    ],
    example: 'Could you elaborate on your second point?',
    exampleZh: '你能详细说明第二点吗？',
    hint: 'e + labor（劳动）：多下功夫，做细。'
  },
  {
    key: 'inevitable',
    headword: 'inevitable',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '不可避免的；必然的', en: 'certain to happen and impossible to avoid' }],
    example: 'Some mistakes are inevitable when you learn fast.',
    exampleZh: '学得快时，有些错误不可避免。',
    hint: 'in + evit（avoid）：无法避免。'
  },
  {
    key: 'intrinsic',
    headword: 'intrinsic',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '内在的；固有的', en: 'belonging to the nature of something' }],
    example: 'Curiosity is an intrinsic part of learning.',
    exampleZh: '好奇心是学习的内在组成部分。',
    hint: 'intra = within（内部）：来自内部。'
  },
  {
    key: 'legitimate',
    headword: 'legitimate',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '合法的；正当的', en: 'allowed by law or fair and reasonable' }],
    example: 'She has a legitimate reason to ask for more time.',
    exampleZh: '她有正当理由要求更多时间。',
    hint: 'leg = law（法律）：合乎法律。'
  },
  {
    key: 'negligible',
    headword: 'negligible',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '微不足道的；可忽略的', en: 'small enough to be not worth considering' }],
    example: 'The difference in cost is negligible.',
    exampleZh: '成本差异微不足道。',
    hint: 'neg = not（不）：可以忽略不计。'
  },
  {
    key: 'plausible',
    headword: 'plausible',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '貌似合理的；可信的', en: 'seeming reasonable or probable' }],
    example: 'The explanation sounds plausible but lacks evidence.',
    exampleZh: '这个解释听起来合理，但缺乏证据。',
    hint: 'plaus = applaud（鼓掌）：值得点头的说法。'
  },
  {
    key: 'profound',
    headword: 'profound',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '深刻的；深远的', en: 'very great, deep, or strongly felt' }],
    example: 'A single question can have a profound effect.',
    exampleZh: '一个问题可能产生深远影响。',
    hint: 'pro + found（底部）：深到底。'
  },
  {
    key: 'resilient',
    headword: 'resilient',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '有韧性的；恢复力强的', en: 'able to recover quickly from difficulties' }],
    example: 'Resilient learners treat mistakes as information.',
    exampleZh: '有韧性的学习者把错误当信息。',
    hint: 're + sil（跳）：被压下去还能弹回来。'
  },
  {
    key: 'skeptical',
    headword: 'skeptical',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '怀疑的；不轻信的', en: 'doubting that something is true or useful' }],
    example: 'I remain skeptical of any method that promises miracles.',
    exampleZh: '我对任何承诺奇迹的方法都持怀疑态度。',
    hint: 'skeptic = examine（审视）：先审视再相信。'
  },
  {
    key: 'subtle',
    headword: 'subtle',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '微妙的；不易察觉的', en: 'not obvious and difficult to notice' }],
    example: 'There is a subtle difference between the two words.',
    exampleZh: '这两个词之间有微妙的差别。',
    hint: 'sub + tle（下面）：藏在表面之下。'
  },
  {
    key: 'versatile',
    headword: 'versatile',
    level: 'advanced',
    pos: 'adj.',
    senses: [{ zh: '多才多艺的；多用途的', en: 'able to do many different things well' }],
    example: 'A versatile tool can replace three single-purpose ones.',
    exampleZh: '一件多用途工具能替代三件单一用途的。',
    hint: 'vers = turn（转）：能转向各种用途。'
  }
]

export const MEMORIZE_DECK_KEYS = new Set(MEMORIZE_DECK.map((word) => word.key))

export function deckForLevel(level: MemorizeLevel): MemorizeWord[] {
  return MEMORIZE_DECK.filter((word) => word.level === level)
}

export function wordByKey(key: string): MemorizeWord | undefined {
  return MEMORIZE_DECK.find((word) => word.key === key)
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function findWord(sentence: string, headword: string): RegExpExecArray | null {
  return new RegExp(`\\b${escapeRegExp(headword)}\\b`, 'i').exec(sentence)
}

export function splitExample(
  sentence: string,
  headword: string
): { before: string; after: string } | null {
  const match = findWord(sentence, headword)
  if (!match) return null
  return {
    before: sentence.slice(0, match.index),
    after: sentence.slice(match.index + match[0].length)
  }
}

export function highlightWord(
  sentence: string,
  headword: string
): { before: string; match: string; after: string } | null {
  const match = findWord(sentence, headword)
  if (!match) return null
  return {
    before: sentence.slice(0, match.index),
    match: match[0],
    after: sentence.slice(match.index + match[0].length)
  }
}
