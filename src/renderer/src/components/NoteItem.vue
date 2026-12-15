<script setup lang="ts">
import { computed, ref, nextTick } from 'vue'
import { Pin, PinOff, Copy, Trash2 } from 'lucide-vue-next'
import type { Note } from '../../../shared/types/models'
import { useAppRuntime } from '../app/runtime'
import { useCategoryStore } from '../store/category'
import { useNoteStore } from '../store/note'
import { useContextMenu } from '../composables/useContextMenu'
import { buildSearchHighlightParts } from '../utils/searchHighlight'
defineOptions({ inheritAttrs: false })
const props = defineProps<{ note: Note; query: string; sorting: boolean }>()
const store = useNoteStore()
const categories = useCategoryStore()
const { toast } = useAppRuntime()
const editing = ref(false)
const saving = ref(false)
const text = ref('')
const editor = ref<HTMLTextAreaElement | null>(null)
const { menu, menuRef, open, close, reposition } = useContextMenu()
const moving = ref(false)
const targets = computed(() =>
  categories.customCategories.filter((c) => c.kind === 'note' && c.id !== props.note.category_id)
)
const pinLabel = computed(() => (props.note.is_pinned ? '取消置顶' : '置顶'))
const parts = computed(() => buildSearchHighlightParts(props.note.content, props.query))
async function edit() {
  if (store.pending) return
  text.value = props.note.content
  editing.value = true
  await nextTick()
  editor.value?.focus()
}
async function save() {
  if (!editing.value || saving.value) return
  if (!text.value.trim()) {
    toast.show('便签内容不能为空')
    editing.value = false
    return
  }
  saving.value = true
  if (
    text.value === props.note.content ||
    (await store.update({ id: props.note.id, content: text.value }))
  )
    editing.value = false
  saving.value = false
}
function keydown(e: KeyboardEvent) {
  if (e.isComposing) return
  if (e.key === 'Escape') {
    e.stopPropagation()
    editing.value = false
  }
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    void save()
  }
}
function pin() {
  void store.update({ id: props.note.id, is_pinned: !props.note.is_pinned })
}
async function copy() {
  try {
    await navigator.clipboard.writeText(props.note.content)
    toast.show('已复制到剪贴板', 'success')
  } catch {
    toast.show('复制失败，请重试')
  }
}
function start(e: DragEvent) {
  if (!e.dataTransfer) return
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('application/x-lf-note', String(props.note.id))
  store.dragged = props.note
}
function showTargets() {
  moving.value = true
  void nextTick(reposition)
}
function showMenu(e: MouseEvent) {
  if (editing.value) return
  moving.value = false
  open(e, props.note.id)
}
</script>
<template>
  <article
    v-bind="$attrs"
    :class="{ pinned: note.is_pinned }"
    :draggable="!editing && !store.pending"
    @dragstart="start"
    @dragend="store.dragged = null"
    @dragover="sorting && store.dragged?.is_pinned === note.is_pinned && $event.preventDefault()"
    @drop="sorting && store.reorder(note)"
    @contextmenu="showMenu"
  >
    <textarea
      v-if="editing"
      ref="editor"
      v-model="text"
      :readonly="saving"
      maxlength="5000"
      @keydown="keydown"
      @blur="save"
    />
    <div
      v-else
      class="body"
      :class="{ clamped: !query.trim() }"
      role="button"
      tabindex="0"
      @click="edit"
      @keydown.enter="edit"
    >
      <span v-for="(part, i) in parts" :key="i" :class="{ hit: part.matched }">{{
        part.text
      }}</span>
    </div>
    <footer>
      <Pin v-if="note.is_pinned" :size="12" />
      <time>{{
        new Date(note.updated_at * 1000).toLocaleString('zh-CN', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
      }}</time>
      <div v-if="!editing" class="tools">
        <button type="button" :title="pinLabel" @click="pin">
          <component :is="note.is_pinned ? PinOff : Pin" :size="14" />
        </button>
        <button type="button" title="复制内容" @click="copy"><Copy :size="14" /></button>
        <button type="button" title="删除" @click="store.remove(note.id)">
          <Trash2 :size="14" />
        </button>
      </div>
    </footer>
  </article>
  <Teleport to="body">
    <div
      v-if="menu.visible"
      :ref="(el) => (menuRef = el as HTMLElement | null)"
      class="note-menu"
      :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
      @click="close"
    >
      <template v-if="!moving">
        <button type="button" @click="pin">{{ pinLabel }}</button
        ><button type="button" @click="copy">复制内容</button>
        <button type="button" v-if="targets.length" @click.stop="showTargets">移动到 →</button>
        <button type="button" class="danger" @click="store.remove(note.id)">删除</button>
      </template>
      <button
        type="button"
        v-for="c in moving ? targets : []"
        :key="c.id"
        @click="store.move(note.id, c.id)"
      >
        {{ c.name }}
      </button>
    </div>
  </Teleport>
</template>
<style scoped>
article {
  background: var(--surface-panel);
  border: 1px solid var(--border-subtle);
  padding: 10px 12px 6px;
  border-radius: 10px;
  margin-bottom: 8px;
}
article:hover,
article:focus-within {
  border-color: var(--border-strong);
}
.pinned {
  border-left: 3px solid var(--accent-ink);
}
.body.clamped {
  display: -webkit-box;
  -webkit-line-clamp: 6;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.body,
textarea {
  display: block;
  width: 100%;
  white-space: pre-wrap;
  word-break: break-word;
  font: inherit;
  line-height: 1.6;
  cursor: text;
  color: var(--text-primary);
  background: transparent;
}
textarea {
  field-sizing: content;
  max-height: 48vh;
  resize: vertical;
  outline: none;
  border: 0;
}
.hit,
button:hover {
  background: var(--accent-soft);
  color: var(--accent-ink);
}
footer,
.tools {
  display: flex;
  align-items: center;
  gap: 4px;
}
footer {
  margin-top: 4px;
  min-height: 24px;
  color: var(--text-muted);
  font-size: 11px;
}
.tools {
  margin-left: auto;
  opacity: 0;
}
article:hover .tools,
article:focus-within .tools {
  opacity: 1;
}
button {
  border: none;
  background: transparent;
  display: flex;
  align-items: center;
  padding: 5px;
  border-radius: 5px;
  color: inherit;
  cursor: pointer;
}
.note-menu {
  position: fixed;
  z-index: 1000;
  min-width: 126px;
  max-height: 60vh;
  overflow: auto;
  background: var(--surface-popover);
  border: 1px solid var(--border-default);
  padding: 5px;
  border-radius: 10px;
  color: var(--text-primary);
  backdrop-filter: blur(18px);
}
.note-menu button {
  justify-content: flex-start;
  text-align: left;
  width: 100%;
  font-size: 13px;
  padding: 7px 10px;
}
.danger {
  color: var(--status-danger);
}
</style>
