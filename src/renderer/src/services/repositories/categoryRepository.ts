import type { Category, CategoryKind } from '../../../../shared/types/models'

export interface CategoryRepository {
  getCategories(): Promise<Category[]>
  createCategory(name: string, kind?: CategoryKind): Promise<Category>
  updateCategory(id: number, name: string): Promise<void>
  deleteCategory(id: number): Promise<void>
  reorderCategories(orderedIds: number[]): Promise<void>
}
