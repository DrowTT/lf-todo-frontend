import type { Note, NoteCreateInput, NoteUpdate } from '../../../../shared/types/models'
import type { SearchTasksInput } from './taskRepository'
export interface NoteRepository {
  getNotes(id: number): Promise<Note[]>
  createNote(input: NoteCreateInput): Promise<Note>
  updateNote(input: NoteUpdate): Promise<void>
  deleteNote(id: number): Promise<void>
  restoreDeletedNote(id: number): Promise<void>
  moveNoteToCategory(id: number, targetCategoryId: number): Promise<void>
  reorderNotes(orderedIds: number[]): Promise<void>
  searchNotes(input: SearchTasksInput): Promise<Note[]>
}
