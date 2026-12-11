import type { GeneratedScenario } from '@shared/types'

export const EXAMPLE_SCENARIO: GeneratedScenario = {
  title: '在药店买感冒药',
  summary: '说明症状，买到合适的感冒药，并问清用法和注意事项。语言练习场景，不构成医疗建议。',
  lang: 'en',
  task: '明天下午去药店买感冒药，说明嗓子痛、流鼻涕，问清用法和剂量。',
  deadline: '明天下午',
  user_role: '你',
  partner_role: '药剂师',
  duration_minutes: 5,
  origin: 'example',
  dialogue: [
    {
      speaker: '你',
      is_user: true,
      target: "Hi, I think I'm coming down with a cold. Do you have anything for a sore throat and a runny nose?",
      translation: '你好，我好像感冒了。有缓解喉咙痛和流鼻涕的药吗？',
      note: '先说明症状，比只说“I have a cold”更具体。'
    },
    {
      speaker: '药剂师',
      is_user: false,
      target: 'Do you have a fever or a headache?',
      translation: '你发烧或头痛吗？',
      note: '对方会先确认症状。'
    },
    {
      speaker: '你',
      is_user: true,
      target: 'I have a slight headache, but no fever.',
      translation: '有点头痛，但没发烧。',
      note: 'slight 表示“轻微的”。'
    },
    {
      speaker: '药剂师',
      is_user: false,
      target: 'Are you allergic to any medication?',
      translation: '你对什么药过敏吗？',
      note: 'allergic to 后面接药物或食物。'
    },
    {
      speaker: '你',
      is_user: true,
      target: 'Not that I know of.',
      translation: '据我所知没有。',
      note: '比直接说 No 更自然。'
    },
    {
      speaker: '药剂师',
      is_user: false,
      target: 'This one is good for cold symptoms. Take one tablet every six hours after meals.',
      translation: '这个对感冒症状有效。饭后每六小时吃一片。',
      note: '记下 tablet、every six hours、after meals。'
    },
    {
      speaker: '你',
      is_user: true,
      target: 'Can I take it with coffee? And how many days should I take it?',
      translation: '可以跟咖啡一起吃吗？要吃几天？',
      note: '一次问两个实际问题，很实用。'
    },
    {
      speaker: '药剂师',
      is_user: false,
      target: "Avoid coffee for now. Take it for three days; if it doesn't improve, see a doctor.",
      translation: '暂时别喝咖啡。先吃三天，不好转就看医生。',
      note: 'Avoid 比 don’t drink 更正式一点。'
    },
    {
      speaker: '你',
      is_user: true,
      target: 'Got it. Thank you for your help.',
      translation: '明白了，谢谢。',
      note: '结束对话，确认你听懂了。'
    }
  ],
  keywords: [
    {
      term: 'come down with a cold',
      translation: '感冒了',
      example: "I think I'm coming down with a cold.",
      example_zh: '我觉得我感冒了。'
    },
    {
      term: 'sore throat',
      translation: '喉咙痛',
      example: 'I have a sore throat.',
      example_zh: '我喉咙痛。'
    },
    {
      term: 'runny nose',
      translation: '流鼻涕',
      example: 'I have a runny nose and a slight cough.',
      example_zh: '我流鼻涕，还有点咳嗽。'
    },
    {
      term: 'fever',
      translation: '发烧',
      example: 'Do I have a fever?',
      example_zh: '我发烧吗？'
    },
    {
      term: 'headache',
      translation: '头痛',
      example: 'I have a slight headache.',
      example_zh: '我有点头痛。'
    },
    {
      term: 'allergic to',
      translation: '对……过敏',
      example: 'Are you allergic to any medication?',
      example_zh: '你对什么药过敏吗？'
    },
    {
      term: 'over-the-counter',
      translation: '非处方的',
      example: 'Do you have an over-the-counter option?',
      example_zh: '有非处方的选择吗？'
    },
    {
      term: 'take one tablet',
      translation: '吃一片',
      example: 'Take one tablet every six hours.',
      example_zh: '每六小时吃一片。'
    },
    {
      term: 'every six hours',
      translation: '每六小时',
      example: 'Take it every six hours after meals.',
      example_zh: '饭后每六小时吃一次。'
    },
    {
      term: 'see a doctor',
      translation: '去看医生',
      example: "If it doesn't improve, see a doctor.",
      example_zh: '如果不好转，就去看医生。'
    }
  ],
  followups: [
    {
      question: 'Do you have a fever?',
      question_zh: '你发烧吗？',
      suggested_answer: 'No, but I have a slight headache.',
      suggested_answer_zh: '没发烧，但有点头痛。'
    },
    {
      question: 'Are you taking any other medication?',
      question_zh: '你正在吃别的药吗？',
      suggested_answer: "No, I'm not taking anything else right now.",
      suggested_answer_zh: '没有，我现在没吃别的药。'
    },
    {
      question: 'Do you prefer tablets or syrup?',
      question_zh: '你想要药片还是糖浆？',
      suggested_answer: "Tablets, please. They're easier to take.",
      suggested_answer_zh: '药片吧，比较方便。'
    }
  ],
  checklist: [
    '先说清症状：I have a sore throat and a runny nose.',
    '主动说明：No fever, and no known allergies.',
    '确认剂量：How many tablets should I take?',
    '确认频次：How often should I take it?',
    '问清注意项：Can I take it with coffee? When should I see a doctor?'
  ]
}