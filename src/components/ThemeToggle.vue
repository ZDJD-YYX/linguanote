<script setup lang="ts">
import BaseIcon from '@/components/BaseIcon.vue'
import { themeState, toggleTheme } from '@/composables/useTheme'

function label(): string {
  return themeState.value === 'dark' ? '切换到白天模式' : '切换到夜间模式'
}
</script>

<template>
  <button
    type="button"
    class="theme-toggle"
    :aria-label="label()"
    :title="label()"
    @click="toggleTheme"
  >
    <Transition name="theme-icon" mode="out-in">
      <BaseIcon
        :key="themeState"
        :name="themeState === 'dark' ? 'sun' : 'moon'"
        :size="17"
        :stroke-width="1.8"
      />
    </Transition>
  </button>
</template>

<style scoped>
.theme-toggle {
  width: 36px;
  height: 36px;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: var(--surface);
  color: var(--ink-soft);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    border-color var(--dur-fast) var(--ease-standard),
    color var(--dur-fast) var(--ease-standard),
    transform var(--dur-fast) var(--ease-standard);
}

.theme-toggle:hover {
  border-color: var(--jade);
  color: var(--jade);
}

.theme-toggle:active {
  transform: scale(0.9);
}

.theme-icon-enter-active,
.theme-icon-leave-active {
  transition: opacity var(--dur-fast) var(--ease-standard), transform var(--dur-fast) var(--ease-standard);
}

.theme-icon-enter-from {
  opacity: 0;
  transform: rotate(-30deg) scale(0.8);
}

.theme-icon-leave-to {
  opacity: 0;
  transform: rotate(30deg) scale(0.8);
}

@media (max-width: 960px) {
  .theme-toggle {
    margin-left: auto;
  }
}
</style>
