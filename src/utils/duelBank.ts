import type { Lang } from '@shared/types'

export interface DuelWord {
  headword: string
  gloss: string
}

export interface DuelQuestion {
  id: string
  scene: string
  sentence: string
  translation: string
  options: [string, string]
  answer: string
  explanation: string
}

export interface DuelPair {
  id: string
  lang: Lang
  a: DuelWord
  b: DuelWord
  note: string
  questions: DuelQuestion[]
}

export const DUEL_PAIRS: DuelPair[] = [
  {
    id: 'en-borrow-lend',
    lang: 'en',
    a: { headword: 'borrow', gloss: '借入' },
    b: { headword: 'lend', gloss: '借出' },
    note: 'borrow 是借入，lend 是借出；结构分别是 borrow sth from sb、lend sb sth。',
    questions: [
      {
        id: 'en-borrow-lend-1',
        scene: '向同学借笔',
        sentence: 'Could I ___ your pen for a second? I forgot mine.',
        translation: '我能借你的笔用一下吗？我忘带了。',
        options: ['borrow', 'lend'],
        answer: 'borrow',
        explanation: '主语 I 是借入方，用 borrow；从某人那里借入用 borrow from。'
      },
      {
        id: 'en-borrow-lend-2',
        scene: '把雨伞借给朋友',
        sentence: "Can you ___ me your umbrella? I'll return it tomorrow.",
        translation: '你能把伞借给我吗？我明天还。',
        options: ['borrow', 'lend'],
        answer: 'lend',
        explanation: '主语 you 把伞借出，用 lend；结构是 lend sb sth。'
      },
      {
        id: 'en-borrow-lend-3',
        scene: '从图书馆借书',
        sentence: 'I ___ three books from the library every month.',
        translation: '我每月从图书馆借三本书。',
        options: ['borrow', 'lend'],
        answer: 'borrow',
        explanation: 'from the library 表明是借入，用 borrow。'
      }
    ]
  },
  {
    id: 'en-bring-take',
    lang: 'en',
    a: { headword: 'bring', gloss: '带来' },
    b: { headword: 'take', gloss: '带走' },
    note: 'bring 强调带到说话者或目标地点；take 强调从当前地点带走。',
    questions: [
      {
        id: 'en-bring-take-1',
        scene: '出门时带伞',
        sentence: "Don't forget to ___ your umbrella when you leave.",
        translation: '离开时别忘了带走你的伞。',
        options: ['bring', 'take'],
        answer: 'take',
        explanation: '从当前地点带走，用 take。'
      },
      {
        id: 'en-bring-take-2',
        scene: '请人倒水',
        sentence: 'Could you ___ me a glass of water?',
        translation: '你能给我拿杯水来吗？',
        options: ['bring', 'take'],
        answer: 'bring',
        explanation: '把水带到说话者这里，用 bring。'
      },
      {
        id: 'en-bring-take-3',
        scene: '还书',
        sentence: "I'll ___ these books back to the library tomorrow.",
        translation: '我明天把这些书带回图书馆。',
        options: ['bring', 'take'],
        answer: 'take',
        explanation: '把书带到别处（图书馆），用 take。'
      }
    ]
  },
  {
    id: 'en-say-tell',
    lang: 'en',
    a: { headword: 'say', gloss: '说内容' },
    b: { headword: 'tell', gloss: '告诉某人' },
    note: 'say 后面接说的内容；tell 后面接人，tell sb sth。',
    questions: [
      {
        id: 'en-say-tell-1',
        scene: '追问对方说了什么',
        sentence: 'What did he ___ about the plan?',
        translation: '关于这个计划他说了什么？',
        options: ['say', 'tell'],
        answer: 'say',
        explanation: '问“说了什么内容”，用 say。'
      },
      {
        id: 'en-say-tell-2',
        scene: '请对方告诉你经过',
        sentence: 'Please ___ me what happened.',
        translation: '请告诉我发生了什么。',
        options: ['say', 'tell'],
        answer: 'tell',
        explanation: '后面接了人 me，用 tell；tell sb sth。'
      },
      {
        id: 'en-say-tell-3',
        scene: '会上什么都没说',
        sentence: "She didn't ___ anything at the meeting.",
        translation: '她在会上什么都没说。',
        options: ['say', 'tell'],
        answer: 'say',
        explanation: 'anything 是说的内容，用 say。'
      }
    ]
  },
  {
    id: 'en-speak-talk',
    lang: 'en',
    a: { headword: 'speak', gloss: '说语言/正式发言' },
    b: { headword: 'talk', gloss: '交谈' },
    note: 'speak 侧重语言能力或正式发言；talk 侧重双向交谈，常接 to/with。',
    questions: [
      {
        id: 'en-speak-talk-1',
        scene: '问语言能力',
        sentence: 'Can you ___ English?',
        translation: '你会说英语吗？',
        options: ['speak', 'talk'],
        answer: 'speak',
        explanation: '说某种语言用 speak。'
      },
      {
        id: 'en-speak-talk-2',
        scene: '讨论日程',
        sentence: 'We need to ___ about the schedule.',
        translation: '我们需要谈谈日程。',
        options: ['speak', 'talk'],
        answer: 'talk',
        explanation: '双方交谈、讨论用 talk about。'
      },
      {
        id: 'en-speak-talk-3',
        scene: '会议发言',
        sentence: 'She will ___ at the conference tomorrow.',
        translation: '她明天会在会议上发言。',
        options: ['speak', 'talk'],
        answer: 'speak',
        explanation: '正式发言用 speak。'
      }
    ]
  },
  {
    id: 'en-hear-listen',
    lang: 'en',
    a: { headword: 'hear', gloss: '听见' },
    b: { headword: 'listen', gloss: '听（动作）' },
    note: 'hear 强调听见的结果；listen 强调有意识地听，后面接 to。',
    questions: [
      {
        id: 'en-hear-listen-1',
        scene: '听到外面的声音',
        sentence: 'Did you ___ that noise outside?',
        translation: '你听到外面的声音了吗？',
        options: ['hear', 'listen'],
        answer: 'hear',
        explanation: '强调听见结果，用 hear。'
      },
      {
        id: 'en-hear-listen-2',
        scene: '通勤听播客',
        sentence: 'I ___ to podcasts on my way to work.',
        translation: '我上班路上听播客。',
        options: ['hear', 'listen'],
        answer: 'listen',
        explanation: '有意识地听，且后面有 to，用 listen。'
      },
      {
        id: 'en-hear-listen-3',
        scene: '请认真听说明',
        sentence: 'Please ___ carefully to the instructions.',
        translation: '请认真听说明。',
        options: ['hear', 'listen'],
        answer: 'listen',
        explanation: 'listen to 表示听的动作。'
      }
    ]
  },
  {
    id: 'en-see-watch',
    lang: 'en',
    a: { headword: 'see', gloss: '看见' },
    b: { headword: 'watch', gloss: '观看' },
    note: 'see 是自然看见；watch 是持续观看某个活动或屏幕。',
    questions: [
      {
        id: 'en-see-watch-1',
        scene: '看到树上的鸟',
        sentence: 'I can ___ a bird in the tree.',
        translation: '我能看到树上有一只鸟。',
        options: ['see', 'watch'],
        answer: 'see',
        explanation: '自然看见，用 see。'
      },
      {
        id: 'en-see-watch-2',
        scene: '晚上看电影',
        sentence: "Let's ___ a movie tonight.",
        translation: '今晚我们看场电影吧。',
        options: ['see', 'watch'],
        answer: 'watch',
        explanation: '持续观看电影，用 watch。'
      },
      {
        id: 'en-see-watch-3',
        scene: '看比赛',
        sentence: 'Did you ___ the game last night?',
        translation: '你昨晚看比赛了吗？',
        options: ['see', 'watch'],
        answer: 'watch',
        explanation: '观看一场比赛，用 watch。'
      }
    ]
  },
  {
    id: 'en-make-do',
    lang: 'en',
    a: { headword: 'make', gloss: '制作/造成' },
    b: { headword: 'do', gloss: '做任务' },
    note: 'make 常指制作或造成结果；do 常指完成任务、做活动。',
    questions: [
      {
        id: 'en-make-do-1',
        scene: '打电话',
        sentence: 'I need to ___ a phone call.',
        translation: '我需要打个电话。',
        options: ['make', 'do'],
        answer: 'make',
        explanation: '固定搭配 make a phone call。'
      },
      {
        id: 'en-make-do-2',
        scene: '写作业',
        sentence: 'Please ___ your homework before dinner.',
        translation: '晚饭前请把作业做完。',
        options: ['make', 'do'],
        answer: 'do',
        explanation: '做作业是 do homework。'
      },
      {
        id: 'en-make-do-3',
        scene: '把厨房弄乱',
        sentence: 'She can ___ a mess in the kitchen.',
        translation: '她能把厨房弄得一团糟。',
        options: ['make', 'do'],
        answer: 'make',
        explanation: '固定搭配 make a mess。'
      }
    ]
  },
  {
    id: 'ja-taberu-nomu',
    lang: 'ja',
    a: { headword: '食べる', gloss: '吃' },
    b: { headword: '飲む', gloss: '喝' },
    note: '食べる 用于固体食物，飲む 用于液体或吞服。',
    questions: [
      {
        id: 'ja-taberu-nomu-1',
        scene: '吃蛋糕',
        sentence: 'ケーキを___。',
        translation: '吃蛋糕。',
        options: ['食べる', '飲む'],
        answer: '食べる',
        explanation: '蛋糕是固体食物，用 食べる。'
      },
      {
        id: 'ja-taberu-nomu-2',
        scene: '喝水',
        sentence: '水を___。',
        translation: '喝水。',
        options: ['食べる', '飲む'],
        answer: '飲む',
        explanation: '水是液体，用 飲む。'
      },
      {
        id: 'ja-taberu-nomu-3',
        scene: '吃早饭',
        sentence: '朝ごはんを___。',
        translation: '吃早饭。',
        options: ['食べる', '飲む'],
        answer: '食べる',
        explanation: '早饭是食物，用 食べる。'
      }
    ]
  },
  {
    id: 'ja-miru-kiku',
    lang: 'ja',
    a: { headword: '見る', gloss: '看' },
    b: { headword: '聞く', gloss: '听' },
    note: '見る 是看，聞く 是听；注意日语里“聞く”也可表示“问”。',
    questions: [
      {
        id: 'ja-miru-kiku-1',
        scene: '看电视',
        sentence: 'テレビを___。',
        translation: '看电视。',
        options: ['見る', '聞く'],
        answer: '見る',
        explanation: '看电视画面用 見る。'
      },
      {
        id: 'ja-miru-kiku-2',
        scene: '听音乐',
        sentence: '音楽を___。',
        translation: '听音乐。',
        options: ['見る', '聞く'],
        answer: '聞く',
        explanation: '听声音用 聞く。'
      },
      {
        id: 'ja-miru-kiku-3',
        scene: '看电影',
        sentence: '映画を___。',
        translation: '看电影。',
        options: ['見る', '聞く'],
        answer: '見る',
        explanation: '看电影用 見る。'
      }
    ]
  },
  {
    id: 'ko-meokda-masida',
    lang: 'ko',
    a: { headword: '먹다', gloss: '吃' },
    b: { headword: '마시다', gloss: '喝' },
    note: '먹다 用于固体食物，마시다 用于饮品。',
    questions: [
      {
        id: 'ko-meokda-masida-1',
        scene: '吃饭',
        sentence: '밥을 ___.',
        translation: '吃饭。',
        options: ['먹어요', '마셔요'],
        answer: '먹어요',
        explanation: '饭是固体食物，用 먹다 的敬语形式 먹어요。'
      },
      {
        id: 'ko-meokda-masida-2',
        scene: '喝水',
        sentence: '물을 ___.',
        translation: '喝水。',
        options: ['먹어요', '마셔요'],
        answer: '마셔요',
        explanation: '水是饮品，用 마시다 的敬语形式 마셔요。'
      },
      {
        id: 'ko-meokda-masida-3',
        scene: '喝咖啡',
        sentence: '커피를 ___.',
        translation: '喝咖啡。',
        options: ['먹어요', '마셔요'],
        answer: '마셔요',
        explanation: '咖啡是饮品，用 마셔요。'
      }
    ]
  }
]

export const DUEL_TOTAL_QUESTIONS = DUEL_PAIRS.reduce((sum, pair) => sum + pair.questions.length, 0)

export function isDuelOut(streak: number, scenarios: string[]): boolean {
  return streak >= 3 && new Set(scenarios).size >= 3
}

export function duelQuestionWithAnswer(question: DuelQuestion, answer = question.answer): string {
  return question.sentence.replace('___', answer)
}