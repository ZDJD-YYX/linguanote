import { describe, expect, it, vi } from 'vitest'
import { reveal } from '../src/directives/reveal'

function makeElement() {
  const classes = new Set<string>()
  const style = { setProperty: vi.fn() }
  const el = {
    classList: {
      add: (...names: string[]) => names.forEach((name) => classes.add(name)),
      contains: (name: string) => classes.has(name)
    },
    style
  } as unknown as HTMLElement
  return { el, classes, style }
}

const hook = (reveal as unknown as {
  beforeMount: (el: HTMLElement, binding: { value: unknown }) => void
}).beforeMount

describe('reveal directive', () => {
  it('skips reveal preparation when reduced motion is requested', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: true })
    })
    const { el, classes } = makeElement()
    hook(el, { value: undefined })
    expect(classes.has('reveal')).toBe(false)
    vi.unstubAllGlobals()
  })

  it('adds reveal class and stagger delay when motion is allowed', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({ matches: false })
    })
    const { el, classes, style } = makeElement()
    hook(el, { value: { delay: 80 } })
    expect(classes.has('reveal')).toBe(true)
    expect(style.setProperty).toHaveBeenCalledWith('--reveal-delay', '80ms')
    vi.unstubAllGlobals()
  })
})