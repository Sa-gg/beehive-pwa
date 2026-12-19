import { getDb, initDb, save } from '../db';
import { nowIso, uid, type CategoryRecord } from '../types';

export interface CategoryDTO {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

function toDTO(cat: CategoryRecord): CategoryDTO {
  const itemCount = getDb().menu_items.filter((i) => i.categoryId === cat.id).length;
  return {
    id: cat.id,
    name: cat.name,
    displayName: cat.displayName,
    description: cat.description,
    sortOrder: cat.sortOrder,
    isActive: cat.isActive,
    itemCount,
    createdAt: cat.createdAt,
    updatedAt: cat.updatedAt,
  };
}

function normalizeName(name: string): string {
  return name.toUpperCase().replace(/\s+/g, '_');
}

function findDuplicateName(name: string, excludeId?: string): CategoryRecord | undefined {
  return getDb().categories.find((c) => c.name === name && c.id !== excludeId);
}

export async function getAll(includeInactive = false) {
  await initDb();
  const categories = getDb()
    .categories.filter((c) => (includeInactive ? true : c.isActive))
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const data = categories.map(toDTO);
  return { success: true, data, count: data.length };
}

export async function getById(id: string) {
  await initDb();
  const category = getDb().categories.find((c) => c.id === id);
  if (!category) throw new Error('Category not found');
  return { success: true, data: toDTO(category) };
}

export async function create(data: {
  name: string;
  displayName: string;
  description?: string;
  sortOrder?: number;
  isActive?: boolean;
}) {
  await initDb();
  if (!data.name || !data.displayName) {
    throw new Error('Name and displayName are required');
  }
  const name = normalizeName(data.name);
  if (findDuplicateName(name)) {
    throw new Error('A category with this name already exists');
  }
  const db = getDb();
  const maxSort = db.categories.reduce(
    (max, c) => (c.sortOrder !== undefined && c.sortOrder !== null && c.sortOrder > max ? c.sortOrder : max),
    -1
  );
  const now = nowIso();
  const category: CategoryRecord = {
    id: `cat-${data.name.toLowerCase().replace(/[^a-z0-9]/g, '-')}-${uid().slice(0, 8)}`,
    name,
    displayName: data.displayName,
    description: data.description ?? null,
    sortOrder: data.sortOrder ?? maxSort + 1,
    isActive: data.isActive ?? true,
    createdAt: now,
    updatedAt: now,
  };
  db.categories.push(category);
  await save('categories');
  return { success: true, data: toDTO(category) };
}

export async function update(
  id: string,
  data: {
    name?: string;
    displayName?: string;
    description?: string;
    sortOrder?: number;
    isActive?: boolean;
  }
) {
  await initDb();
  const category = getDb().categories.find((c) => c.id === id);
  if (!category) throw new Error('Category not found');

  if (data.name !== undefined) {
    const name = normalizeName(data.name);
    if (findDuplicateName(name, id)) {
      throw new Error('A category with this name already exists');
    }
    category.name = name;
  }
  if (data.displayName !== undefined) category.displayName = data.displayName;
  if (data.description !== undefined) category.description = data.description;
  if (data.sortOrder !== undefined) category.sortOrder = data.sortOrder;
  if (data.isActive !== undefined) category.isActive = data.isActive;
  category.updatedAt = nowIso();
  await save('categories');
  return { success: true, data: toDTO(category) };
}

export async function remove(id: string, force = false) {
  await initDb();
  const db = getDb();
  const index = db.categories.findIndex((c) => c.id === id);
  if (index === -1) throw new Error('Category not found');

  if (!force) {
    const count = db.menu_items.filter((i) => i.categoryId === id).length;
    if (count > 0) {
      throw new Error(
        `Cannot delete category: ${count} menu items are using this category. Please reassign them first.`
      );
    }
    db.categories.splice(index, 1);
    await save('categories');
    return { success: true, message: 'Category deleted successfully' };
  }

  db.categories[index].isActive = false;
  db.categories[index].updatedAt = nowIso();
  await save('categories');
  return { success: true, message: 'Category deactivated successfully' };
}

export async function reorder(categoryIds: string[]) {
  await initDb();
  if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
    throw new Error('categoryIds must be a non-empty array');
  }
  const db = getDb();
  const now = nowIso();
  categoryIds.forEach((id, index) => {
    const category = db.categories.find((c) => c.id === id);
    if (category) {
      category.sortOrder = index;
      category.updatedAt = now;
    }
  });
  await save('categories');
  return { success: true, message: 'Categories reordered successfully' };
}

export async function getWithMenuItems(id: string) {
  await initDb();
  const db = getDb();
  const category = db.categories.find((c) => c.id === id);
  if (!category) throw new Error('Category not found');
  const items = db.menu_items
    .filter((i) => i.categoryId === id)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
  const data = {
    ...toDTO(category),
    menuItems: items.map((item) => ({
      id: item.id,
      name: item.name,
      price: item.price,
      available: item.available,
      featured: item.featured,
    })),
    _count: { menuItems: items.length },
  };
  return { success: true, data };
}
