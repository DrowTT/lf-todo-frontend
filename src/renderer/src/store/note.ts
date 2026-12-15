import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { Note, NoteUpdate } from '../../../shared/types/models'
import { useAppRuntime } from '../app/runtime'
import { useUndoStore } from './undo'

export const useNoteStore = defineStore('note', () => {
  const {
    repositories: { note: repo },
    toast
  } = useAppRuntime()
  const undo = useUndoStore()
  const notes = ref<Note[]>([])
  const dragged = ref<Note | null>(null)
  const pending = ref(false)
  const loading = ref(false)
  const currentCategoryId = ref<number | null>(null)
  let sequence = 0
  function clear() {
    sequence++
    currentCategoryId.value = null
    notes.value = []
    dragged.value = null
    loading.value = false
  }
  async function load(id: number) {
    const request = ++sequence
    if (currentCategoryId.value !== id) notes.value = []
    currentCategoryId.value = id
    loading.value = true
    try {
      const rows = await repo.getNotes(id)
      if (request === sequence) notes.value = rows
    } catch {
      if (request === sequence) toast.show('加载便签失败，请重试')
    } finally {
      if (request === sequence) loading.value = false
    }
  }
  async function save(action: () => Promise<unknown>) {
    if (pending.value) return false
    pending.value = true
    try {
      await action()
      if (currentCategoryId.value !== null) await load(currentCategoryId.value)
      return true
    } catch {
      toast.show('保存便签失败，请重试')
      return false
    } finally {
      pending.value = false
    }
  }
  function create(categoryId: number, content: string) {
    return save(() => repo.createNote({ categoryId, content }))
  }
  function update(input: NoteUpdate) {
    return save(() => repo.updateNote(input))
  }
  function move(id: number, target: number) {
    return save(() => repo.moveNoteToCategory(id, target))
  }
  function reorder(target: Note) {
    const source = dragged.value
    if (!source || source.is_pinned !== target.is_pinned || source.id === target.id) return
    const ids = notes.value.filter((n) => n.is_pinned === target.is_pinned).map((n) => n.id)
    const index = ids.indexOf(target.id)
    if (index < 0 || !ids.includes(source.id)) return
    ids.splice(ids.indexOf(source.id), 1)
    ids.splice(index, 0, source.id)
    return save(() => repo.reorderNotes(ids))
  }
  async function remove(id: number) {
    if (await save(() => repo.deleteNote(id)))
      undo.register({
        label: '撤销',
        text: '便签已删除',
        undo: () => save(() => repo.restoreDeletedNote(id))
      })
  }
  return {
    currentCategoryId,
    clear,
    notes,
    dragged,
    pending,
    loading,
    load,
    create,
    update,
    move,
    reorder,
    remove
  }
})
