import { useNoteStore } from '../store/note'
import { useAppFacade } from '../app/facade/useAppFacade'
import CategoryList from './CategoryList.vue'
import { it, expect, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createCategory, installTestRuntime } from '../test/factories'
import { useCategoryStore } from '../store/category'
import { useAppSessionStore } from '../store/appSession'
import { useGlobalSearchStore } from '../store/globalSearch'
import NoteList from './NoteList.vue'

it('便签按分类保存草稿，支持编辑取消、定位和同类型右键移动', async () => {
  const { runtime, pinia } = installTestRuntime()
  const category = createCategory({ id: 2, kind: 'note', is_system: false, name: '工作' })
  useCategoryStore().categories = [
    category,
    { ...category, id: 3, name: '生活' },
    { ...category, id: 4, kind: 'todo', name: '日程' }
  ]
  const session = useAppSessionStore()
  session.hydrate()
  const repo = runtime.repositories.note
  vi.mocked(repo.getNotes).mockResolvedValue([
    {
      id: 1,
      category_id: 2,
      content: '  记录\n下一行',
      created_at: 1,
      updated_at: 1,
      is_pinned: false,
      order_index: 1
    }
  ])
  const wrapper = mount(NoteList, {
    attachTo: document.body,
    props: { category },
    global: { plugins: [pinia], directives: { tooltip: () => {} }, stubs: { teleport: true } }
  })
  try {
    await flushPromises()
    await wrapper.get('form textarea').setValue('  草稿')
    expect(session.getNoteDraft(2)).toBe('  草稿')
    expect(session.getNoteDraft(3)).toBe('')
    await wrapper.get('.body').trigger('click')
    await wrapper.get('article textarea').setValue('临时')
    await wrapper.get('article textarea').trigger('keydown', { key: 'Escape' })
    expect(repo.updateNote).not.toHaveBeenCalled()
    const card = wrapper.get('article')
    const scroll = vi.fn()
    card.element.scrollIntoView = scroll
    useGlobalSearchStore().pendingRevealNoteId = 1
    await flushPromises()
    expect(scroll).toHaveBeenCalled()
    expect(card.classes()).toContain('highlight')
    await card.trigger('contextmenu')
    await wrapper.findAll('.note-menu button')[2].trigger('click')
    expect(wrapper.get('.note-menu').text()).toBe('生活')
    await wrapper.get('.note-menu button').trigger('click')
    expect(repo.moveNoteToCategory).toHaveBeenCalledWith(1, 3)
  } finally {
    wrapper.unmount()
  }
})

const source = createCategory({ id: 2, kind: 'note', name: '工作', is_system: false })
const note = {
  id: 1,
  category_id: 2,
  content: '恢复后的正文',
  created_at: 1,
  updated_at: 1,
  is_pinned: false,
  order_index: 1
}

it('备份恢复后刷新同一分类重新读取便签，挂载不重复加载，切回待办清空列表', async () => {
  const { runtime, pinia, categoryRepository } = installTestRuntime()
  const app = useAppFacade()
  const categories = [source, { ...source, id: 3, kind: 'todo' as const }]
  vi.mocked(categoryRepository.getCategories).mockResolvedValue(categories)
  app.categoryStore.categories = categories
  const getNotes = vi.mocked(runtime.repositories.note.getNotes)
  getNotes.mockResolvedValueOnce([]).mockResolvedValueOnce([note])
  await app.selectCategory(2)
  const wrapper = mount(NoteList, {
    props: { category: source },
    global: { plugins: [pinia], directives: { tooltip: () => {} } }
  })
  try {
    expect(getNotes).toHaveBeenCalledTimes(1)
    await app.fetchCategories()
    await flushPromises()
    expect(getNotes).toHaveBeenCalledTimes(2)
    expect(wrapper.get('.body').text()).toBe(note.content)
    await app.selectCategory(3)
    expect(useNoteStore().notes).toEqual([])
  } finally {
    wrapper.unmount()
  }
})

it('便签拖拽只高亮悬停页签，进入子元素保持高亮，离开及取消时清除', async () => {
  const { pinia } = installTestRuntime()
  useCategoryStore().categories = [
    source,
    { ...source, id: 3, name: '甲' },
    { ...source, id: 4, name: '乙' },
    { ...source, id: 5, kind: 'todo' }
  ]
  const rail = mount(CategoryList, {
    global: { plugins: [pinia], directives: { tooltip: () => {} } }
  })
  try {
    const store = useNoteStore()
    store.dragged = note
    await flushPromises()
    const tabs = rail.findAll('.index-tab')
    expect(tabs[0].classes()).toContain('index-tab--note')
    expect(rail.find('.index-tab__note-edge, .index-tab svg').exists()).toBe(false)
    expect(tabs.map((tab) => tab.attributes('data-category-kind'))).toEqual([
      'note',
      'note',
      'note',
      'todo'
    ])
    expect(tabs[0].classes()).toContain('index-tab--drop-disabled')
    expect(tabs[3].classes()).toContain('index-tab--drop-disabled')
    expect(tabs[0].attributes('aria-label')).toBe('工作（便签）')
    expect(tabs[3].classes()).not.toContain('index-tab--note')
    expect(tabs[3].attributes('aria-label')).toBe('工作（待办）')
    const highlighted = () => rail.findAll('.index-tab--drop-target').map((t) => t.text())
    expect(highlighted()).toEqual([])
    await tabs[1].trigger('dragenter')
    expect(highlighted()).toEqual(['甲'])
    await tabs[1].trigger('dragleave', { relatedTarget: tabs[1].get('span').element })
    expect(highlighted()).toEqual(['甲'])
    await tabs[2].trigger('dragover')
    expect(highlighted()).toEqual(['乙'])
    await tabs[2].trigger('dragleave')
    expect(highlighted()).toEqual([])
    await tabs[3].trigger('dragover')
    expect(highlighted()).toEqual([])
    await tabs[1].trigger('dragover')
    store.dragged = null
    await flushPromises()
    expect(highlighted()).toEqual([])
  } finally {
    rail.unmount()
  }
})
