import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildBackupEnvelope, parseBackupImportPayload } from '../../shared/contracts/backup'
import { parseTasks } from '../../shared/contracts/entities'
import { handleBridgeMethod } from '../mcpBridge'
import * as db from './database'

function create(categoryId: number, content = '待办') {
  return db.createTask({
    categoryId,
    content,
    priority: 'high',
    due_at: 123,
    due_precision: 'date'
  })
}

function backup() {
  const envelope = buildBackupEnvelope(db.exportAllData(), '1.4.0')
  return parseBackupImportPayload(JSON.parse(JSON.stringify(envelope)))
}

function reset() {
  db.closeDatabase()
  db.initDatabaseAtPath(':memory:')
}

function apply(operations: unknown[], dryRun = false) {
  return handleBridgeMethod(
    'applyTaskOperations',
    { operations, dryRun, createBackup: false },
    {
      userDataPath: '',
      appVersion: '1.4.0',
      onDataChanged: vi.fn(),
      onControlStatusChanged: vi.fn()
    }
  )
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  reset()
})
afterEach(db.closeDatabase)

describe('真实 SQLite 备份往返', () => {
  it.each([db.importAllData, db.mergeImportData])('%s 保留任务树、备注、归档及自增序号', (load) => {
    const c = db.createCategory('工作')
    const root = create(c.id)
    db.updateTask(root.id, { description: '备注' })
    const child = db.createSubTask('步骤', root.id)
    db.setTaskCompleted(child.id, true)
    const done = create(c.id, '已完成')
    db.setTaskCompleted(done.id, true)
    db.archiveTask(done.id)
    const payload = backup()
    reset()
    load(payload)
    const [task] = parseTasks(db.getAllTasks())
    expect(task).toMatchObject({
      description: '备注',
      due_at: 123,
      priority: 'high',
      is_completed: false
    })
    expect(db.getSubTasks(task.id)).toMatchObject([{ content: '步骤', is_completed: true }])
    const archived = db.getArchivedTaskGroups()[0].task
    expect(archived.is_completed).toBe(true)
    expect(create(task.category_id).id).toBeGreaterThan(archived.id)
    expect(db.restoreArchivedTasks([archived.id])).toBe(1)
    expect(db.getTaskById(archived.id)?.content).toBe('已完成')
  })

  it.each([db.importAllData, db.mergeImportData])(
    '%s 允许已删除的归档分类，避免误绑同编号分类',
    (load) => {
      const c = db.createCategory('旧项目')
      const root = create(c.id)
      db.createSubTask('步骤', root.id)
      db.batchCompleteSubTasks(root.id)
      db.setTaskCompleted(root.id, true)
      db.archiveTask(root.id)
      db.deleteCategory(c.id)
      const payload = backup()
      reset()
      expect(db.createCategory('其他项目').id).toBe(c.id)
      load(payload)
      const archived = db.getArchivedTaskGroups()[0].task
      expect(create(db.createCategory('新项目').id).id).toBeGreaterThan(
        db.getArchivedTaskGroups()[0].subTasks[0].id
      )
      db.restoreArchivedTasks([archived.id])
      const restored = db.getTaskById(archived.id)!
      expect(db.getCategoryById(restored.category_id)?.name).toBe('旧项目')
      expect(db.getSubTasks(restored.id)[0].category_id).toBe(restored.category_id)
      expect(backup().archivedTasks).toHaveLength(0)
    }
  )

  it('跨分类连续合并后原有任务在前，可再次导出并恢复', () => {
    const a = db.createCategory('甲')
    const b = db.createCategory('乙')
    create(a.id, '甲1')
    create(a.id, '甲2')
    create(b.id, '乙1')
    const payload = backup()
    reset()
    const local = create(db.createCategory('甲').id, '原任务')
    db.updateTask(local.id, { order_index: 0 })
    db.mergeImportData(payload)
    db.mergeImportData(payload)
    const merged = backup()
    reset()
    db.importAllData(merged)
    const titles = (name: string) =>
      parseTasks(db.getTasksByCategory(db.getAllCategories().find((c) => c.name === name)!.id)).map(
        (t) => t.content
      )
    expect(titles('甲')).toEqual(['原任务', '甲2', '甲1', '甲2', '甲1'])
    expect(titles('乙')).toEqual(['乙1', '乙1'])
  })

  it('兼容旧格式和声明兼容的新版，拒绝损坏备份，失败时整笔回滚', () => {
    db.importAllData(
      parseBackupImportPayload({
        categories: [{ id: 7, name: '工作' }],
        tasks: [{ id: 5, content: '旧任务', category_id: 7 }]
      })
    )
    const envelope = buildBackupEnvelope(backup(), '1.4.0')
    db.importAllData(parseBackupImportPayload({ ...envelope, version: 2 }))
    expect(() => parseBackupImportPayload({ ...envelope, data: {} })).toThrow()
    const bad = backup()
    bad.tasks[0].category_id = 99
    expect(() => db.importAllData(bad)).toThrow(/unknown category/)
    const invalid = backup()
    invalid.tasks[0].content = null as unknown as string
    expect(() => db.importAllData(invalid)).toThrow()
    expect(backup()).toEqual(envelope.data)
  })
})

describe('任务恢复和迁移', () => {
  it('删除撤销保留原始 ID、子任务、备注、顺序和完成时间', () => {
    const category = db.createCategory('项目')
    const root = create(category.id)
    db.updateTask(root.id, { description: '重要' })
    const first = db.createSubTask('第一步', root.id)
    const second = db.createSubTask('第二步', root.id)
    db.setTaskCompleted(first.id, true)
    db.reorderSubTasks([second.id, first.id])
    create(category.id, '另一条')
    const before = backup()
    db.deleteTask(root.id)
    expect(db.getSubTasks(root.id)).toHaveLength(0)
    db.restoreDeletedTask(root.id)
    expect(backup()).toEqual(before)
    db.deleteTask(second.id)
    db.restoreDeletedTask(second.id)
    expect(backup()).toEqual(before)
    expect(() => db.restoreDeletedTask(second.id)).toThrow()
  })

  it('旧暂存区只在有数据时迁移，重复启动保持可见，修复单边日期', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lf-todo-test-'))
    const path = join(dir, 'legacy.db')
    try {
      db.closeDatabase()
      db.initDatabaseAtPath(path)
      const [system] = db.getAllCategories()
      expect(db.getAllCategories()).toHaveLength(1)
      db.closeDatabase()
      const legacy = new Database(path)
      legacy.exec('DROP TABLE notes; ALTER TABLE categories DROP COLUMN kind')
      legacy.pragma('user_version = 13')
      legacy
        .prepare('INSERT INTO tasks (content,category_id,due_at) VALUES (?,?,?)')
        .run('旧任务', system.id, 123)
      legacy
        .prepare('INSERT INTO tasks (content,category_id,parent_id,due_precision) VALUES (?,?,?,?)')
        .run('子任务', system.id, 1, 'date')
      legacy.close()
      db.initDatabaseAtPath(path)
      const payload = backup()
      expect(payload.categories.every((c) => c.kind === 'todo')).toBe(true)
      const [task] = parseTasks(db.getAllTasks())
      expect(task.due_precision).toBe('datetime')
      expect(db.getCategoryById(task.category_id)?.is_system).toBe(false)
      expect(db.getSubTasks(task.id)[0]).toMatchObject({
        category_id: task.category_id,
        due_precision: null
      })
      db.closeDatabase()
      db.initDatabaseAtPath(path)
      expect(backup()).toEqual(payload)
    } finally {
      db.closeDatabase()
      rmSync(dir, { recursive: true })
    }
  })

  it.each([db.importAllData, db.mergeImportData])(
    '%s 让旧系统任务和取消归档的任务都可见',
    (load) => {
      const payload = parseBackupImportPayload({
        categories: [{ id: 1, name: '暂存区', is_system: true }],
        tasks: [{ id: 2, content: '旧任务', category_id: 1 }],
        archivedTasks: [
          { id: 3, content: '旧归档', category_id: 1, archived_category_name: '暂存区' }
        ]
      })
      load(payload)
      db.restoreArchivedTasks([db.getArchivedTaskGroups()[0].task.id])
      expect(db.getAllTasks()).toHaveLength(2)
      for (const task of db.getAllTasks()) {
        expect(db.getCategoryById(task.category_id)?.is_system).toBe(false)
      }
    }
  )

  it('归档前状态变化会回滚整批任务', () => {
    const c = db.createCategory('工作')
    const a = create(c.id)
    const b = create(c.id)
    db.setTaskCompleted(a.id, true)
    db.setTaskCompleted(b.id, true)
    db.createSubTask('未完成', b.id)
    expect(() => db.archiveCompletedTaskIds([a.id, b.id])).toThrow()
    expect(db.getArchivedTaskGroups()).toHaveLength(0)
    expect(db.getAllTasks()).toHaveLength(2)
  })
})

describe('MCP 写入', () => {
  it.each([true, false])('预览和执行都拒绝单边日期与隐藏分类，dryRun=%s', async (dryRun) => {
    const c = db.createCategory('工作')
    const op = { type: 'create_task', content: '任务', categoryId: c.id }
    for (const bad of [
      { due_at: 123 },
      { due_precision: 'date' },
      { due_at: null, due_precision: 'date' },
      { categoryId: 1 }
    ]) {
      await expect(apply([op, { ...op, ...bad }], dryRun)).rejects.toThrow()
    }
    expect(db.getAllTasks()).toHaveLength(0)
  })

  it('允许有效日期和清空日期，完成父任务会同步子任务', async () => {
    const c = db.createCategory('工作')
    const op = { type: 'create_task', content: '任务', categoryId: c.id }
    await apply([
      op,
      { ...op, due_at: null, due_precision: null },
      { ...op, due_at: 123, due_precision: 'date' }
    ])
    const [root] = parseTasks(db.getAllTasks())
    expect(root.due_at).toBe(123)
    db.createSubTask('步骤', root.id)
    await apply([{ type: 'complete_task', id: root.id }])
    expect(db.getTaskById(root.id)?.subtask_done).toBe(1)
    await expect(
      apply([{ type: 'move_task', id: root.id, targetCategoryName: '暂存区' }])
    ).rejects.toThrow()
  })
})

it('分类全局判重，便签保留正文、分组、移动和撤销快照', () => {
  const todo = db.createCategory('Work')
  const a = db.createCategory('Memo', 'note')
  const b = db.createCategory('其他', 'note')
  expect(() => db.createCategory(' WORK ', 'note')).toThrow('已存在同名的待办分类「WORK」')
  expect(() => db.createCategory(' memo ')).toThrow('已存在同名的便签分类「memo」')
  expect(() => db.createCategory('暂存区', 'note')).toThrow(
    '「暂存区」为系统保留分类名，请换一个名称'
  )
  expect(() => db.updateCategory(todo.id, 'memo')).toThrow('同名的便签分类')
  db.updateCategory(a.id, 'MEMO')
  expect(() => db.createCategory(' WORK ')).toThrow('同名的待办分类')
  expect(() => db.updateCategory(b.id, ' memo ')).toThrow('同名的便签分类')
  expect(() => db.createCategory('暂存区')).toThrow('系统保留')
  expect(() => create(a.id)).toThrow('待办分类')
  expect(() => db.moveTaskToCategory(create(todo.id).id, a.id)).toThrow('待办分类')
  expect(() => db.createNote({ content: 'x', categoryId: todo.id })).toThrow()
  expect(() => db.createNote({ content: ' ', categoryId: a.id })).toThrow()
  const first = db.createNote({ content: '  行一\n  行二', categoryId: a.id })
  const second = db.createNote({ content: '二', categoryId: a.id })
  db.reorderNotes([first.id, second.id])
  expect(db.getNotes(a.id)[0].content).toBe('  行一\n  行二')
  db.updateNote({ id: second.id, is_pinned: true, content: '100%' })
  expect(db.getNotes(a.id)[0].id).toBe(second.id)
  expect(() => db.reorderNotes([first.id, second.id])).toThrow()
  expect(() => db.moveNoteToCategory(second.id, todo.id)).toThrow()
  db.moveNoteToCategory(second.id, b.id)
  const snapshot = db.getNotes(b.id)
  expect(db.searchNotes({ query: '%', categoryId: null, limit: 24 })).toEqual(snapshot)
  db.deleteNote(second.id)
  expect(db.getNotes(b.id)).toEqual([])
  db.restoreDeletedNote(second.id)
  expect(db.getNotes(b.id)).toEqual(snapshot)
  db.deleteCategory(b.id)
  expect(db.getNotes(b.id)).toEqual([])
})
it('便签备份覆盖和合并隔离同名分类并兼容旧版', () => {
  const old = JSON.parse(JSON.stringify(buildBackupEnvelope(db.exportAllData(), '1')))
  delete old.data.notes
  delete old.data.categories[0].kind
  expect(parseBackupImportPayload(old)).toMatchObject({ notes: [], categories: [{ kind: 'todo' }] })
  const c = db.createCategory('工作', 'note')
  db.createNote({ content: '记录', categoryId: c.id })
  const data = backup()
  reset()
  expect(db.importAllData(data).notes).toBe(1)
  expect(backup()).toEqual(data)
  reset()
  db.createCategory('其他')
  expect(db.mergeImportData(data).notes).toBe(1)
  expect(db.mergeImportData(data).notes).toBe(0)
  expect(db.getCategoryById(backup().notes[0].category_id)?.kind).toBe('note')
})

it('覆盖拒绝跨类型重名，合并对同名便签自动编号且不污染待办', () => {
  const c = db.createCategory('项目', 'note')
  db.createNote({ categoryId: c.id, content: '资料' })
  const data = backup()
  const conflict = {
    ...data,
    categories: [...data.categories, { ...c, id: 99, kind: 'todo' as const, name: ' 项目 ' }]
  }
  expect(() => db.importAllData(conflict)).toThrow(/duplicate name/)
  expect(backup()).toEqual(data)
  reset()
  const todo = db.createCategory('项目')
  db.createCategory('项目（便签）')
  db.createCategory('项目（便签） 2', 'note')
  expect(db.mergeImportData(data).notes).toBe(1)
  const [n] = backup().notes
  expect(db.getCategoryById(n.category_id)).toMatchObject({ name: '项目（便签） 3', kind: 'note' })
  expect(db.getNotes(todo.id)).toEqual([])
})
it('归档原分类被同名便签占用时恢复到独立待办分类', () => {
  const c = db.createCategory('项目')
  const task = create(c.id)
  db.setTaskCompleted(task.id, true)
  db.archiveTask(task.id)
  db.deleteCategory(c.id)
  db.createCategory('项目', 'note')
  expect(db.restoreArchivedTasks([task.id])).toBe(1)
  expect(db.getCategoryById(db.getTaskById(task.id)!.category_id)).toMatchObject({
    name: '项目（待办）',
    kind: 'todo'
  })
})
it('旧版同名便签分类升级保留编号和便签', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lf-name-'))
  try {
    const file = join(dir, 'legacy.db')
    db.closeDatabase()
    db.initDatabaseAtPath(file)
    const c = db.createCategory('记录', 'note')
    const note = db.createNote({ categoryId: c.id, content: '原文' })
    db.createCategory('工作')
    db.closeDatabase()
    const legacy = new Database(file)
    legacy.prepare('UPDATE categories SET name=? WHERE id=?').run('工作', c.id)
    legacy.pragma('user_version = 15')
    legacy.close()
    db.initDatabaseAtPath(file)
    expect(db.getCategoryById(c.id)?.name).toBe('工作（便签）')
    expect(db.getNotes(c.id)).toEqual([note])
  } finally {
    db.closeDatabase()
    rmSync(dir, { recursive: true, force: true })
  }
})
