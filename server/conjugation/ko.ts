import type { ConjugationForm } from '../../shared/types.js'

interface Override {
  polite: string
  formal: string
  past: string
  connectGo: string
  connectSeo: string
  connectJiman: string
  want?: string
  note?: string
}

const OVERRIDES: Record<string, Override> = {
  사랑하다: { polite: '사랑해요', formal: '사랑합니다', past: '사랑했어요', connectGo: '사랑하고', connectSeo: '사랑해서', connectJiman: '사랑하지만', want: '사랑하고 싶어요' },
  맛있다: { polite: '맛있어요', formal: '맛있습니다', past: '맛있었어요', connectGo: '맛있고', connectSeo: '맛있어서', connectJiman: '맛있지만' },
  재미있다: { polite: '재미있어요', formal: '재미있습니다', past: '재미있었어요', connectGo: '재미있고', connectSeo: '재미있어서', connectJiman: '재미있지만' },
  배우다: { polite: '배워요', formal: '배웁니다', past: '배웠어요', connectGo: '배우고', connectSeo: '배워서', connectJiman: '배우지만', want: '배우고 싶어요' },
  공부하다: { polite: '공부해요', formal: '공부합니다', past: '공부했어요', connectGo: '공부하고', connectSeo: '공부해서', connectJiman: '공부하지만', want: '공부하고 싶어요' },
  좋다: { polite: '좋아요', formal: '좋습니다', past: '좋았어요', connectGo: '좋고', connectSeo: '좋아서', connectJiman: '좋지만' },
  싫다: { polite: '싫어요', formal: '싫습니다', past: '싫었어요', connectGo: '싫고', connectSeo: '싫어서', connectJiman: '싫지만' },
  크다: { polite: '커요', formal: '큽니다', past: '컸어요', connectGo: '크고', connectSeo: '커서', connectJiman: '크지만' },
  작다: { polite: '작아요', formal: '작습니다', past: '작았어요', connectGo: '작고', connectSeo: '작아서', connectJiman: '작지만' },
  많다: { polite: '많아요', formal: '많습니다', past: '많았어요', connectGo: '많고', connectSeo: '많아서', connectJiman: '많지만' },
  적다: { polite: '적어요', formal: '적습니다', past: '적었어요', connectGo: '적고', connectSeo: '적어서', connectJiman: '적지만' },
  가다: { polite: '가요', formal: '갑니다', past: '갔어요', connectGo: '가고', connectSeo: '가서', connectJiman: '가지만', want: '가고 싶어요' },
  오다: { polite: '와요', formal: '옵니다', past: '왔어요', connectGo: '오고', connectSeo: '와서', connectJiman: '오지만', want: '오고 싶어요' },
  먹다: { polite: '먹어요', formal: '먹습니다', past: '먹었어요', connectGo: '먹고', connectSeo: '먹어서', connectJiman: '먹지만', want: '먹고 싶어요' },
  마시다: { polite: '마셔요', formal: '마십니다', past: '마셨어요', connectGo: '마시고', connectSeo: '마셔서', connectJiman: '마시지만', want: '마시고 싶어요' },
  보다: { polite: '봐요', formal: '봅니다', past: '봤어요', connectGo: '보고', connectSeo: '봐서', connectJiman: '보지만', want: '보고 싶어요' },
  듣다: { polite: '들어요', formal: '듣습니다', past: '들었어요', connectGo: '듣고', connectSeo: '들어서', connectJiman: '듣지만', want: '듣고 싶어요', note: 'ㄷ 不规则' },
  말하다: { polite: '말해요', formal: '말합니다', past: '말했어요', connectGo: '말하고', connectSeo: '말해서', connectJiman: '말하지만', want: '말하고 싶어요' },
  읽다: { polite: '읽어요', formal: '읽습니다', past: '읽었어요', connectGo: '읽고', connectSeo: '읽어서', connectJiman: '읽지만', want: '읽고 싶어요' },
  쓰다: { polite: '써요', formal: '씁니다', past: '썼어요', connectGo: '쓰고', connectSeo: '써서', connectJiman: '쓰지만', want: '쓰고 싶어요' },
  살다: { polite: '살아요', formal: '삽니다', past: '살았어요', connectGo: '살고', connectSeo: '살아서', connectJiman: '살지만', want: '살고 싶어요' },
  사다: { polite: '사요', formal: '삽니다', past: '샀어요', connectGo: '사고', connectSeo: '사서', connectJiman: '사지만', want: '사고 싶어요' },
  팔다: { polite: '팔아요', formal: '팝니다', past: '팔았어요', connectGo: '팔고', connectSeo: '팔아서', connectJiman: '팔지만', want: '팔고 싶어요' },
  있다: { polite: '있어요', formal: '있습니다', past: '있었어요', connectGo: '있고', connectSeo: '있어서', connectJiman: '있지만' },
  없다: { polite: '없어요', formal: '없습니다', past: '없었어요', connectGo: '없고', connectSeo: '없어서', connectJiman: '없지만' }
}

function form(name: string, value: string, note = '规则活用'): ConjugationForm {
  return { name, value, note }
}

export function koreanConjugations(
  headword: string,
  conjClass: string,
  posTags: string[]
): ConjugationForm[] {
  const isVerb = conjClass === 'ko-verb' || posTags.includes('동사')
  const isAdjective = conjClass === 'ko-adj' || posTags.includes('형용사')
  if (!isVerb && !isAdjective) return []
  const override = OVERRIDES[headword]
  if (!override) return []
  const note = override.note ?? '规则活用'
  const forms = [
    form('해요体', override.polite, note),
    form('합니다体', override.formal, note),
    form('过去式', override.past, note),
    form('连接 -고', override.connectGo, note),
    form('连接 -서', override.connectSeo, note),
    form('连接 -지만', override.connectJiman, note)
  ]
  if (isVerb && override.want) forms.push(form('愿望 -고 싶다', override.want, note))
  return forms
}
