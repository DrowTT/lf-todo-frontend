import type { NoteRepository } from '../noteRepository'
export function createElectronNoteRepository(api?: Window['api']): NoteRepository {
  function getDb() {
    if (!api) throw new Error('便签服务不可用')
    return api.db
  }
  return {
    getNotes: (...args) => getDb().getNotes(...args),
    createNote: (...args) => getDb().createNote(...args),
    updateNote: (...args) => getDb().updateNote(...args),
    deleteNote: (...args) => getDb().deleteNote(...args),
    restoreDeletedNote: (...args) => getDb().restoreDeletedNote(...args),
    moveNoteToCategory: (...args) => getDb().moveNoteToCategory(...args),
    reorderNotes: (...args) => getDb().reorderNotes(...args),
    searchNotes: (...args) => getDb().searchNotes(...args)
  }
}
