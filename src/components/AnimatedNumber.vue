<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    value: number
    duration?: number
    suffix?: string
  }>(),
  {
    duration: 650,
    suffix: ''
  }
)

const display = ref(0)
let frame = 0

function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

function animate(next: number): void {
  cancelAnimationFrame(frame)
  if (reducedMotion() || display.value === next) {
    display.value = next
    return
  }
  const from = display.value
  const start = performance.now()
  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / props.duration)
    const eased = 1 - Math.pow(1 - progress, 3)
    display.value = Math.round(from + (next - from) * eased)
    if (progress < 1) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}

watch(() => props.value, (value) => animate(value))
onMounted(() => animate(props.value))
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <span class="animated-number">{{ display.toLocaleString('zh-CN') }}{{ suffix }}</span>
</template>

<style scoped>
.animated-number {
  font-variant-numeric: tabular-nums;
}
</style>