<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{ lang: string }>()
const names: Record<string, string> = { en: '英语', ja: '日语', ko: '韩语' }
const label = computed(() => names[props.lang] ?? props.lang)
</script>

<template>
  <span :class="['lang-badge', `lang-${lang}`]">{{ label }}</span>
</template>
