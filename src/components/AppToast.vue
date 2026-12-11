<script setup lang="ts">
import { toasts, toast } from '@/composables/useFeedback'
</script>

<template>
  <div class="toast-stack" role="status" aria-live="polite">
    <TransitionGroup name="toast">
      <button
        v-for="item in toasts.items"
        :key="item.id"
        type="button"
        class="toast-item"
        :class="`is-${item.kind}`"
        @click="toast.dismiss(item.id)"
      >
        <span class="toast-dot" aria-hidden="true" />
        <span class="toast-text">{{ item.message }}</span>
      </button>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.toast-stack {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  z-index: 90;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: min(92vw, 560px);
  pointer-events: none;
}

.toast-item {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 9px;
  max-width: 100%;
  border: none;
  border-radius: 10px;
  padding: 10px 16px;
  background: var(--toast-bg);
  color: var(--toast-ink);
  font-size: 13.5px;
  line-height: 1.5;
  text-align: left;
  cursor: pointer;
  box-shadow: var(--shadow);
}

.toast-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #9ba3ab;
}

.is-success .toast-dot {
  background: #7fc3a0;
}

.is-warning .toast-dot {
  background: #e0b06a;
}

.is-error .toast-dot {
  background: #e08a7f;
}

.is-info .toast-dot {
  background: #93a7cf;
}

.toast-text {
  word-break: break-word;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity var(--dur-base) var(--ease-standard), transform var(--dur-base) var(--ease-out);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

@media (max-width: 960px) {
  .toast-stack {
    bottom: calc(78px + env(safe-area-inset-bottom));
  }
}
</style>
