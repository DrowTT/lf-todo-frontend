<script setup lang="ts">
import { computed } from 'vue'
import { ArrowUp } from 'lucide-vue-next'
import { useAppSessionStore } from '../store/appSession'
import { useNoteStore } from '../store/note'
const props = defineProps<{ categoryId: number }>()
const session = useAppSessionStore()
const store = useNoteStore()
const draft = computed({
  get: () => session.getNoteDraft(props.categoryId),
  set: (value: string) => session.setNoteDraft(props.categoryId, value)
})
async function submit() {
  const content = draft.value
  if (content.trim() && (await store.create(props.categoryId, content)) && draft.value === content)
    draft.value = ''
}
</script>
<template>
  <form @submit.prevent="submit">
    <textarea
      class="todo-input__field"
      v-model="draft"
      rows="1"
      maxlength="5000"
      placeholder="写便签，Ctrl / ⌘ + Enter 保存"
      @keydown.enter="
        !$event.isComposing &&
        ($event.metaKey || $event.ctrlKey) &&
        ($event.preventDefault(), submit())
      "
    />
    <button type="submit" aria-label="新建便签" :disabled="store.pending || !draft.trim()">
      <ArrowUp :size="16" />
    </button>
  </form>
</template>
<style scoped>
form {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  background: var(--surface-elevated);
  border: 1px solid var(--border-default);
  border-radius: 12px;
  padding: 10px 12px;
  margin: 8px 0;
}
form:focus-within {
  border-color: var(--accent-ink);
}
textarea {
  flex: 1;
  min-width: 0;
  field-sizing: content;
  max-height: 30vh;
  resize: none;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  line-height: 1.65;
  outline: none;
  border: none;
}
button {
  border: none;
  display: grid;
  place-items: center;
  border-radius: 8px;
  width: 26px;
  height: 26px;
  background: var(--accent-soft);
  color: var(--accent-ink);
  cursor: pointer;
}
button:disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
