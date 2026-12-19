// ============================================================================
// Inventory — port of BEEHIVE-BACKEND inventory repository + service
// ============================================================================

import { getDb, initDb, save } from '../db';
import {
  nowIso,
  uid,
  type InventoryCategory,
  type InventoryItemRecord,
  type InventoryStatus,
  type StockTransactionRecord,
} from '../types';

export interface InventoryItemDTO {
  id: string;
  name: string;
  category: InventoryCategory;
  currentStock: number;
  minStock: number;
  maxStock: number;
  unit: string;
  costPerUnit: number;
  supplier: string;
  status: InventoryStatus;
  restockFrequencyDays: number | null;
  lastRestocked: string;
  createdAt: string;
  updatedAt: string;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function computeInventoryStatus(currentStock: number, minStock: number): InventoryStatus {
  if (currentStock < 0) return 'DISCREPANCY';
  if (currentStock <= 0) return 'OUT_OF_STOCK';
  if (currentStock <= minStock) return 'LOW_STOCK';
  return 'IN_STOCK';
}

function toDTO(item: InventoryItemRecord): InventoryItemDTO {
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    currentStock: item.currentStock,
    minStock: item.minStock,
    maxStock: item.maxStock,
    unit: item.unit,
    costPerUnit: item.costPerUnit,
    supplier: item.supplier,
    status: item.status,
    restockFrequencyDays: item.restockFrequencyDays ?? null,
    lastRestocked: item.lastRestocked,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function findDuplicateName(name: string, excludeId?: string): InventoryItemRecord | undefined {
  const target = name.trim().toLowerCase();
  return getDb().inventory_items.find(
    (i) => !i.archived && i.id !== excludeId && i.name.trim().toLowerCase() === target
  );
}

export async function getAll(filters?: { category?: string; status?: string; search?: string }) {
  await initDb();
  let items = getDb().inventory_items.filter((i) => !i.archived);
  if (filters?.category) items = items.filter((i) => i.category === filters.category);
  if (filters?.status) items = items.filter((i) => i.status === filters.status);
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    items = items.filter(
      (i) => i.name.toLowerCase().includes(q) || i.supplier.toLowerCase().includes(q)
    );
  }
  return items
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .map(toDTO);
}

export async function getById(id: string): Promise<InventoryItemDTO> {
  await initDb();
  const item = getDb().inventory_items.find((i) => i.id === id);
  if (!item) throw new Error('Inventory item not found');
  return toDTO(item);
}

export async function create(data: {
  name: string;
  category: InventoryCategory;
  currentStock: number;
  minStock: number;
  maxStock: number;
  unit: string;
  costPerUnit: number;
  supplier: string;
  restockFrequencyDays?: number;
}): Promise<InventoryItemDTO> {
  await initDb();
  if (!data.name || !data.unit) throw new Error('Name and unit are required');
  if (data.minStock < 0) throw new Error('Minimum stock cannot be negative');
  if (data.maxStock <= data.minStock) throw new Error('Maximum stock must be greater than minimum stock');
  if (data.costPerUnit < 0) throw new Error('Cost per unit cannot be negative');
  if (data.currentStock === undefined || Number.isNaN(Number(data.currentStock))) {
    throw new Error('Current stock is required');
  }
  if (findDuplicateName(data.name)) {
    throw new Error(`An inventory item with the name "${data.name}" already exists`);
  }

  const db = getDb();
  const now = nowIso();
  const currentStock = round2(Number(data.currentStock));
  const item: InventoryItemRecord = {
    id: uid(),
    name: data.name,
    category: data.category,
    currentStock,
    minStock: data.minStock,
    maxStock: data.maxStock,
    unit: data.unit,
    costPerUnit: data.costPerUnit,
    supplier: data.supplier || 'N/A',
    status: computeInventoryStatus(currentStock, data.minStock),
    restockFrequencyDays: data.restockFrequencyDays ?? 7,
    lastRestocked: now,
    createdAt: now,
    updatedAt: now,
    archived: false,
  };
  db.inventory_items.push(item);

  if (currentStock !== 0) {
    const tx: StockTransactionRecord = {
      id: `st_${Date.now()}_init_${Math.random().toString(36).slice(2, 11)}`,
      inventoryItemId: item.id,
      type: currentStock > 0 ? 'IN' : 'OUT',
      reason: 'CREATED',
      quantity: Math.abs(currentStock),
      balanceBefore: 0,
      balanceAfter: currentStock,
      status: currentStock < 0 ? 'DISCREPANCY' : 'NORMAL',
      referenceId: null,
      receiptImage: null,
      userId: null,
      notes: `Initial stock on item creation: ${currentStock} ${data.unit}${
        currentStock < 0 ? ' (DISCREPANCY - negative stock)' : ''
      }`,
      createdAt: now,
    };
    db.stock_transactions.push(tx);
    await save('inventory_items', 'stock_transactions');
  } else {
    await save('inventory_items');
  }
  return toDTO(item);
}

export async function update(
  id: string,
  data: Partial<{
    name: string;
    category: InventoryCategory;
    currentStock: number;
    minStock: number;
    maxStock: number;
    unit: string;
    costPerUnit: number;
    supplier: string;
    restockFrequencyDays: number;
  }>
): Promise<InventoryItemDTO> {
  await initDb();
  const item = getDb().inventory_items.find((i) => i.id === id);
  if (!item) throw new Error('Inventory item not found');

  if (data.minStock !== undefined && data.minStock < 0) {
    throw new Error('Minimum stock cannot be negative');
  }
  if (data.costPerUnit !== undefined && data.costPerUnit < 0) {
    throw new Error('Cost per unit cannot be negative');
  }
  const newStock = data.currentStock !== undefined ? round2(data.currentStock) : item.currentStock;
  const minStock = data.minStock !== undefined ? data.minStock : item.minStock;
  const maxStock = data.maxStock !== undefined ? data.maxStock : item.maxStock;
  if (maxStock <= minStock) {
    throw new Error('Maximum stock must be greater than minimum stock');
  }
  if (data.name && data.name.trim().toLowerCase() !== item.name.trim().toLowerCase()) {
    if (findDuplicateName(data.name, id)) {
      throw new Error(`An inventory item with the name "${data.name}" already exists`);
    }
  }

  const now = nowIso();
  const db = getDb();
  const previousStock = item.currentStock;
  if (data.currentStock !== undefined && newStock !== previousStock) {
    const isIncrease = newStock > previousStock;
    db.stock_transactions.push({
      id: `st_${Date.now()}_edit_${Math.random().toString(36).slice(2, 11)}`,
      inventoryItemId: id,
      type: isIncrease ? 'IN' : 'OUT',
      reason: 'EDITED',
      quantity: Math.abs(round2(newStock - previousStock)),
      balanceBefore: previousStock,
      balanceAfter: newStock,
      status: 'NORMAL',
      referenceId: null,
      receiptImage: null,
      userId: null,
      notes: `Stock ${isIncrease ? 'increased' : 'decreased'} via item edit. Previous: ${previousStock} ${
        item.unit
      }, New: ${newStock} ${item.unit}`,
      createdAt: now,
    });
  }

  if (data.name !== undefined) item.name = data.name;
  if (data.category !== undefined) item.category = data.category;
  if (data.unit !== undefined) item.unit = data.unit;
  if (data.costPerUnit !== undefined) item.costPerUnit = data.costPerUnit;
  if (data.supplier !== undefined) item.supplier = data.supplier;
  if (data.restockFrequencyDays !== undefined) item.restockFrequencyDays = data.restockFrequencyDays;

  item.currentStock = newStock;
  item.minStock = minStock;
  item.maxStock = maxStock;
  item.status = computeInventoryStatus(newStock, minStock);
  if (data.currentStock !== undefined && newStock > previousStock) {
    item.lastRestocked = now;
  }
  item.updatedAt = now;
  await save('inventory_items', 'stock_transactions');
  return toDTO(item);
}

export async function updateStock(id: string, newStock: number): Promise<InventoryItemDTO> {
  await initDb();
  const item = getDb().inventory_items.find((i) => i.id === id);
  if (!item) throw new Error('Inventory item not found');
  const rounded = round2(newStock);
  const previous = item.currentStock;
  item.currentStock = rounded;
  item.status = computeInventoryStatus(rounded, item.minStock);
  if (rounded > previous) item.lastRestocked = nowIso();
  item.updatedAt = nowIso();
  await save('inventory_items');
  return toDTO(item);
}

export async function remove(id: string, reason?: string): Promise<void> {
  await initDb();
  const db = getDb();
  const item = db.inventory_items.find((i) => i.id === id);
  if (!item) throw new Error('Inventory item not found');

  const now = nowIso();
  const tx: StockTransactionRecord = {
    id: `st_${Date.now()}_del_${Math.random().toString(36).slice(2, 11)}`,
    inventoryItemId: id,
    type: 'OUT',
    reason: 'DELETED',
    quantity: Math.abs(item.currentStock),
    balanceBefore: item.currentStock,
    balanceAfter: 0,
    status: item.currentStock < 0 ? 'DISCREPANCY' : 'NORMAL',
    referenceId: null,
    receiptImage: null,
    userId: null,
    notes:
      item.currentStock !== 0
        ? `Item archived/deleted. Reason: ${reason || 'No reason provided'}. Final stock: ${item.currentStock} ${item.unit}`
        : `Item archived/deleted. Reason: ${reason || 'No reason provided'}. Stock was already 0.`,
    createdAt: now,
  };
  db.stock_transactions.push(tx);
  // Remove all recipe ingredients that reference this item
  db.menu_item_ingredients = db.menu_item_ingredients.filter((i) => i.inventoryItemId !== id);
  item.archived = true;
  item.updatedAt = now;
  await save('inventory_items', 'stock_transactions', 'menu_item_ingredients');
}

export async function getStats() {
  await initDb();
  const items = getDb().inventory_items.filter((i) => !i.archived);
  return {
    totalItems: items.length,
    lowStock: items.filter((i) => i.status === 'LOW_STOCK').length,
    outOfStock: items.filter((i) => i.status === 'OUT_OF_STOCK').length,
    discrepancy: items.filter((i) => i.status === 'DISCREPANCY').length,
    totalValue: items.reduce((sum, i) => sum + i.currentStock * i.costPerUnit, 0),
  };
}

export async function getAlerts() {
  await initDb();
  const items = getDb().inventory_items.filter((i) => !i.archived);
  const lowStock = items.filter((i) => i.status === 'LOW_STOCK').map(toDTO);
  const outOfStock = items.filter((i) => i.status === 'OUT_OF_STOCK').map(toDTO);
  return { lowStock, outOfStock, total: lowStock.length + outOfStock.length };
}
