<script setup lang="ts">
import type { IpaEntry } from '@/utils/ipa'
import { speakAccent } from '@/utils/speech'
import BaseIcon from '@/components/BaseIcon.vue'

withDefaults(
  defineProps<{
    entry: IpaEntry | null
    word: string
    showSpeakers?: boolean
  }>(),
  {
    showSpeakers: false
  }
)
</script>

<template>
  <span v-if="entry && (entry[0] || entry[1])" class="ipa-line">
    <span v-if="entry[0]" class="ipa-item">
      <span class="ipa-tag">英</span>
      <span class="ipa-value" lang="en">{{ entry[0] }}</span>
      <button
        v-if="showSpeakers && word"
        type="button"
        class="ipa-speak"
        aria-label="朗读英式发音"
        @click.stop="speakAccent(word, 'uk')"
      >
        <BaseIcon name="speaker" :size="14" :stroke-width="1.9" />
      </button>
    </span>
    <span v-if="entry[1]" class="ipa-item">
      <span class="ipa-tag">美</span>
      <span class="ipa-value" lang="en">{{ entry[1] }}</span>
      <button
        v-if="showSpeakers && word"
        type="button"
        class="ipa-speak"
        aria-label="朗读美式发音"
        @click.stop="speakAccent(word, 'us')"
      >
        <BaseIcon name="speaker" :size="14" :stroke-width="1.9" />
      </button>
    </span>
  </span>
</template>

<style scoped>
.ipa-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 14px;
}

.ipa-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.ipa-tag {
  border-radius: 5px;
  padding: 0 5px;
  background: var(--surface-2);
  color: var(--ink-faint);
  font-size: 10.5px;
  font-family: var(--sans);
  line-height: 1.6;
}

.ipa-value {
  color: var(--ink-soft);
  font-size: 14.5px;
  letter-spacing: 0.01em;
}

.ipa-speak {
  width: 28px;
  height: 28px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: var(--surface);
  color: var(--ink-soft);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}

.ipa-speak:hover {
  border-color: var(--jade);
  color: var(--jade);
}

@media (max-width: 680px) {
  .ipa-speak {
    width: 36px;
    height: 36px;
  }
}
</style>
