import { parseNoteContent, parseCategoryKind } from '../../shared/contracts/entities'
import Database from 'better-sqlite3'
import path from 'path'
import {
  LEGACY_SYSTEM_CATEGORY_NAME,
  SYSTEM_CATEGORY_NAME,
  SYSTEM_CATEGORY_ORDER_INDEX
} from '../../shared/constants/category'
import { DEFAULT_TASK_PRIORITY } from '../../shared/constants/task'
import type { SearchTasksRequest } from '../../shared/contracts/db'
import type {
  BackupArchivedTaskRecord,
  BackupCategoryRecord,
  BackupDataPayload,
  BackupImportSummary,
  BackupTaskRecord
} from '../../shared/types/backup'
import type {
  CategoryKind,
  Note,
  NoteCreateInput,
  NoteUpdate,
  ArchivedTaskGroup,
  TaskCreateInput,
  TaskDuePrecision,
  TaskDueState,
  TaskPriority,
  TaskUpdate
} from '../../shared/types/models'

const RECOVERED_INBOX_NAME = '旧暂存区'

let db: Database.Database | null = null
let deletedNote: Note | undefined
let lastDeletedTasks: Task[] = []
let stmts: Record<string, Database.Statement> | null = null

interface Migration {
  version: number
  description: string
  up: string | ((database: Database.Database) => void)
}

const migrations: Migration[] = [
  {
    version: 1,
    description: 'create categories table',
    up: `
      CREATE TABLE IF NOT EXISTS categories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        order_index INTEGER DEFAULT 0,
        created_at INTEGER DEFAULT (strftime('%s', 'now'))
      )
    `
  },
  {
    version: 2,
    description: 'create tasks table',
    up: `
      CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        content TEXT NOT NULL,
        description TEXT,
        is_completed INTEGER DEFAULT 0,
        category_id INTEGER NOT NULL,
        order_index INTEGER DEFAULT 0,
        created_at INTEGER DEFAULT (strftime('%s', 'now')),
        parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
        due_at INTEGER,
        due_precision TEXT,
        priority TEXT NOT NULL DEFAULT '${DEFAULT_TASK_PRIORITY}',
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
      )
    `
  },
  {
    version: 3,
    description: 'backfill parent_id column for legacy tasks table',
    up: `ALTER TABLE tasks ADD COLUMN parent_id INTEGER REFERENCES tasks(id) ON DELETE CASCADE`
  },
  {
    version: 4,
    description: 'add task indexes',
    up: [
      'CREATE INDEX IF NOT EXISTS idx_tasks_category_parent ON tasks(category_id, parent_id)',
      'CREATE INDEX IF NOT EXISTS idx_tasks_parent_completed ON tasks(parent_id, is_completed)'
    ].join(';')
  },
  {
    version: 5,
    description: 'add due_at column to tasks',
    up: `ALTER TABLE tasks ADD COLUMN due_at INTEGER`
  },
  {
    version: 6,
    description: 'add due_precision column to tasks',
    up: `ALTER TABLE tasks ADD COLUMN due_precision TEXT`
  },
  {
    version: 7,
    description: 'add priority column to tasks',
    up: `ALTER TABLE tasks ADD COLUMN priority TEXT NOT NULL DEFAULT '${DEFAULT_TASK_PRIORITY}'`
  },
  {
    version: 8,
    description: 'add is_system column to categories',
    up: `ALTER TABLE categories ADD COLUMN is_system INTEGER NOT NULL DEFAULT 0`
  },
  {
    version: 9,
    description: 'ensure system inbox category exists',
    up: `
      UPDATE categories SET order_index = order_index + 1;

      INSERT INTO categories (name, order_index, is_system)
      SELECT '${SYSTEM_CATEGORY_NAME}', ${SYSTEM_CATEGORY_ORDER_INDEX}, 1
      WHERE NOT EXISTS (
        SELECT 1 FROM categories WHERE TRIM(name) = '${SYSTEM_CATEGORY_NAME}'
      );

      UPDATE categories
      SET is_system = CASE
        WHEN id = (
          SELECT id
          FROM categories
          WHERE TRIM(name) = '${SYSTEM_CATEGORY_NAME}'
          ORDER BY order_index ASC, id ASC
          LIMIT 1
        ) THEN 1
        ELSE 0
      END;

      UPDATE categories
      SET order_index = ${SYSTEM_CATEGORY_ORDER_INDEX}
      WHERE is_system = 1;
    `
  },
  {
    version: 10,
    description: 'add task archive schema',
    up: `
      ALTER TABLE tasks ADD COLUMN completed_at INTEGER;
      ALTER TABLE tasks ADD COLUMN last_restored_at INTEGER;

      CREATE INDEX IF NOT EXISTS idx_tasks_completed_archive ON tasks(is_completed, parent_id, completed_at, last_restored_at);

      CREATE TABLE IF NOT EXISTS archived_tasks (
        id INTEGER PRIMARY KEY,
        content TEXT NOT NULL,
        description TEXT,
        is_completed INTEGER NOT NULL DEFAULT 1,
        category_id INTEGER NOT NULL,
        order_index INTEGER DEFAULT 0,
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        last_restored_at INTEGER,
        archived_at INTEGER NOT NULL,
        archived_category_name TEXT,
        parent_id INTEGER,
        due_at INTEGER,
        due_precision TEXT,
        priority TEXT NOT NULL DEFAULT '${DEFAULT_TASK_PRIORITY}'
      );

      CREATE INDEX IF NOT EXISTS idx_archived_tasks_parent ON archived_tasks(parent_id);
      CREATE INDEX IF NOT EXISTS idx_archived_tasks_archived_at ON archived_tasks(archived_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_archived_tasks_category ON archived_tasks(category_id);
    `
  },
  {
    version: 11,
    description: 'rename system category to inbox',
    up: `
      UPDATE categories
      SET name = '${SYSTEM_CATEGORY_NAME}'
      WHERE
        is_system = 1
        AND LOWER(TRIM(name)) = LOWER('${LEGACY_SYSTEM_CATEGORY_NAME}')
        AND NOT EXISTS (
          SELECT 1
          FROM categories AS conflict
          WHERE
            conflict.is_system = 0
            AND LOWER(TRIM(conflict.name)) = LOWER('${SYSTEM_CATEGORY_NAME}')
        );

      UPDATE categories
      SET order_index = ${SYSTEM_CATEGORY_ORDER_INDEX}
      WHERE is_system = 1;
    `
  },
  {
    version: 12,
    description: 'rename system category to staging area',
    up: `
      UPDATE categories
      SET name = '${SYSTEM_CATEGORY_NAME}'
      WHERE
        is_system = 1
        AND LOWER(TRIM(name)) = LOWER('收件箱')
        AND NOT EXISTS (
          SELECT 1
          FROM categories AS conflict
          WHERE
            conflict.is_system = 0
            AND LOWER(TRIM(conflict.name)) = LOWER('${SYSTEM_CATEGORY_NAME}')
        );

      UPDATE categories
      SET order_index = ${SYSTEM_CATEGORY_ORDER_INDEX}
      WHERE is_system = 1;
    `
  },
  {
    version: 13,
    description: 'add task description columns',
    up: `
      ALTER TABLE tasks ADD COLUMN description TEXT;
      ALTER TABLE archived_tasks ADD COLUMN description TEXT;
    `
  },
  {
    version: 14,
    description: '修复旧任务中不完整的截止日期',
    up: ['tasks', 'archived_tasks']
      .map(
        (table) => `
          UPDATE ${table}
          SET due_precision = CASE WHEN due_at IS NULL THEN NULL ELSE 'datetime' END
          WHERE (due_at IS NULL) != (due_precision IS NULL)
        `
      )
      .join(';')
  },
  {
    version: 15,
    description: '分类类型与纯文本便签',
    up: `
 ALTER TABLE categories ADD COLUMN kind TEXT NOT NULL DEFAULT 'todo' CHECK(kind IN ('todo','note'));
 CREATE TABLE IF NOT EXISTS notes (
 id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL,
 category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
 is_pinned INTEGER NOT NULL DEFAULT 0, order_index INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
 updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')));
 CREATE INDEX IF NOT EXISTS idx_notes_category_order ON notes(category_id,is_pinned DESC,order_index DESC,id DESC);`
  },
  {
    version: 16,
    description: '统一分类名称并保留原分类归属',
    up(database) {
      const rows = database
        .prepare("SELECT id,name,kind FROM categories ORDER BY is_system DESC,kind='todo' DESC,id")
        .all() as Pick<Category, 'id' | 'name' | 'kind'>[]
      const occupied = new Set(rows.map((c) => normalizeCategoryName(c.name)))
      const seen = new Set<string>()
      const rename = database.prepare('UPDATE categories SET name=? WHERE id=?')
      for (const row of rows) {
        const key = normalizeCategoryName(row.name)
        if (seen.has(key)) {
          const name = uniqueCategoryName(row.name, row.kind, occupied)
          rename.run(name, row.id)
          occupied.add(normalizeCategoryName(name))
        }
        seen.add(key)
      }
    }
  }
]

function getDb(): Database.Database {
  if (!db) {
    throw new Error('database is not initialized')
  }

  return db
}

function getStmts() {
  if (!stmts) {
    throw new Error('database statements are not initialized')
  }

  return stmts
}

function runMigrations(database: Database.Database): void {
  const currentVersion = (database.pragma('user_version') as { user_version: number }[])[0]
    .user_version
  const pending = migrations.filter((migration) => migration.version > currentVersion)

  for (const migration of pending) {
    database.transaction(() => {
      if (typeof migration.up === 'function') migration.up(database)
      else {
        const statements = migration.up
          .split(';')
          .map((statement) => statement.trim())
          .filter(Boolean)

        for (const statement of statements) {
          try {
            database.exec(statement)
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error)
            if (!message.includes('duplicate column name')) {
              throw error
            }
          }
        }
      }
      database.pragma(`user_version = ${migration.version}`)
      console.log(`[DB migration] v${migration.version}: ${migration.description}`)
    })()
  }
}

export function initDatabase(): void {
  const dbPath = path.join(process.cwd(), 'lite-todo.db')

  initDatabaseAtPath(dbPath)
}

export function initDatabaseAtPath(dbPath: string): void {
  db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.pragma('journal_mode = WAL')

  runMigrations(db)

  stmts = {
    getAllCategories: db.prepare('SELECT * FROM categories ORDER BY order_index, id'),
    getCategoryById: db.prepare('SELECT * FROM categories WHERE id = ?'),
    getSystemCategory: db.prepare(
      'SELECT * FROM categories WHERE is_system = 1 ORDER BY id LIMIT 1'
    ),
    createCategory: db.prepare(`
      INSERT INTO categories (name, order_index, is_system,kind)
      VALUES (?, COALESCE((SELECT MAX(order_index) + 1 FROM categories), 1), 0,?)
    `),
    insertCategorySnapshot: db.prepare(`
      INSERT INTO categories (id, name, order_index, created_at, is_system,kind)
      VALUES (?, ?, ?, ?, ?,?)
    `),
    updateCategory: db.prepare('UPDATE categories SET name = ? WHERE id = ?'),
    deleteCategory: db.prepare('DELETE FROM categories WHERE id = ?'),
    clearCategories: db.prepare('DELETE FROM categories'),
    updateCategoryOrderIndex: db.prepare(
      'UPDATE categories SET order_index = ? WHERE id = ? AND is_system = 0'
    ),
    getTasksByCategory: db.prepare(`
      SELECT
        t.*,
        COUNT(s.id) AS subtask_total,
        SUM(CASE WHEN s.is_completed = 1 THEN 1 ELSE 0 END) AS subtask_done
      FROM tasks t
      LEFT JOIN tasks s ON s.parent_id = t.id
      WHERE t.category_id = ? AND t.parent_id IS NULL
      GROUP BY t.id
      ORDER BY t.order_index DESC, t.id DESC
    `),
    getAllRootTasks: db.prepare(`
      SELECT
        t.*,
        COUNT(s.id) AS subtask_total,
        SUM(CASE WHEN s.is_completed = 1 THEN 1 ELSE 0 END) AS subtask_done
      FROM tasks t
      LEFT JOIN tasks s ON s.parent_id = t.id
      WHERE t.parent_id IS NULL
      GROUP BY t.id
      ORDER BY t.created_at DESC, t.id DESC
    `),
    getSubTasks: db.prepare(
      'SELECT * FROM tasks WHERE parent_id = ? ORDER BY order_index ASC, id ASC'
    ),
    getTaskById: db.prepare(`
      SELECT
        t.*,
        COUNT(s.id) AS subtask_total,
        SUM(CASE WHEN s.is_completed = 1 THEN 1 ELSE 0 END) AS subtask_done
      FROM tasks t
      LEFT JOIN tasks s ON s.parent_id = t.id
      WHERE t.id = ?
      GROUP BY t.id
    `),
    getTaskRowById: db.prepare('SELECT * FROM tasks WHERE id = ?'),
    getTaskTreeRows: db.prepare(`
      SELECT * FROM tasks
      WHERE id = ? OR parent_id = ?
      ORDER BY CASE WHEN parent_id IS NULL THEN 0 ELSE 1 END ASC, order_index ASC, id ASC
    `),
    createTask: db.prepare(`
      INSERT INTO tasks (content, category_id, order_index, due_at, due_precision, priority)
      VALUES (
        ?,
        ?,
        COALESCE(
          (SELECT MAX(order_index) + 1 FROM tasks WHERE category_id = ? AND parent_id IS NULL),
          1
        ),
        ?,
        ?,
        ?
      )
    `),
    createSubTask: db.prepare(`
      INSERT INTO tasks (content, category_id, parent_id, order_index)
      VALUES (
        ?,
        (SELECT category_id FROM tasks WHERE id = ?),
        ?,
        COALESCE((SELECT MAX(order_index) + 1 FROM tasks WHERE parent_id = ?), 0)
      )
    `),
    updateContent: db.prepare('UPDATE tasks SET content = ? WHERE id = ?'),
    updateDescription: db.prepare('UPDATE tasks SET description = ? WHERE id = ?'),
    updateCompleted: db.prepare(`
      UPDATE tasks
      SET
        is_completed = ?,
        completed_at = CASE WHEN ? = 1 THEN CAST(strftime('%s', 'now') AS INTEGER) ELSE NULL END,
        last_restored_at = NULL
      WHERE id = ?
    `),
    updateOrderIndex: db.prepare('UPDATE tasks SET order_index = ? WHERE id = ?'),
    updateDueAt: db.prepare('UPDATE tasks SET due_at = ? WHERE id = ?'),
    updateDuePrecision: db.prepare('UPDATE tasks SET due_precision = ? WHERE id = ?'),
    updatePriority: db.prepare('UPDATE tasks SET priority = ? WHERE id = ?'),
    getNextRootOrderIndexByCategory: db.prepare(`
      SELECT COALESCE(MAX(order_index), 0) + 1 AS order_index
      FROM tasks
      WHERE category_id = ? AND parent_id IS NULL
    `),
    moveRootTaskToCategory: db.prepare(`
      UPDATE tasks
      SET category_id = ?, order_index = ?
      WHERE id = ?
    `),
    moveSubTasksToCategory: db.prepare('UPDATE tasks SET category_id = ? WHERE parent_id = ?'),
    deleteTask: db.prepare('DELETE FROM tasks WHERE id = ?'),
    clearTasks: db.prepare('DELETE FROM tasks'),
    batchCompleteSubTasks: db.prepare(`
      UPDATE tasks
      SET
        is_completed = 1,
        completed_at = CAST(strftime('%s', 'now') AS INTEGER),
        last_restored_at = NULL
      WHERE parent_id = ? AND is_completed = 0
    `),
    getPendingTaskCounts: db.prepare(`
      SELECT category_id, COUNT(*) AS count
      FROM tasks
      WHERE is_completed = 0 AND parent_id IS NULL
      GROUP BY category_id
    `),
    getDueReminderTasks: db.prepare(`
      SELECT
        t.id,
        t.content,
        t.category_id,
        c.name AS category_name,
        t.due_at,
        t.due_precision
      FROM tasks t
      INNER JOIN categories c ON c.id = t.category_id
      WHERE
        t.parent_id IS NULL
        AND t.is_completed = 0
        AND t.due_at IS NOT NULL
        AND t.due_precision IS NOT NULL
      ORDER BY t.due_at ASC, t.id ASC
    `),
    insertArchivedTask: db.prepare(`
      INSERT INTO archived_tasks (
        id,
        content,
        description,
        is_completed,
        category_id,
        order_index,
        created_at,
        completed_at,
        last_restored_at,
        archived_at,
        archived_category_name,
        parent_id,
        due_at,
        due_precision,
        priority
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    insertTaskSnapshot: db.prepare(`
      INSERT INTO tasks (
        id,
        content,
        description,
        is_completed,
        category_id,
        order_index,
        created_at,
        completed_at,
        last_restored_at,
        parent_id,
        due_at,
        due_precision,
        priority
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    insertArchivedTaskSnapshot: db.prepare(`
      INSERT INTO archived_tasks (
        id,
        content,
        description,
        is_completed,
        category_id,
        order_index,
        created_at,
        completed_at,
        last_restored_at,
        archived_at,
        archived_category_name,
        parent_id,
        due_at,
        due_precision,
        priority
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    getArchivedRootTasks: db.prepare(`
      SELECT
        t.*,
        COUNT(s.id) AS subtask_total,
        SUM(CASE WHEN s.is_completed = 1 THEN 1 ELSE 0 END) AS subtask_done
      FROM archived_tasks t
      LEFT JOIN archived_tasks s ON s.parent_id = t.id
      WHERE t.parent_id IS NULL
      GROUP BY t.id
      ORDER BY t.archived_at DESC, t.completed_at DESC, t.id DESC
    `),
    getArchivedSubTasks: db.prepare(
      'SELECT * FROM archived_tasks WHERE parent_id = ? ORDER BY order_index ASC, id ASC'
    ),
    clearArchivedTasks: db.prepare('DELETE FROM archived_tasks'),
    getArchivedTaskRowById: db.prepare('SELECT * FROM archived_tasks WHERE id = ?'),
    getArchivedTaskTreeRows: db.prepare(`
      SELECT * FROM archived_tasks
      WHERE id = ? OR parent_id = ?
      ORDER BY CASE WHEN parent_id IS NULL THEN 0 ELSE 1 END ASC, order_index ASC, id ASC
    `),
    deleteArchivedTaskTree: db.prepare('DELETE FROM archived_tasks WHERE id = ? OR parent_id = ?'),
    insertRestoredTask: db.prepare(`
      INSERT INTO tasks (
        id,
        content,
        description,
        is_completed,
        category_id,
        order_index,
        created_at,
        completed_at,
        last_restored_at,
        parent_id,
        due_at,
        due_precision,
        priority
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
  }

  runTransaction(recoverLegacyTasks)
  console.log('database initialized:', dbPath)
}

export function backupDatabase(destinationPath: string): Promise<Database.BackupMetadata> {
  return getDb().backup(destinationPath)
}

export function runTransaction<T>(callback: () => T): T {
  return getDb().transaction(callback)()
}

export function closeDatabase(): void {
  if (db) {
    deletedNote = undefined
    lastDeletedTasks = []
    db.close()
    db = null
    stmts = null
  }
}

export interface Category {
  kind: CategoryKind
  id: number
  name: string
  is_system: boolean
  order_index: number
  created_at: number
}

export interface Task extends TaskDueState {
  id: number
  content: string
  description: string | null
  is_completed: boolean
  category_id: number
  order_index: number
  created_at: number
  completed_at: number | null
  last_restored_at: number | null
  parent_id: number | null
  priority: TaskPriority
  archived_at?: number | null
  archived_category_name?: string | null
  subtask_total: number
  subtask_done: number
  search_subtask_matches?: string[]
}

export interface DueReminderTask {
  id: number
  content: string
  category_id: number
  category_name: string
  due_at: number
  due_precision: TaskDuePrecision
}

function mapCategory(raw: Record<string, unknown>): Category {
  return {
    id: raw.id as number,
    kind: parseCategoryKind(raw.kind),
    name: raw.name as string,
    is_system: raw.is_system === 1 || raw.is_system === true,
    order_index: raw.order_index as number,
    created_at: raw.created_at as number
  }
}

function mapTask(raw: Record<string, unknown>): Task {
  return {
    id: raw.id as number,
    content: raw.content as string,
    description: typeof raw.description === 'string' ? raw.description : null,
    is_completed: raw.is_completed === 1 || raw.is_completed === true,
    category_id: raw.category_id as number,
    order_index: raw.order_index as number,
    created_at: raw.created_at as number,
    completed_at: typeof raw.completed_at === 'number' ? raw.completed_at : null,
    last_restored_at: typeof raw.last_restored_at === 'number' ? raw.last_restored_at : null,
    parent_id: typeof raw.parent_id === 'number' ? raw.parent_id : null,
    due_at: typeof raw.due_at === 'number' ? raw.due_at : null,
    due_precision: (raw.due_precision as TaskDuePrecision | null | undefined) ?? null,
    priority: (raw.priority as TaskPriority | null | undefined) ?? DEFAULT_TASK_PRIORITY,
    archived_at: typeof raw.archived_at === 'number' ? raw.archived_at : null,
    archived_category_name:
      typeof raw.archived_category_name === 'string' ? raw.archived_category_name : null,
    subtask_total: typeof raw.subtask_total === 'number' ? raw.subtask_total : 0,
    subtask_done: typeof raw.subtask_done === 'number' ? raw.subtask_done : 0,
    search_subtask_matches: Array.isArray(raw.search_subtask_matches)
      ? raw.search_subtask_matches.filter((item): item is string => typeof item === 'string')
      : undefined
  }
}

function normalizeCategoryName(name: string): string {
  return name.trim().toLocaleLowerCase()
}

function assertUniqueIds<T extends { id: number }>(records: T[], label: string): void {
  const seenIds = new Set<number>()

  for (const record of records) {
    if (seenIds.has(record.id)) {
      throw new Error(`${label} contains duplicate id ${record.id}`)
    }

    seenIds.add(record.id)
  }
}

function uniqueCategoryName(name: string, kind: CategoryKind, occupied: Set<string>): string {
  const label = kind === 'note' ? '（便签）' : '（待办）'
  for (let i = 1; ; i++) {
    const suffix = i === 1 ? label : label + ' ' + i
    const stem = name
      .trim()
      .slice(0, 64 - suffix.length)
      .replace(/[\uD800-\uDBFF]$/, '')
      .trimEnd()
    const candidate = stem + suffix
    if (!occupied.has(normalizeCategoryName(candidate))) return candidate
  }
}

function normalizeImportedCategories(
  categories: BackupCategoryRecord[],
  merge: boolean
): BackupCategoryRecord[] {
  const sourceCategories = categories.map((category) => ({
    ...category,
    kind: parseCategoryKind(category.kind),
    name: category.name.trim()
  }))
  assertUniqueIds(sourceCategories, 'categories')

  const systemCategoryName = normalizeCategoryName(SYSTEM_CATEGORY_NAME)
  let systemCategoryIndex = sourceCategories.findIndex(
    (category) =>
      category.kind === 'todo' && normalizeCategoryName(category.name) === systemCategoryName
  )

  if (systemCategoryIndex === -1) {
    systemCategoryIndex = sourceCategories.findIndex(
      (category) => category.kind === 'todo' && category.is_system
    )
  }

  const normalized = sourceCategories.map((category) => ({
    ...category,
    is_system: false
  }))

  if (systemCategoryIndex === -1) {
    const nextId = Math.max(0, ...normalized.map((category) => category.id)) + 1
    normalized.push({
      kind: 'todo',
      id: nextId,
      name: SYSTEM_CATEGORY_NAME,
      is_system: true,
      order_index: SYSTEM_CATEGORY_ORDER_INDEX,
      created_at: Math.floor(Date.now() / 1000)
    })
    systemCategoryIndex = normalized.length - 1
  }

  normalized[systemCategoryIndex] = {
    ...normalized[systemCategoryIndex],
    name: SYSTEM_CATEGORY_NAME,
    is_system: true
  }

  const systemCategory = normalized[systemCategoryIndex]
  const otherCategories = normalized
    .filter((_, index) => index !== systemCategoryIndex)
    .sort((left, right) => left.order_index - right.order_index || left.id - right.id)
    .map((category, index) => ({
      ...category,
      is_system: false,
      order_index: index + 1
    }))

  const result = [
    {
      ...systemCategory,
      order_index: SYSTEM_CATEGORY_ORDER_INDEX
    },
    ...otherCategories
  ]
  const seenNames = new Set<string>()

  for (const category of result) {
    const normalizedName = (merge ? category.kind + ':' : '') + normalizeCategoryName(category.name)

    if (seenNames.has(normalizedName)) {
      throw new Error(`categories contains duplicate name "${category.name}"`)
    }

    seenNames.add(normalizedName)
  }

  return result
}

function assertTaskRelations<T extends BackupTaskRecord | BackupArchivedTaskRecord>(
  records: T[],
  categoryIds: Set<number>,
  label: 'tasks' | 'archivedTasks'
): void {
  assertUniqueIds(records, label)
  const recordsById = new Map(records.map((record) => [record.id, record]))

  for (const record of records) {
    if (label === 'tasks' && !categoryIds.has(record.category_id)) {
      throw new Error(
        `${label} contains task ${record.id} with unknown category ${record.category_id}`
      )
    }

    if (record.parent_id === null) {
      continue
    }

    if (record.parent_id === record.id) {
      throw new Error(`${label} contains task ${record.id} referencing itself as parent`)
    }

    const parent = recordsById.get(record.parent_id)
    if (!parent) {
      throw new Error(`${label} contains task ${record.id} with missing parent ${record.parent_id}`)
    }

    if (parent.parent_id !== null) {
      throw new Error(`${label} contains nested subtask ${record.id}`)
    }

    if (parent.category_id !== record.category_id) {
      throw new Error(
        `${label} contains task ${record.id} with parent/category mismatch (${record.parent_id})`
      )
    }
  }
}

function assertNoConflictingTaskIds(
  tasks: BackupTaskRecord[],
  archivedTasks: BackupArchivedTaskRecord[]
): void {
  const activeTaskIds = new Set(tasks.map((task) => task.id))

  for (const archivedTask of archivedTasks) {
    if (activeTaskIds.has(archivedTask.id)) {
      throw new Error(`tasks and archivedTasks contain conflicting id ${archivedTask.id}`)
    }
  }
}

function sortTaskSnapshotsForMerge(records: BackupTaskRecord[]): BackupTaskRecord[] {
  const rootTasks = records
    .filter((record) => record.parent_id === null)
    .sort((left, right) => right.order_index - left.order_index || right.id - left.id)
  const subTasks = records
    .filter((record) => record.parent_id !== null)
    .sort(
      (left, right) =>
        (left.parent_id ?? 0) - (right.parent_id ?? 0) ||
        left.order_index - right.order_index ||
        left.id - right.id
    )

  return [...rootTasks, ...subTasks]
}

function sortTaskSnapshots<T extends BackupTaskRecord | BackupArchivedTaskRecord>(
  records: T[]
): T[] {
  const rootTasks = records
    .filter((record) => record.parent_id === null)
    .sort(
      (left, right) =>
        left.category_id - right.category_id ||
        left.order_index - right.order_index ||
        left.id - right.id
    )
  const subTasks = records
    .filter((record) => record.parent_id !== null)
    .sort(
      (left, right) =>
        (left.parent_id ?? 0) - (right.parent_id ?? 0) ||
        left.order_index - right.order_index ||
        left.id - right.id
    )

  return [...rootTasks, ...subTasks]
}

function insertTaskSnapshot(task: BackupTaskRecord): void {
  getStmts().insertTaskSnapshot.run(
    task.id,
    task.content,
    task.description,
    task.is_completed ? 1 : 0,
    task.category_id,
    task.order_index,
    task.created_at,
    task.completed_at,
    task.last_restored_at,
    task.parent_id,
    task.due_at,
    task.due_precision,
    task.priority
  )
}

function insertArchivedTaskSnapshot(task: BackupArchivedTaskRecord): void {
  getStmts().insertArchivedTaskSnapshot.run(
    task.id,
    task.content,
    task.description,
    task.is_completed ? 1 : 0,
    task.category_id,
    task.order_index,
    task.created_at,
    task.completed_at,
    task.last_restored_at,
    task.archived_at,
    task.archived_category_name,
    task.parent_id,
    task.due_at,
    task.due_precision,
    task.priority
  )
}

function resolveMergedCategoryIds(
  categories: BackupCategoryRecord[],
  tasks: BackupTaskRecord[]
): {
  categoryIdMap: Map<number, number>
  createdCount: number
} {
  const systemCategory = getSystemCategory()
  if (!systemCategory) {
    throw new Error('System category is missing')
  }

  const existingByName = new Map(getAllCategories().map((c) => [normalizeCategoryName(c.name), c]))
  const occupied = new Set([
    ...existingByName.keys(),
    ...categories.map((c) => normalizeCategoryName(c.name))
  ])
  const categoryIdMap = new Map<number, number>()
  let createdCount = 0

  for (const category of categories) {
    if (category.is_system && !tasks.some((task) => task.category_id === category.id)) {
      categoryIdMap.set(category.id, systemCategory.id)
      continue
    }

    const name = category.is_system ? RECOVERED_INBOX_NAME : category.name
    const normalizedName = normalizeCategoryName(name)
    const matchedCategory = existingByName.get(normalizedName)
    if (matchedCategory?.kind === category.kind && !matchedCategory.is_system) {
      categoryIdMap.set(category.id, matchedCategory.id)
      continue
    }

    const targetName = matchedCategory ? uniqueCategoryName(name, category.kind, occupied) : name
    const createdCategory = createCategory(targetName, category.kind)
    const key = normalizeCategoryName(targetName)
    existingByName.set(key, createdCategory)
    occupied.add(key)
    categoryIdMap.set(category.id, createdCategory.id)
    createdCount += 1
  }

  return {
    categoryIdMap,
    createdCount
  }
}

function getNextMergedTaskId(): number {
  const activeMaxRow = getDb()
    .prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM tasks')
    .get() as Record<string, unknown>
  const archivedMaxRow = getDb()
    .prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM archived_tasks')
    .get() as Record<string, unknown>

  return Math.max(activeMaxRow.max_id as number, archivedMaxRow.max_id as number) + 1
}

function createMergedRootOrderIndexAllocator(
  tasks: BackupTaskRecord[],
  categoryIdMap: Map<number, number>
) {
  const remaining = new Map<number, number>()
  for (const task of tasks) {
    if (task.parent_id !== null) continue
    const categoryId = categoryIdMap.get(task.category_id)!
    remaining.set(categoryId, (remaining.get(categoryId) ?? 0) + 1)
  }

  // 根任务按降序展示，先给原列表末尾留出导入记录的位置。
  const shift = getDb().prepare(
    'UPDATE tasks SET order_index = order_index + ? WHERE category_id = ? AND parent_id IS NULL'
  )
  for (const [categoryId, count] of remaining) {
    shift.run(count, categoryId)
  }

  return (categoryId: number) => {
    const index = remaining.get(categoryId)! - 1
    remaining.set(categoryId, index)
    return index
  }
}

function syncTaskAutoincrementSequence(nextTaskId: number): void {
  const currentTaskMaxRow = getDb()
    .prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM tasks')
    .get() as Record<string, unknown>
  const currentTaskMaxId = currentTaskMaxRow.max_id as number
  const targetMaxId = nextTaskId - 1

  if (targetMaxId <= currentTaskMaxId) {
    return
  }

  const systemCategory = getSystemCategory()
  if (!systemCategory) {
    throw new Error('System category is missing')
  }

  insertTaskSnapshot({
    id: targetMaxId,
    content: '__lf_todo_sequence__',
    description: null,
    is_completed: false,
    category_id: systemCategory.id,
    order_index: 0,
    created_at: 0,
    completed_at: null,
    last_restored_at: null,
    parent_id: null,
    due_at: null,
    due_precision: null,
    priority: DEFAULT_TASK_PRIORITY
  })
  getStmts().deleteTask.run(targetMaxId)
}

function getSystemCategory(): Category | undefined {
  const raw = getStmts().getSystemCategory.get() as Record<string, unknown> | undefined
  return raw ? mapCategory(raw) : undefined
}

function ensureCategoryMutable(id: number): Category {
  const category = getCategoryById(id)

  if (!category) {
    throw new Error(`Category ${id} does not exist`)
  }

  if (category.is_system) {
    throw new Error('System category cannot be modified')
  }

  return category
}

function assertCategoryNameAllowed(
  name: string,
  kind: CategoryKind,
  currentCategoryId?: number
): void {
  parseCategoryKind(kind)
  const key = normalizeCategoryName(name)
  if (!key) throw new Error('分类名称不能为空')
  if (key === normalizeCategoryName(SYSTEM_CATEGORY_NAME))
    throw new Error('「暂存区」为系统保留分类名，请换一个名称')
  const duplicated = getAllCategories().find(
    (c) => c.id !== currentCategoryId && normalizeCategoryName(c.name) === key
  )
  if (duplicated)
    throw new Error(
      `已存在同名的${duplicated.kind === 'note' ? '便签' : '待办'}分类「${name.trim()}」`
    )
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&')
}

function getCategoryNameSnapshot(categoryId: number): string | null {
  return getCategoryById(categoryId)?.name ?? '未知分类'
}

function mapRows(rows: Record<string, unknown>[]): Task[] {
  return rows.map(mapTask)
}

function getTaskRows(parentId: number): Record<string, unknown>[] {
  return getStmts().getTaskTreeRows.all(parentId, parentId) as Record<string, unknown>[]
}

function getArchivedTaskRows(parentId: number): Record<string, unknown>[] {
  return getStmts().getArchivedTaskTreeRows.all(parentId, parentId) as Record<string, unknown>[]
}

function archiveTaskTree(parentId: number, archivedAt: number): void {
  const rows = getTaskRows(parentId)
  if (rows.length === 0) {
    return
  }

  const parentRow = rows.find((row) => row.parent_id === null)
  if (!parentRow) {
    throw new Error(`Task ${parentId} is not a root task`)
  }

  const archivedCategoryName = getCategoryNameSnapshot(parentRow.category_id as number)

  for (const row of rows) {
    getStmts().insertArchivedTask.run(
      row.id,
      row.content,
      row.description ?? null,
      row.is_completed,
      row.category_id,
      row.order_index,
      row.created_at,
      row.completed_at ?? null,
      row.last_restored_at ?? null,
      archivedAt,
      archivedCategoryName,
      row.parent_id ?? null,
      row.due_at ?? null,
      row.due_precision ?? null,
      row.priority ?? DEFAULT_TASK_PRIORITY
    )
  }

  getStmts().deleteTask.run(parentId)
}

function assertTaskTreeArchivable(parentId: number): void {
  const rows = getTaskRows(parentId)
  if (rows.length === 0) {
    throw new Error(`Task ${parentId} does not exist`)
  }

  const parentRow = rows.find((row) => row.parent_id === null)
  if (!parentRow) {
    throw new Error(`Task ${parentId} is not a root task`)
  }

  const parentCompleted = parentRow.is_completed === 1 || parentRow.is_completed === true
  if (!parentCompleted) {
    throw new Error(`Task ${parentId} is not completed`)
  }

  const hasIncompleteSubTask = rows.some(
    (row) => row.parent_id !== null && !(row.is_completed === 1 || row.is_completed === true)
  )
  if (hasIncompleteSubTask) {
    throw new Error(`Task ${parentId} has incomplete subtasks`)
  }
}

function isValidRestorableCategoryName(name: string | null | undefined): name is string {
  if (!name) {
    return false
  }

  const trimmed = name.trim()
  if (!trimmed || trimmed.length > 64) {
    return false
  }

  return true
}

function findOrCreateVisibleCategory(name: string): Category {
  const key = normalizeCategoryName(name)
  const categories = getAllCategories()
  const existing = categories.find((c) => normalizeCategoryName(c.name) === key)
  if (!existing) return createCategory(name)
  if (existing.kind === 'todo' && !existing.is_system) return existing
  return createCategory(
    uniqueCategoryName(name, 'todo', new Set(categories.map((c) => normalizeCategoryName(c.name))))
  )
}

function recoverLegacyTasks(): void {
  const system = getSystemCategory()
  if (
    !system ||
    !getDb().prepare('SELECT 1 FROM tasks WHERE category_id = ? LIMIT 1').get(system.id)
  ) {
    return
  }

  const target = findOrCreateVisibleCategory(RECOVERED_INBOX_NAME)
  getDb()
    .prepare('UPDATE tasks SET category_id = ? WHERE category_id = ?')
    .run(target.id, system.id)
}

function resolveRestoreCategoryId(row: Record<string, unknown>): number {
  const original = getCategoryById(row.category_id as number)
  if (original?.kind === 'todo' && !original.is_system) {
    return original.id
  }

  const name =
    typeof row.archived_category_name === 'string' ? row.archived_category_name.trim() : ''
  if (isValidRestorableCategoryName(name)) {
    return findOrCreateVisibleCategory(name).id
  }

  return findOrCreateVisibleCategory('恢复任务').id
}

function restoreArchivedTaskTree(parentId: number, restoredAt: number): void {
  const rows = getArchivedTaskRows(parentId)
  if (rows.length === 0) {
    return
  }

  const parentRow = rows.find((row) => row.parent_id === null)
  if (!parentRow) {
    throw new Error(`Archived task ${parentId} is not a root task`)
  }

  const targetCategoryId = resolveRestoreCategoryId(parentRow)

  for (const row of rows) {
    getStmts().insertRestoredTask.run(
      row.id,
      row.content,
      row.description ?? null,
      row.is_completed,
      targetCategoryId,
      row.order_index,
      row.created_at,
      row.completed_at ?? null,
      restoredAt,
      row.parent_id ?? null,
      row.due_at ?? null,
      row.due_precision ?? null,
      row.priority ?? DEFAULT_TASK_PRIORITY
    )
  }

  getStmts().deleteArchivedTaskTree.run(parentId, parentId)
}

export function getAllCategories(): Category[] {
  return (getStmts().getAllCategories.all() as Record<string, unknown>[]).map(mapCategory)
}

export function createCategory(name: string, kind: CategoryKind = 'todo'): Category {
  assertCategoryNameAllowed(name, kind)
  const info = getStmts().createCategory.run(name.trim(), kind)
  return getCategoryById(info.lastInsertRowid as number)!
}

export function getCategoryById(id: number): Category | undefined {
  const raw = getStmts().getCategoryById.get(id) as Record<string, unknown> | undefined
  return raw ? mapCategory(raw) : undefined
}

export function updateCategory(id: number, name: string): void {
  const category = ensureCategoryMutable(id)
  assertCategoryNameAllowed(name, category.kind, id)
  getStmts().updateCategory.run(name.trim(), id)
}

export function deleteCategory(id: number): void {
  ensureCategoryMutable(id)
  getStmts().deleteCategory.run(id)
}

export function getTasksByCategory(categoryId: number): Task[] {
  const rows = getStmts().getTasksByCategory.all(categoryId) as Record<string, unknown>[]
  return mapRows(rows)
}

export function getAllTasks(): Task[] {
  const rows = getStmts().getAllRootTasks.all() as Record<string, unknown>[]
  return mapRows(rows)
}

export function searchTasks(
  request: SearchTasksRequest,
  { customCategoriesOnly = false }: { customCategoriesOnly?: boolean } = {}
): Task[] {
  const normalizedQuery = request.query.trim().toLocaleLowerCase()
  if (!normalizedQuery) {
    return []
  }

  const escapedQuery = escapeLikePattern(normalizedQuery)
  const likePattern = `%${escapedQuery}%`
  const prefixPattern = `${escapedQuery}%`
  const categoryId = request.categoryId === null ? null : request.categoryId

  const sql = `
    SELECT
      t.*,
      COUNT(s.id) AS subtask_total,
      SUM(CASE WHEN s.is_completed = 1 THEN 1 ELSE 0 END) AS subtask_done
    FROM tasks t
    LEFT JOIN tasks s ON s.parent_id = t.id
    WHERE
      t.parent_id IS NULL
      AND (
        LOWER(t.content) LIKE @likePattern ESCAPE '\\'
        OR LOWER(COALESCE(t.description, '')) LIKE @likePattern ESCAPE '\\'
        OR EXISTS (
          SELECT 1
          FROM tasks matched_subtask
          WHERE
            matched_subtask.parent_id = t.id
            AND LOWER(matched_subtask.content) LIKE @likePattern ESCAPE '\\'
        )
      )
      ${categoryId === null ? '' : 'AND t.category_id = @categoryId'}
      ${customCategoriesOnly ? 'AND t.category_id IN (SELECT id FROM categories WHERE is_system = 0)' : ''}
    GROUP BY t.id
    ORDER BY
      CASE WHEN LOWER(TRIM(t.content)) = @exactQuery THEN 0 ELSE 1 END ASC,
      CASE WHEN LOWER(t.content) LIKE @prefixPattern ESCAPE '\\' THEN 0 ELSE 1 END ASC,
      CASE WHEN LOWER(TRIM(COALESCE(t.description, ''))) = @exactQuery THEN 0 ELSE 1 END ASC,
      CASE WHEN LOWER(COALESCE(t.description, '')) LIKE @prefixPattern ESCAPE '\\' THEN 0 ELSE 1 END ASC,
      CASE WHEN EXISTS (
        SELECT 1 FROM tasks exact_subtask
        WHERE exact_subtask.parent_id = t.id AND LOWER(TRIM(exact_subtask.content)) = @exactQuery
      ) THEN 0 ELSE 1 END ASC,
      CASE WHEN EXISTS (
        SELECT 1 FROM tasks prefix_subtask
        WHERE prefix_subtask.parent_id = t.id AND LOWER(prefix_subtask.content) LIKE @prefixPattern ESCAPE '\\'
      ) THEN 0 ELSE 1 END ASC,
      CASE WHEN t.is_completed = 0 THEN 0 ELSE 1 END ASC,
      CASE
        WHEN t.priority = 'high' THEN 0
        WHEN t.priority = 'medium' THEN 1
        ELSE 2
      END ASC,
      t.order_index DESC,
      t.created_at DESC,
      t.id DESC
    LIMIT @limit
  `

  const rows = getDb().prepare(sql).all({
    exactQuery: normalizedQuery,
    prefixPattern,
    likePattern,
    categoryId,
    limit: request.limit
  }) as Record<string, unknown>[]
  const subtaskMatchStatement = getDb().prepare(`
    SELECT content
    FROM tasks
    WHERE parent_id = @parentId AND LOWER(content) LIKE @likePattern ESCAPE '\\'
    ORDER BY order_index ASC, id ASC
    LIMIT 3
  `)
  const rowsWithSearchContext = rows.map((row) => ({
    ...row,
    search_subtask_matches: subtaskMatchStatement
      .all({ parentId: row.id, likePattern })
      .map((item) => (item as Record<string, unknown>).content)
      .filter((content): content is string => typeof content === 'string')
  }))

  return mapRows(rowsWithSearchContext)
}

export function getSubTasks(parentId: number): Task[] {
  return mapRows(getStmts().getSubTasks.all(parentId) as Record<string, unknown>[])
}

export function getArchivedTaskGroups(): ArchivedTaskGroup[] {
  const parents = getStmts().getArchivedRootTasks.all() as Record<string, unknown>[]

  return parents.map((parent) => ({
    task: mapTask(parent),
    subTasks: mapRows(getStmts().getArchivedSubTasks.all(parent.id) as Record<string, unknown>[])
  }))
}

export function getDueReminderTasks(): DueReminderTask[] {
  return (getStmts().getDueReminderTasks.all() as Record<string, unknown>[]).map((row) => ({
    id: row.id as number,
    content: row.content as string,
    category_id: row.category_id as number,
    category_name: row.category_name as string,
    due_at: row.due_at as number,
    due_precision: row.due_precision as TaskDuePrecision
  }))
}

export function createSubTask(content: string, parentId: number): Task {
  const info = getStmts().createSubTask.run(content, parentId, parentId, parentId)
  return getTaskById(info.lastInsertRowid as number)!
}

export function createTask(input: TaskCreateInput): Task {
  if (getCategoryById(input.categoryId)?.kind !== 'todo') throw new Error('待办只能添加到待办分类')
  if (getCategoryById(input.categoryId)?.is_system) {
    throw new Error('待办只支持自定义分类')
  }
  const info = getStmts().createTask.run(
    input.content,
    input.categoryId,
    input.categoryId,
    input.due_at,
    input.due_precision,
    input.priority
  )

  return getTaskById(info.lastInsertRowid as number)!
}

export function getTaskById(id: number): Task | undefined {
  const raw = getStmts().getTaskById.get(id) as Record<string, unknown> | undefined
  return raw ? mapTask(raw) : undefined
}

function getNextRootOrderIndex(categoryId: number): number {
  const row = getStmts().getNextRootOrderIndexByCategory.get(categoryId) as
    | Record<string, unknown>
    | undefined

  return typeof row?.order_index === 'number' ? row.order_index : 1
}

export function updateTask(id: number, updates: TaskUpdate): void {
  const s = getStmts()

  if (updates.content !== undefined) {
    s.updateContent.run(updates.content, id)
  }

  if (updates.description !== undefined) {
    s.updateDescription.run(updates.description, id)
  }

  if (updates.is_completed !== undefined) {
    s.updateCompleted.run(updates.is_completed ? 1 : 0, updates.is_completed ? 1 : 0, id)
  }

  if (updates.order_index !== undefined) {
    s.updateOrderIndex.run(updates.order_index, id)
  }

  if (updates.due_at !== undefined) {
    s.updateDueAt.run(updates.due_at, id)
  }

  if (updates.due_precision !== undefined) {
    s.updateDuePrecision.run(updates.due_precision, id)
  }

  if (updates.priority !== undefined) {
    s.updatePriority.run(updates.priority, id)
  }
}

export function moveTaskToCategory(id: number, targetCategoryId: number): void {
  const sourceTask = getStmts().getTaskRowById.get(id) as Record<string, unknown> | undefined
  if (!sourceTask) {
    throw new Error(`Task ${id} does not exist`)
  }

  if (typeof sourceTask.parent_id === 'number') {
    throw new Error(`Task ${id} is not a root task`)
  }

  if (ensureCategoryMutable(targetCategoryId).kind !== 'todo')
    throw new Error('待办只能移动到待办分类')

  const currentCategoryId = sourceTask.category_id as number
  if (currentCategoryId === targetCategoryId) {
    return
  }

  const nextOrderIndex = getNextRootOrderIndex(targetCategoryId)

  getDb().transaction(() => {
    getStmts().moveRootTaskToCategory.run(targetCategoryId, nextOrderIndex, id)
    getStmts().moveSubTasksToCategory.run(targetCategoryId, id)
  })()
}

export function deleteTask(id: number): void {
  // 撤销只保留最近一次删除。直接读取库中的完整记录，避免依赖展开状态和界面缓存。
  lastDeletedTasks = runTransaction(() => {
    const rows = mapRows(getTaskRows(id))
    if (rows[0]?.id !== id) throw new Error('待办已不存在')
    getStmts().deleteTask.run(id)
    return rows
  })
}

export function restoreDeletedTask(id: number): void {
  const root = lastDeletedTasks[0]
  if (root?.id !== id) throw new Error('删除记录已失效')

  runTransaction(() => {
    if (root.parent_id !== null && getTaskById(root.parent_id)?.category_id !== root.category_id) {
      throw new Error('父任务已移动或不存在')
    }
    for (const row of lastDeletedTasks) {
      insertTaskSnapshot(row)
    }
  })
  deletedNote = undefined
  lastDeletedTasks = []
}

export function toggleTaskComplete(id: number): void {
  const row = getStmts().getTaskRowById.get(id) as Record<string, unknown> | undefined
  if (!row) {
    return
  }

  setTaskCompleted(id, !(row.is_completed === 1 || row.is_completed === true))
}

export function setTaskCompleted(id: number, completed: boolean): void {
  getStmts().updateCompleted.run(completed ? 1 : 0, completed ? 1 : 0, id)
}

export function batchCompleteSubTasks(parentId: number): number {
  const info = getStmts().batchCompleteSubTasks.run(parentId)
  return info.changes
}

export function getPendingTaskCounts(): Record<number, number> {
  const rows = getStmts().getPendingTaskCounts.all() as { category_id: number; count: number }[]
  return Object.fromEntries(rows.map((row) => [row.category_id, row.count])) as Record<
    number,
    number
  >
}

export function archiveCompletedTasks(categoryId: number): number {
  const rows = getDb()
    .prepare(
      `
      SELECT id
      FROM tasks
      WHERE
        category_id = ?
        AND parent_id IS NULL
        AND is_completed = 1
        AND NOT EXISTS (
          SELECT 1 FROM tasks s WHERE s.parent_id = tasks.id AND s.is_completed = 0
        )
      ORDER BY order_index DESC, id DESC
    `
    )
    .all(categoryId) as { id: number }[]

  if (rows.length === 0) {
    return 0
  }

  const archivedAt = Math.floor(Date.now() / 1000)

  getDb().transaction(() => {
    for (const row of rows) {
      archiveTaskTree(row.id, archivedAt)
    }
  })()

  return rows.length
}

export function archiveAllCompletedTasks(): number {
  const rows = getDb()
    .prepare(
      `
      SELECT id
      FROM tasks
      WHERE
        parent_id IS NULL
        AND is_completed = 1
        AND NOT EXISTS (
          SELECT 1 FROM tasks s WHERE s.parent_id = tasks.id AND s.is_completed = 0
        )
      ORDER BY order_index DESC, id DESC
    `
    )
    .all() as { id: number }[]

  if (rows.length === 0) {
    return 0
  }

  const archivedAt = Math.floor(Date.now() / 1000)

  getDb().transaction(() => {
    for (const row of rows) {
      archiveTaskTree(row.id, archivedAt)
    }
  })()

  return rows.length
}

export function archiveCompletedTaskIds(ids: number[]): number {
  if (ids.length === 0) {
    return 0
  }

  const uniqueIds = [...new Set(ids)]
  const archivedAt = Math.floor(Date.now() / 1000)

  getDb().transaction(() => {
    for (const id of uniqueIds) {
      assertTaskTreeArchivable(id)
      archiveTaskTree(id, archivedAt)
    }
  })()

  return uniqueIds.length
}

export function archiveTask(id: number): void {
  assertTaskTreeArchivable(id)

  const archivedAt = Math.floor(Date.now() / 1000)
  getDb().transaction(() => {
    archiveTaskTree(id, archivedAt)
  })()
}

export function archiveCompletedTasksBefore(timestamp: number): number {
  const rows = getDb()
    .prepare(
      `
      SELECT id
      FROM tasks
      WHERE
        parent_id IS NULL
        AND is_completed = 1
        AND NOT EXISTS (
          SELECT 1 FROM tasks s WHERE s.parent_id = tasks.id AND s.is_completed = 0
        )
        AND COALESCE(last_restored_at, completed_at) IS NOT NULL
        AND COALESCE(last_restored_at, completed_at) < ?
      ORDER BY id ASC
    `
    )
    .all(timestamp) as { id: number }[]

  if (rows.length === 0) {
    return 0
  }

  const archivedAt = Math.floor(Date.now() / 1000)

  getDb().transaction(() => {
    for (const row of rows) {
      archiveTaskTree(row.id, archivedAt)
    }
  })()

  return rows.length
}

export function restoreArchivedTasks(ids: number[]): number {
  if (ids.length === 0) {
    return 0
  }

  const restoredAt = Math.floor(Date.now() / 1000)
  let restoredCount = 0

  getDb().transaction(() => {
    for (const id of ids) {
      if (!getStmts().getArchivedTaskRowById.get(id)) {
        continue
      }

      restoreArchivedTaskTree(id, restoredAt)
      restoredCount += 1
    }
  })()

  return restoredCount
}

export function reorderTasks(orderedIds: number[]): void {
  reorderTaskIds(orderedIds, (index, total) => total - index)
}

export function reorderSubTasks(orderedIds: number[]): void {
  reorderTaskIds(orderedIds, (index) => index)
}

export function reorderCategories(orderedIds: number[]): void {
  if (orderedIds.length === 0) {
    return
  }

  getDb().transaction(() => {
    for (let index = 0; index < orderedIds.length; index += 1) {
      getStmts().updateCategoryOrderIndex.run(index + 1, orderedIds[index])
    }
  })()
}

function reorderTaskIds(
  orderedIds: number[],
  resolveOrderIndex: (index: number, total: number) => number
): void {
  if (orderedIds.length === 0) {
    return
  }

  const total = orderedIds.length

  getDb().transaction(() => {
    for (let index = 0; index < total; index += 1) {
      getStmts().updateOrderIndex.run(resolveOrderIndex(index, total), orderedIds[index])
    }
  })()
}

export function clearCompletedTasks(categoryId: number): number {
  return archiveCompletedTasks(categoryId)
}

export function deleteCompletedTasksBefore(timestamp: number): number {
  return archiveCompletedTasksBefore(timestamp)
}

export function exportAllData(): BackupDataPayload {
  const categories = getAllCategories().map((category) => ({
    id: category.id,
    kind: category.kind,
    name: category.name,
    is_system: category.is_system,
    order_index: category.order_index,
    created_at: category.created_at
  }))
  const tasks = mapRows(
    getDb()
      .prepare('SELECT * FROM tasks ORDER BY category_id, order_index DESC, id DESC')
      .all() as Record<string, unknown>[]
  ).map((task) => ({
    id: task.id,
    content: task.content,
    description: task.description,
    is_completed: task.is_completed,
    category_id: task.category_id,
    order_index: task.order_index,
    created_at: task.created_at,
    completed_at: task.completed_at,
    last_restored_at: task.last_restored_at,
    parent_id: task.parent_id,
    due_at: task.due_at,
    due_precision: task.due_precision,
    priority: task.priority
  }))
  const archivedTasks = mapRows(
    getDb()
      .prepare('SELECT * FROM archived_tasks ORDER BY archived_at DESC, id DESC')
      .all() as Record<string, unknown>[]
  ).map((task) => ({
    id: task.id,
    content: task.content,
    description: task.description,
    is_completed: task.is_completed,
    category_id: task.category_id,
    order_index: task.order_index,
    created_at: task.created_at,
    completed_at: task.completed_at,
    last_restored_at: task.last_restored_at,
    parent_id: task.parent_id,
    due_at: task.due_at,
    due_precision: task.due_precision,
    priority: task.priority,
    archived_at: task.archived_at ?? task.completed_at ?? task.created_at,
    archived_category_name: task.archived_category_name ?? null
  }))

  return {
    categories,
    notes: readNotes(),
    tasks,
    archivedTasks
  }
}

function validateBackupCategories(payload: BackupDataPayload, merge = false) {
  const categories = normalizeImportedCategories(payload.categories, merge)
  const notes = payload.notes ?? []
  assertUniqueIds(notes, 'notes')
  const noteIds = new Set(categories.filter((c) => c.kind === 'note').map((c) => c.id))
  if (
    notes.some((n) => !noteIds.has(n.category_id)) ||
    payload.tasks.some((t) => noteIds.has(t.category_id)) ||
    payload.archivedTasks.some((t) => noteIds.has(t.category_id))
  )
    throw new Error('备份分类类型不匹配')
  return { categories, notes }
}
export function importAllData(payload: BackupDataPayload): BackupImportSummary {
  const { categories, notes } = validateBackupCategories(payload)
  let importedNotes = 0
  const categoryIds = new Set(payload.categories.map((category) => category.id))
  const tasks = sortTaskSnapshots(payload.tasks)
  const archivedTasks = sortTaskSnapshots(payload.archivedTasks)

  assertTaskRelations(tasks, categoryIds, 'tasks')
  assertTaskRelations(archivedTasks, categoryIds, 'archivedTasks')
  assertNoConflictingTaskIds(tasks, archivedTasks)

  getDb().transaction(() => {
    const statements = getStmts()

    getDb().prepare('DELETE FROM notes').run()
    statements.clearTasks.run()
    statements.clearArchivedTasks.run()
    statements.clearCategories.run()

    for (const category of categories) {
      statements.insertCategorySnapshot.run(
        category.id,
        category.name,
        category.order_index,
        category.created_at,
        category.is_system ? 1 : 0,
        category.kind
      )
    }

    for (const task of tasks) {
      insertTaskSnapshot(task)
    }

    for (const note of notes) {
      insertNoteSnapshot(note)
      importedNotes++
    }
    // 原分类已删除的归档只保留名称快照，避免将来被同编号的新分类接收。
    const systemId = getSystemCategory()!.id
    for (const task of archivedTasks) {
      insertArchivedTaskSnapshot(
        categoryIds.has(task.category_id) ? task : { ...task, category_id: systemId }
      )
    }

    recoverLegacyTasks()
    syncTaskAutoincrementSequence(
      Math.max(1, ...tasks.map((task) => task.id + 1), ...archivedTasks.map((task) => task.id + 1))
    )

    const foreignKeyIssues = getDb().pragma('foreign_key_check') as Array<Record<string, unknown>>
    if (foreignKeyIssues.length > 0) {
      throw new Error('Imported backup failed foreign key validation')
    }
  })()

  deletedNote = undefined
  lastDeletedTasks = []
  return {
    categories: getAllCategories().length,
    notes: importedNotes,
    tasks: tasks.length,
    archivedTasks: archivedTasks.length
  }
}

export function mergeImportData(payload: BackupDataPayload): BackupImportSummary {
  const { categories, notes } = validateBackupCategories(payload, true)
  let importedNotes = 0
  const categoryIds = new Set(payload.categories.map((category) => category.id))
  const tasks = sortTaskSnapshotsForMerge(payload.tasks)
  const archivedTasks = sortTaskSnapshots(payload.archivedTasks)

  assertTaskRelations(tasks, categoryIds, 'tasks')
  assertTaskRelations(archivedTasks, categoryIds, 'archivedTasks')
  assertNoConflictingTaskIds(tasks, archivedTasks)

  let createdCategoryCount = 0

  getDb().transaction(() => {
    const { categoryIdMap, createdCount } = resolveMergedCategoryIds(categories, tasks)
    createdCategoryCount = createdCount
    const existing = new Set(readNotes().map(noteKey))
    for (const n of notes) {
      const note = { ...n, category_id: categoryIdMap.get(n.category_id)! }
      if (existing.has(noteKey(note))) continue
      insertNoteSnapshot(note, true)
      existing.add(noteKey(note))
      importedNotes++
    }

    const systemId = getSystemCategory()!.id
    let nextTaskId = getNextMergedTaskId()
    const allocateRootOrderIndex = createMergedRootOrderIndexAllocator(tasks, categoryIdMap)
    const mergedTaskIds = new Map<number, number>()

    for (const task of tasks) {
      const mappedCategoryId = categoryIdMap.get(task.category_id)
      if (!mappedCategoryId) {
        throw new Error(`Missing mapped category for task ${task.id}`)
      }

      const mappedParentId =
        task.parent_id === null ? null : (mergedTaskIds.get(task.parent_id) ?? null)

      if (task.parent_id !== null && mappedParentId === null) {
        throw new Error(`Missing merged parent for task ${task.id}`)
      }

      const mergedId = nextTaskId
      nextTaskId += 1

      insertTaskSnapshot({
        ...task,
        id: mergedId,
        category_id: mappedCategoryId,
        parent_id: mappedParentId,
        order_index:
          task.parent_id === null ? allocateRootOrderIndex(mappedCategoryId) : task.order_index
      })
      mergedTaskIds.set(task.id, mergedId)
    }

    const mergedArchivedTaskIds = new Map<number, number>()
    for (const task of archivedTasks) {
      const mappedCategoryId = categoryIdMap.get(task.category_id) ?? systemId

      const mappedParentId =
        task.parent_id === null ? null : (mergedArchivedTaskIds.get(task.parent_id) ?? null)

      if (task.parent_id !== null && mappedParentId === null) {
        throw new Error(`Missing merged archived parent for task ${task.id}`)
      }

      const mergedId = nextTaskId
      nextTaskId += 1

      insertArchivedTaskSnapshot({
        ...task,
        id: mergedId,
        category_id: mappedCategoryId,
        parent_id: mappedParentId
      })
      mergedArchivedTaskIds.set(task.id, mergedId)
    }

    syncTaskAutoincrementSequence(nextTaskId)

    const foreignKeyIssues = getDb().pragma('foreign_key_check') as Array<Record<string, unknown>>
    if (foreignKeyIssues.length > 0) {
      throw new Error('Merged backup failed foreign key validation')
    }
  })()

  deletedNote = undefined
  lastDeletedTasks = []
  return {
    categories: createdCategoryCount,
    notes: importedNotes,
    tasks: tasks.length,
    archivedTasks: archivedTasks.length
  }
}

function assertNoteCategory(id: number) {
  if (ensureCategoryMutable(id).kind !== 'note') throw new Error('便签只能放入自定义便签分类')
}
function readNotes(where = '', params: (string | number)[] = [], limit = -1): Note[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM notes ${where} ORDER BY is_pinned DESC,order_index DESC,id DESC LIMIT ?`
    )
    .all(...params, limit) as Note[]
  return rows.map((n) => ({ ...n, is_pinned: Boolean(n.is_pinned) }))
}
function requireNote(id: number) {
  const note = readNotes('WHERE id=?', [id])[0]
  if (!note) throw new Error('便签不存在')
  return note
}
function noteKey(n: Note) {
  return JSON.stringify([
    n.category_id,
    n.content,
    n.is_pinned,
    n.order_index,
    n.created_at,
    n.updated_at
  ])
}
function insertNoteSnapshot(n: Note, merge = false) {
  assertNoteCategory(n.category_id)
  getDb()
    .prepare(
      'INSERT INTO notes(id,content,category_id,is_pinned,order_index,created_at,updated_at) VALUES (?,?,?,?,?,?,?)'
    )
    .run(
      merge ? null : n.id,
      parseNoteContent(n.content),
      n.category_id,
      Number(n.is_pinned),
      n.order_index,
      n.created_at,
      n.updated_at
    )
}
export function getNotes(categoryId: number) {
  return readNotes('WHERE category_id=?', [categoryId])
}
export function searchNotes({ query, categoryId, limit }: SearchTasksRequest) {
  const pattern = '%' + escapeLikePattern(query) + '%'
  return readNotes(
    "WHERE content LIKE ? ESCAPE '\\'" + (categoryId ? ' AND category_id=?' : ''),
    categoryId ? [pattern, categoryId] : [pattern],
    limit
  )
}
export function createNote({ content, categoryId }: NoteCreateInput) {
  assertNoteCategory(categoryId)
  const info = getDb()
    .prepare(
      'INSERT INTO notes(content,category_id,order_index) SELECT ?,?,COALESCE(MAX(order_index),0)+1 FROM notes WHERE category_id=?'
    )
    .run(parseNoteContent(content), categoryId, categoryId)
  return requireNote(Number(info.lastInsertRowid))
}
export function updateNote(input: NoteUpdate) {
  const n = requireNote(input.id)
  getDb()
    .prepare("UPDATE notes SET content=?,is_pinned=?,updated_at=strftime('%s','now') WHERE id=?")
    .run(parseNoteContent(input.content ?? n.content), Number(input.is_pinned ?? n.is_pinned), n.id)
}
export function moveNoteToCategory(id: number, target: number) {
  assertNoteCategory(target)
  if (requireNote(id).category_id === target) return
  getDb()
    .prepare(
      "UPDATE notes SET category_id=?,order_index=(SELECT COALESCE(MAX(order_index),0)+1 FROM notes WHERE category_id=?),updated_at=strftime('%s','now') WHERE id=?"
    )
    .run(target, target, id)
}
export function reorderNotes(ids: number[]) {
  if (!ids.length) return
  const first = requireNote(ids[0])
  const group = getNotes(first.category_id).filter((n) => n.is_pinned === first.is_pinned)
  const unique = new Set(ids)
  if (
    unique.size !== ids.length ||
    group.length !== ids.length ||
    group.some((n) => !unique.has(n.id))
  )
    throw new Error('只能在同一分类和置顶分组内排序')
  const stmt = getDb().prepare('UPDATE notes SET order_index=? WHERE id=?')
  getDb().transaction(() => ids.forEach((id, i) => stmt.run(ids.length - i, id)))()
}
export function deleteNote(id: number) {
  const note = requireNote(id)
  getDb().prepare('DELETE FROM notes WHERE id=?').run(id)
  deletedNote = note
}
export function restoreDeletedNote(id: number) {
  if (deletedNote?.id !== id) throw new Error('便签已无法恢复')
  insertNoteSnapshot(deletedNote)
  deletedNote = undefined
}
