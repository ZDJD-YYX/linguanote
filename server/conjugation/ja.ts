import type { ConjugationForm } from '../../shared/types.js'

const GODAN_TE: Record<string, string> = {
  う: 'って', つ: 'って', る: 'って', む: 'んで', ぶ: 'んで', ぬ: 'んで', く: 'いて', ぐ: 'いで', す: 'して'
}
const GODAN_A: Record<string, string> = {
  う: 'わ', く: 'か', ぐ: 'が', す: 'さ', つ: 'た', ぬ: 'な', ぶ: 'ば', む: 'ま', る: 'ら'
}
const GODAN_I: Record<string, string> = {
  う: 'い', く: 'き', ぐ: 'ぎ', す: 'し', つ: 'ち', ぬ: 'に', ぶ: 'び', む: 'み', る: 'り'
}
const GODAN_E: Record<string, string> = {
  う: 'え', く: 'け', ぐ: 'げ', す: 'せ', つ: 'て', ぬ: 'ね', ぶ: 'べ', む: 'め', る: 'れ'
}
const GODAN_O: Record<string, string> = {
  う: 'お', く: 'こ', ぐ: 'ご', す: 'そ', つ: 'と', ぬ: 'の', ぶ: 'ぼ', む: 'も', る: 'ろ'
}

function form(name: string, value: string, note = '规则活用'): ConjugationForm {
  return { name, value, note }
}

function godan(headword: string): ConjugationForm[] {
  const last = headword.at(-1) ?? ''
  const stem = headword.slice(0, -1)
  const te = GODAN_TE[last]
  const a = GODAN_A[last]
  const i = GODAN_I[last]
  const e = GODAN_E[last]
  const o = GODAN_O[last]
  if (!te || !a || !i || !e || !o) return []
  const special = headword === '行く'
  const teValue = special ? '行って' : stem + te
  const taValue = special ? '行った' : teValue.replace(/て$/, 'た').replace(/で$/, 'だ')
  return [
    form('ます形', stem + i + 'ます'),
    form('て形', teValue, special ? '特殊音便' : '规则活用'),
    form('た形', taValue, special ? '特殊音便' : '规则活用'),
    form('ない形', stem + a + 'ない'),
    form('可能形', stem + e + 'る'),
    form('意志形', stem + o + 'う'),
    form('条件形（ば）', stem + e + 'ば'),
    form('被动形', stem + a + 'れる'),
    form('使役形', stem + a + 'せる'),
    form('命令形', stem + e)
  ]
}

function ichidan(headword: string): ConjugationForm[] {
  if (!headword.endsWith('る')) return []
  const stem = headword.slice(0, -1)
  return [
    form('ます形', stem + 'ます'),
    form('て形', stem + 'て'),
    form('た形', stem + 'た'),
    form('ない形', stem + 'ない'),
    form('可能形', stem + 'られる'),
    form('意志形', stem + 'よう'),
    form('条件形（ば）', stem + 'れば'),
    form('被动形', stem + 'られる'),
    form('使役形', stem + 'させる'),
    form('命令形', stem + 'ろ')
  ]
}

function suru(headword: string): ConjugationForm[] {
  const prefix = headword.endsWith('する') ? headword.slice(0, -2) : ''
  return [
    form('ます形', prefix + 'します'),
    form('て形', prefix + 'して'),
    form('た形', prefix + 'した'),
    form('ない形', prefix + 'しない'),
    form('可能形', prefix + 'できる'),
    form('意志形', prefix + 'しよう'),
    form('条件形（ば）', prefix + 'すれば'),
    form('被动形', prefix + 'される'),
    form('使役形', prefix + 'させる'),
    form('命令形', prefix + 'しろ')
  ]
}

function kuru(headword: string): ConjugationForm[] {
  if (headword === 'くる') {
    return [
      form('ます形', 'きます'), form('て形', 'きて'), form('た形', 'きた'), form('ない形', 'こない'),
      form('可能形', 'こられる'), form('意志形', 'こよう'), form('条件形（ば）', 'くれば'),
      form('被动形', 'こられる'), form('使役形', 'こさせる'), form('命令形', 'こい')
    ]
  }
  return [
    form('ます形', '来ます'), form('て形', '来て'), form('た形', '来た'), form('ない形', '来ない'),
    form('可能形', '来られる'), form('意志形', '来よう'), form('条件形（ば）', '来れば'),
    form('被动形', '来られる'), form('使役形', '来させる'), form('命令形', '来い')
  ]
}

function iAdjective(headword: string): ConjugationForm[] {
  if (!headword.endsWith('い')) return []
  const stem = headword.slice(0, -1)
  const special = headword === 'いい' || headword === '良い'
  return [
    form('现在肯定', headword),
    form('现在否定', special ? 'よくない' : stem + 'くない'),
    form('过去肯定', special ? 'よかった' : stem + 'かった'),
    form('过去否定', special ? 'よくなかった' : stem + 'くなかった'),
    form('て形', special ? 'よくて' : stem + 'くて'),
    form('副词形', special ? 'よく' : stem + 'く'),
    form('条件形（ければ）', special ? 'よければ' : stem + 'ければ')
  ]
}

function naAdjective(headword: string): ConjugationForm[] {
  return [
    form('现在肯定', headword + 'だ'),
    form('现在否定', headword + 'じゃない'),
    form('过去肯定', headword + 'だった'),
    form('过去否定', headword + 'じゃなかった'),
    form('て形', headword + 'で'),
    form('副词形', headword + 'に'),
    form('修饰名词', headword + 'な + 名词'),
    form('条件形（なら）', headword + 'なら')
  ]
}

export function japaneseConjugations(headword: string, conjClass: string): ConjugationForm[] {
  switch (conjClass) {
    case 'godan':
      return godan(headword)
    case 'ichidan':
      return ichidan(headword)
    case 'suru':
      return suru(headword)
    case 'kuru':
      return kuru(headword)
    case 'i-adj':
      return iAdjective(headword)
    case 'na-adj':
      return naAdjective(headword)
    default:
      return []
  }
}
