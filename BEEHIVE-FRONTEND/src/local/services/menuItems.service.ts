import { getDb, initDb, save } from '../db';
import { nowIso, uid, type MenuItemRecord, type MenuItemType } from '../types';

export interface MenuItemResponse {
  id: string;
  name: string;
  categoryId: string;
  category?: { id: string; name: string; displayName: string };
  price: number;
  cost: number | null;
  image: string | null;
  description: string | null;
  available: boolean;
  featured: boolean;
  prepTime: number | null;
  itemType: MenuItemType;
  showInMenu: boolean;
  outOfStock: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

interface MenuItemFilters {
  categoryId?: string;
  available?: boolean;
  featured?: boolean;
  search?: string;
}

export function toMenuItemResponse(item: MenuItemRecord): MenuItemResponse {
  const category = getDb().categories.find((c) => c.id === item.categoryId);
  return {
    id: item.id,
    name: item.name,
    categoryId: item.categoryId,
    category: category
      ? { id: category.id, name: category.name, displayName: category.displayName }
      : undefined,
    price: item.price,
    cost: item.cost,
    image: item.image,
    description: item.description,
    available: item.available,
    featured: item.featured,
    prepTime: item.prepTime,
    itemType: item.itemType || 'BASE',
    showInMenu: item.showInMenu ?? false,
    outOfStock: item.outOfStock ?? false,
    archived: item.archived ?? false,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function sortMenuItems(items: MenuItemRecord[]): MenuItemRecord[] {
  return items.slice().sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return 0;
  });
}

export async function getAll(filters?: MenuItemFilters) {
  await initDb();
  let items = getDb().menu_items.filter((i) => !i.archived);
  if (filters?.categoryId) items = items.filter((i) => i.categoryId === filters.categoryId);
  if (filters?.available !== undefined) items = items.filter((i) => i.available === filters.available);
  if (filters?.featured !== undefined) items = items.filter((i) => i.featured === filters.featured);
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    items = items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.description || '').toLowerCase().includes(q)
    );
  }
  const data = sortMenuItems(items).map(toMenuItemResponse);
  return { success: true, data, count: data.length };
}

export async function getById(id: string) {
  await initDb();
  const item = getDb().menu_items.find((i) => i.id === id);
  if (!item) throw new Error('Menu item not found');
  return { success: true, data: toMenuItemResponse(item) };
}

export async function create(data: {
  name: string;
  categoryId: string;
  price: number;
  cost?: number;
  image?: string;
  description?: string;
  available?: boolean;
  featured?: boolean;
  prepTime?: number;
  itemType?: MenuItemType;
  showInMenu?: boolean;
}) {
  await initDb();
  if (!data.name || !data.categoryId || data.price === undefined) {
    throw new Error('Name, categoryId, and price are required');
  }
  if (data.price < 0) throw new Error('Price must be a positive number');
  if (data.cost !== undefined && data.cost < 0) throw new Error('Cost must be a positive number');
  if (data.prepTime !== undefined && data.prepTime < 0) throw new Error('Prep time must be a positive number');
  const db = getDb();
  if (!db.categories.some((c) => c.id === data.categoryId)) {
    throw new Error('Category not found');
  }

  const now = nowIso();
  const item: MenuItemRecord = {
    id: uid(),
    name: data.name,
    categoryId: data.categoryId,
    price: data.price,
    cost: data.cost ?? 0,
    image: data.image ?? null,
    description: data.description ?? null,
    available: data.available ?? true,
    featured: data.featured ?? false,
    prepTime: data.prepTime ?? 5,
    itemType: data.itemType ?? 'BASE',
    showInMenu: data.showInMenu ?? false,
    archived: false,
    outOfStock: false,
    createdAt: now,
    updatedAt: now,
  };
  db.menu_items.push(item);
  await save('menu_items');
  return { success: true, data: toMenuItemResponse(item) };
}

export async function update(
  id: string,
  data: Partial<{
    name: string;
    categoryId: string;
    price: number;
    cost: number;
    image: string;
    description: string | null;
    available: boolean;
    featured: boolean;
    prepTime: number;
    itemType: MenuItemType;
    showInMenu: boolean;
  }>
) {
  await initDb();
  const item = getDb().menu_items.find((i) => i.id === id);
  if (!item) throw new Error('Menu item not found');
  if (data.price !== undefined && data.price < 0) throw new Error('Price must be a positive number');
  if (data.cost !== undefined && data.cost < 0) throw new Error('Cost must be a positive number');
  if (data.prepTime !== undefined && data.prepTime < 0) throw new Error('Prep time must be a positive number');

  if (data.name !== undefined) item.name = data.name;
  if (data.categoryId !== undefined) {
    if (!getDb().categories.some((c) => c.id === data.categoryId)) throw new Error('Category not found');
    item.categoryId = data.categoryId;
  }
  if (data.price !== undefined) item.price = data.price;
  if (data.cost !== undefined) item.cost = data.cost;
  if (data.image !== undefined) item.image = data.image || null;
  if (data.description !== undefined) item.description = data.description || null;
  if (data.available !== undefined) item.available = data.available;
  if (data.featured !== undefined) item.featured = data.featured;
  if (data.prepTime !== undefined) item.prepTime = data.prepTime;
  if (data.itemType !== undefined) item.itemType = data.itemType;
  if (data.showInMenu !== undefined) item.showInMenu = data.showInMenu;
  item.updatedAt = nowIso();
  await save('menu_items');
  return { success: true, data: toMenuItemResponse(item) };
}

export async function remove(id: string) {
  await initDb();
  const item = getDb().menu_items.find((i) => i.id === id);
  if (!item) throw new Error('Menu item not found');
  // Soft delete (archive) — same as backend
  item.archived = true;
  item.available = false;
  item.updatedAt = nowIso();
  await save('menu_items');
  return { success: true, data: undefined };
}

export async function toggleAvailability(id: string) {
  await initDb();
  const item = getDb().menu_items.find((i) => i.id === id);
  if (!item) throw new Error('Menu item not found');
  item.available = !item.available;
  item.updatedAt = nowIso();
  await save('menu_items');
  return { success: true, data: toMenuItemResponse(item) };
}

export async function toggleOutOfStock(id: string) {
  await initDb();
  const item = getDb().menu_items.find((i) => i.id === id);
  if (!item) throw new Error('Menu item not found');
  item.outOfStock = !item.outOfStock;
  item.updatedAt = nowIso();
  await save('menu_items');
  return { success: true, data: toMenuItemResponse(item) };
}

export async function toggleFeatured(id: string) {
  await initDb();
  const item = getDb().menu_items.find((i) => i.id === id);
  if (!item) throw new Error('Menu item not found');
  item.featured = !item.featured;
  item.updatedAt = nowIso();
  await save('menu_items');
  return { success: true, data: toMenuItemResponse(item) };
}

export async function bulkUpdateOutOfStock(ids: string[], outOfStock: boolean) {
  await initDb();
  const now = nowIso();
  let count = 0;
  for (const item of getDb().menu_items) {
    if (!item.archived && ids.includes(item.id)) {
      item.outOfStock = outOfStock;
      item.updatedAt = now;
      count++;
    }
  }
  await save('menu_items');
  return { success: true, data: { count } };
}

export async function getStats() {
  await initDb();
  const items = getDb().menu_items.filter((i) => !i.archived);
  return {
    success: true,
    data: {
      total: items.length,
      available: items.filter((i) => i.available).length,
      unavailable: items.filter((i) => !i.available).length,
      featured: items.filter((i) => i.featured).length,
    },
  };
}

export async function search(searchTerm: string) {
  await initDb();
  if (!searchTerm || !searchTerm.trim()) return { success: true, data: [] };
  const q = searchTerm.toLowerCase();
  const items = getDb()
    .menu_items.filter((i) => !i.archived && i.name.toLowerCase().includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { success: true, data: items.map(toMenuItemResponse) };
}

export async function getFeatured() {
  await initDb();
  const items = getDb()
    .menu_items.filter((i) => i.featured && i.available && !i.archived && !i.outOfStock)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return { success: true, data: items.map(toMenuItemResponse) };
}
