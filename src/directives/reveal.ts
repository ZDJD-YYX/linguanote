import type { Directive } from 'vue'

export type RevealBinding = number | { delay?: number } | undefined

type RevealElement = HTMLElement & { __revealObserver?: IntersectionObserver }

function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export const reveal: Directive<HTMLElement, RevealBinding> = {
  beforeMount(el, binding) {
    if (reducedMotion()) return
    el.classList.add('reveal')
    const delay =
      typeof binding.value === 'number' ? binding.value : (binding.value?.delay ?? 0)
    if (delay > 0) el.style.setProperty('--reveal-delay', `${delay}ms`)
  },
  mounted(el) {
    if (!el.classList.contains('reveal')) return
    if (!('IntersectionObserver' in window)) {
      el.classList.add('is-revealed')
      return
    }
    let observer: IntersectionObserver | null = null
    const revealNow = () => {
      el.classList.add('is-revealed')
      observer?.disconnect()
      el.removeEventListener('focusin', revealNow)
      delete (el as RevealElement).__revealObserver
    }
    observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        revealNow()
      },
      { threshold: 0.08, rootMargin: '0px 0px -6% 0px' }
    )
    el.addEventListener('focusin', revealNow)
    ;(el as RevealElement).__revealObserver = observer
    observer.observe(el)
  },
  unmounted(el) {
    ;(el as RevealElement).__revealObserver?.disconnect()
  }
}