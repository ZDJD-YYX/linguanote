<script setup lang="ts">
import { ref, watch } from 'vue'
import { formatIpa, lookupIpa, type IpaEntry } from '@/utils/ipa'

const props = withDefaults(
  defineProps<{
    word: string
    lang: string
    disabled?: boolean
    placement?: 'top' | 'bottom'
  }>(),
  {
    disabled: false,
    placement: 'top'
  }
)

const entry = ref<IpaEntry | null>(null)
const open = ref(false)
let requestSeq = 0

async function show() {
  if (props.disabled || props.lang !== 'en' || !props.word) return
  open.value = true
  const seq = ++requestSeq
  const found = await lookupIpa(props.word)
  if (seq !== requestSeq) return
  entry.value = found
  if (!found) open.value = false
}

function hide() {
  open.value = false
}

watch(
  () => props.word,
  () => {
    entry.value = null
    open.value = false
  }
)
</script>

<template>
  <span class="ipa-hover" @pointerenter="show" @pointerleave="hide" @focusin="show" @focusout="hide">
    <slot />
    <span v-if="entry" class="sr-only">音标：{{ formatIpa(entry) }}</span>
    <Transition name="ipa-fade">
      <span
        v-if="open && entry"
        class="ipa-tip"
        :class="`is-${placement}`"
        role="tooltip"
        aria-hidden="true"
      >
        {{ formatIpa(entry) }}
      </span>
    </Transition>
  </span>
</template>

<style scoped>
.ipa-hover {
  position: relative;
  display: inline-block;
  max-width: 100%;
}

.ipa-tip {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  z-index: 45;
  width: max-content;
  max-width: min(320px, 80vw);
  padding: 5px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.5;
  white-space: normal;
  text-align: center;
  box-shadow: var(--shadow-soft);
  pointer-events: none;
}

.ipa-tip.is-bottom {
  top: calc(100% + 8px);
  bottom: auto;
  transform: translateX(-50%) translateY(-2px);
}

.ipa-hover:hover .ipa-tip.is-bottom,
.ipa-hover:focus-within .ipa-tip.is-bottom {
  transform: translateX(-50%) translateY(0);
}

.ipa-fade-enter-active,
.ipa-fade-leave-active {
  transition: opacity 0.15s ease;
}

.ipa-fade-enter-from,
.ipa-fade-leave-to {
  opacity: 0;
}

@media (hover: none) {
  .ipa-tip {
    display: none;
  }
}
</style>
