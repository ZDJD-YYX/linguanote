<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { confirmStateReadonly as state, settleConfirm } from '@/composables/useFeedback'
import { lockScroll, unlockScroll } from '@/utils/scrollLock'

const confirmButton = ref<HTMLButtonElement | null>(null)
let locked = false

function onKeydown(event: KeyboardEvent): void {
  if (state.open && event.key === 'Escape') {
    event.preventDefault()
    settleConfirm(false)
  }
}

watch(
  () => state.open,
  async (open) => {
    if (open && !locked) {
      locked = true
      lockScroll()
      await nextTick()
      confirmButton.value?.focus()
    } else if (!open && locked) {
      locked = false
      unlockScroll()
    }
  }
)

onMounted(() => document.addEventListener('keydown', onKeydown))

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKeydown)
  if (locked) {
    locked = false
    unlockScroll()
  }
})
</script>

<template>
  <Transition name="confirm">
    <div v-if="state.open" class="confirm-overlay" @click.self="settleConfirm(false)">
      <div class="confirm-panel" role="alertdialog" aria-modal="true" :aria-label="state.title">
        <h2 class="serif">{{ state.title }}</h2>
        <p class="confirm-message">{{ state.message }}</p>
        <div class="confirm-actions">
          <button type="button" class="btn btn-ghost" @click="settleConfirm(false)">
            {{ state.cancelText }}
          </button>
          <button
            ref="confirmButton"
            type="button"
            class="btn"
            :class="state.danger ? 'btn-danger' : 'btn-primary'"
            @click="settleConfirm(true)"
          >
            {{ state.confirmText }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.confirm-overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 20px;
  background: var(--overlay);
  backdrop-filter: blur(3px);
}

.confirm-panel {
  width: min(400px, 100%);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  padding: 26px 24px 20px;
  box-shadow: var(--shadow);
}

.confirm-panel h2 {
  font-size: 21px;
  font-weight: 600;
  margin-bottom: 8px;
}

.confirm-message {
  color: var(--ink-soft);
  font-size: 14px;
  line-height: 1.7;
}

.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 22px;
}

.confirm-enter-active,
.confirm-leave-active {
  transition: opacity var(--dur-base) var(--ease-standard);
}

.confirm-enter-active .confirm-panel,
.confirm-leave-active .confirm-panel {
  transition: transform var(--dur-base) var(--ease-out);
}

.confirm-enter-from,
.confirm-leave-to {
  opacity: 0;
}

.confirm-enter-from .confirm-panel,
.confirm-leave-to .confirm-panel {
  transform: translateY(8px) scale(0.98);
}
</style>
