<script setup lang="ts">
import { FOCUS_SEARCH_EVENT } from '../composables/useHotkeys'
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import type { Category } from '../../../shared/types/models'
import { useNoteStore } from '../store/note'
import { useGlobalSearchStore } from '../store/globalSearch'
import NoteItem from './NoteItem.vue'
import NoteInput from './NoteInput.vue'
import TaskPanelHeader from './TaskPanelHeader.vue'
const props = defineProps<{ category: Category }>()
const store = useNoteStore()
const search = useGlobalSearchStore()
const header = ref<InstanceType<typeof TaskPanelHeader> | null>(null)
function focusSearch() {
  header.value?.focusSearch()
}
window.addEventListener(FOCUS_SEARCH_EVENT, focusSearch)
onBeforeUnmount(() => window.removeEventListener(FOCUS_SEARCH_EVENT, focusSearch))
const query = ref('')
const expanded = ref(false)
const highlight = ref<number | null>(null)
const visible = computed(() =>
  store.notes.filter((n) =>
    n.content.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())
  )
)
if (store.currentCategoryId !== props.category.id) void store.load(props.category.id)
let timer: ReturnType<typeof setTimeout>
watch(
  () => [search.pendingRevealNoteId, store.loading],
  async () => {
    const id = search.pendingRevealNoteId
    if (!id || store.loading) return
    query.value = ''
    expanded.value = false
    await nextTick()
    const el = document.getElementById('note-' + id)
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    highlight.value = id
    search.pendingRevealNoteId = null
    clearTimeout(timer)
    timer = setTimeout(() => (highlight.value = null), 1800)
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  store.dragged = null
})
</script>
<template>
  <section class="notes">
    <TaskPanelHeader
      ref="header"
      v-model:search-query="query"
      v-model:search-expanded="expanded"
      :title="category.name"
      note-mode
      has-task-scope
      :pending-count="store.notes.length"
      :is-reordering="store.pending"
      :completed-count="0"
      :is-archiving-completed="false"
      archive-title=""
      archive-label=""
    />
    <NoteInput class="composer" :category-id="category.id" />
    <div class="cards">
      <p v-if="!visible.length">
        {{ store.loading ? '加载中…' : query.trim() ? '未找到匹配便签' : '还没有便签' }}
      </p>
      <NoteItem
        v-for="note in visible"
        :id="'note-' + note.id"
        :key="note.id"
        :note="note"
        :query="query"
        :sorting="!expanded && !query.trim()"
        :class="{ highlight: highlight === note.id }"
      />
    </div>
  </section>
</template>
<style scoped>
.notes {
  display: flex;
  flex-direction: column;
  min-height: 0;
  width: 100%;
  height: 100%;

  color: var(--text-primary);
  font-size: 14px;
}
.composer {
  margin-inline: 16px;
}
.cards {
  overflow: auto;
  flex: 1;
  min-height: 0;
  padding: 4px 16px 18px;
}
p {
  text-align: center;
  color: var(--text-muted);
  padding: 24px;
}
.highlight {
  outline: 2px solid var(--accent-ink);
  background: var(--accent-soft);
}
</style>
