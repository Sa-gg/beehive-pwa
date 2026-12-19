// ============================================================================
// Stock transactions — port of BEEHIVE-BACKEND stockTransaction.service.ts
// ============================================================================

import { getDb, initDb, save } from '../db';
import { nowIso, type StockAuditRecord, type StockTransactionRecord, type StockTransactionReason } from '../types';
import { computeInventoryStatus } from './inventory.service';
import { updateMenuItemsStockStatus } from './recipes.service';

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function getSettingsFlags() {
  const s = getDb().settings;
  return {
    autoOutOfStock: s.autoOutOfStockWhenIngredientsRunOut,
    autoInStock: s.autoMarkInStockWhenAvailable,
  };
}

async function afterStockChange(inventoryItemId: string) {
  try {
    const { autoOutOfStock, autoInStock } = getSettingsFlags();
    if (autoOutOfStock || autoInStock) {
      return await updateMenuItemsStockStatus(inventoryItemId, autoOutOfStock, autoInStock);
    }
  } catch (err) {
    console.error('Failed to auto-update menu item stock status:', err);
  }
  return undefined;
}

function enrichTransaction(tx: StockTransactionRecord, includeFullItem = false) {
  const inv = getDb().inventory_items.find((i) => i.id === tx.inventoryItemId);
  return {
    ...tx,
    inventory_item: inv
      ? includeFullItem
        ? { ...inv }
        : { name: inv.name, unit: inv.unit, category: inv.category }
      : undefined,
  };
}

export async function isReferenceProcessed(referenceId: string): Promise<boolean> {
  await initDb();
  return getDb().stock_transactions.some((t) => t.referenceId === referenceId);
}

// ----------------------------------------------------------------------------
// Single transactions
// ----------------------------------------------------------------------------

export async function stockIn(params: {
  inventoryItemId: string;
  quantity: number;
  reason?: StockTransactionReason;
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}) {
  await initDb();
  const { inventoryItemId, quantity } = params;
  if (!inventoryItemId || !quantity) throw new Error('inventoryItemId and quantity are required');
  if (quantity <= 0) throw new Error('Stock-in quantity must be greater than 0');

  const db = getDb();
  const item = db.inventory_items.find((i) => i.id === inventoryItemId);
  if (!item) throw new Error(`Inventory item ${inventoryItemId} not found`);

  const now = nowIso();
  const balanceBefore = round2(item.currentStock);
  const newStock = round2(balanceBefore + quantity);
  let warning: string | undefined;
  if (newStock > item.maxStock) {
    warning = `Warning: New stock (${newStock} ${item.unit}) exceeds maximum stock (${item.maxStock} ${item.unit})`;
  }
  const reason = params.reason || 'PURCHASE';
  const notes = warning
    ? params.notes
      ? `${params.notes}\n${warning}`
      : warning
    : params.notes ?? null;

  const transaction: StockTransactionRecord = {
    id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    inventoryItemId,
    type: 'IN',
    reason,
    quantity,
    balanceBefore,
    balanceAfter: newStock,
    status: 'NORMAL',
    referenceId: params.referenceId ?? null,
    receiptImage: params.receiptImage ?? null,
    userId: params.userId ?? null,
    notes,
    createdAt: now,
  };
  db.stock_transactions.push(transaction);

  item.currentStock = newStock;
  item.status = computeInventoryStatus(newStock, item.minStock);
  item.lastRestocked = now;
  item.updatedAt = now;
  await save('stock_transactions', 'inventory_items');

  const menuItemUpdates = await afterStockChange(inventoryItemId);
  return { transaction, inventoryItem: { ...item }, warning, menuItemUpdates };
}

export async function stockOut(params: {
  inventoryItemId: string;
  quantity: number;
  reason?: StockTransactionReason;
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
  allowNegative?: boolean;
}) {
  await initDb();
  const { inventoryItemId, quantity, allowNegative = false } = params;
  if (!inventoryItemId || !quantity) throw new Error('inventoryItemId and quantity are required');
  if (!params.reason) throw new Error('reason is required for stock-out');
  if (quantity <= 0) throw new Error('Stock-out quantity must be greater than 0');

  const db = getDb();
  const item = db.inventory_items.find((i) => i.id === inventoryItemId);
  if (!item) throw new Error(`Inventory item ${inventoryItemId} not found`);

  const now = nowIso();
  const balanceBefore = round2(item.currentStock);
  let newStock = round2(balanceBefore - quantity);
  let discrepancy: number | undefined;
  let warning: string | undefined;
  let transactionStatus: 'NORMAL' | 'DISCREPANCY' = 'NORMAL';

  if (newStock < 0) {
    if (!allowNegative) {
      throw new Error(
        `Insufficient stock for ${item.name}. Available: ${item.currentStock} ${item.unit}, Requested: ${quantity} ${item.unit}`
      );
    }
    discrepancy = round2(Math.abs(newStock));
    warning = `Stock discrepancy: ${discrepancy} ${item.unit} exceeded system quantity for ${item.name}`;
    transactionStatus = 'DISCREPANCY';
  }

  const notes = discrepancy
    ? `${params.notes || ''}${params.notes ? '\n' : ''}Stock exceeded system quantity by ${discrepancy} ${
        item.unit
      }. Balance was ${balanceBefore} ${item.unit}, needed ${quantity} ${item.unit}.`
    : params.notes ?? null;

  const transaction: StockTransactionRecord = {
    id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    inventoryItemId,
    type: 'OUT',
    reason: params.reason,
    quantity,
    balanceBefore,
    balanceAfter: newStock,
    status: transactionStatus,
    referenceId: params.referenceId ?? null,
    receiptImage: params.receiptImage ?? null,
    userId: params.userId ?? null,
    notes,
    createdAt: now,
  };
  db.stock_transactions.push(transaction);

  item.currentStock = newStock;
  item.status = computeInventoryStatus(newStock, item.minStock);
  item.updatedAt = now;
  await save('stock_transactions', 'inventory_items');

  const menuItemUpdates = await afterStockChange(inventoryItemId);
  return { transaction, inventoryItem: { ...item }, discrepancy, warning, menuItemUpdates };
}

export async function adjustStock(params: {
  inventoryItemId: string;
  newStock: number;
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}) {
  await initDb();
  const { inventoryItemId, newStock } = params;
  if (!inventoryItemId || newStock === undefined) {
    throw new Error('inventoryItemId and newStock are required');
  }
  if (newStock < 0) throw new Error('Adjusted stock cannot be negative');

  const db = getDb();
  const item = db.inventory_items.find((i) => i.id === inventoryItemId);
  if (!item) throw new Error(`Inventory item ${inventoryItemId} not found`);

  const now = nowIso();
  const roundedNewStock = round2(newStock);
  const roundedCurrentStock = round2(item.currentStock);
  const difference = round2(roundedNewStock - roundedCurrentStock);
  const adjustmentType = difference >= 0 ? 'IN' : 'OUT';

  let transaction: StockTransactionRecord | null = null;
  if (difference !== 0) {
    transaction = {
      id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      inventoryItemId,
      type: adjustmentType,
      reason: 'ADJUSTMENT',
      quantity: Math.abs(difference),
      balanceBefore: roundedCurrentStock,
      balanceAfter: roundedNewStock,
      status: 'NORMAL',
      referenceId: params.referenceId ?? null,
      receiptImage: params.receiptImage ?? null,
      userId: params.userId ?? null,
      notes:
        params.notes ||
        `Manual adjustment: ${roundedCurrentStock} → ${roundedNewStock} ${item.unit}`,
      createdAt: now,
    };
    db.stock_transactions.push(transaction);
  }

  item.currentStock = roundedNewStock;
  item.status = computeInventoryStatus(roundedNewStock, item.minStock);
  item.updatedAt = now;
  await save('stock_transactions', 'inventory_items');

  const menuItemUpdates = await afterStockChange(inventoryItemId);
  return { transaction, inventoryItem: { ...item }, difference, menuItemUpdates };
}

// ----------------------------------------------------------------------------
// Bulk transactions
// ----------------------------------------------------------------------------

export async function bulkStockIn(params: {
  items: Array<{ inventoryItemId: string; quantity: number }>;
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}) {
  await initDb();
  const successful: Array<{ inventoryItemId: string; itemName: string; quantity: number; newStock: number }> = [];
  const failed: Array<{ inventoryItemId: string; itemName?: string; error: string }> = [];
  let totalAdded = 0;

  for (const item of params.items) {
    try {
      const result = await stockIn({
        inventoryItemId: item.inventoryItemId,
        quantity: item.quantity,
        reason: 'PURCHASE',
        referenceId: params.referenceId,
        receiptImage: params.receiptImage,
        userId: params.userId,
        notes: params.notes,
      });
      successful.push({
        inventoryItemId: item.inventoryItemId,
        itemName: result.inventoryItem.name,
        quantity: item.quantity,
        newStock: result.inventoryItem.currentStock,
      });
      totalAdded += item.quantity;
    } catch (error: any) {
      const inv = getDb().inventory_items.find((i) => i.id === item.inventoryItemId);
      failed.push({
        inventoryItemId: item.inventoryItemId,
        itemName: inv?.name,
        error: error?.message || 'Unknown error',
      });
    }
  }
  return { successful, failed, totalAdded };
}

export async function bulkStockOut(params: {
  items: Array<{ inventoryItemId: string; quantity: number }>;
  reason: StockTransactionReason;
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}) {
  await initDb();
  if (!params.reason) throw new Error('reason is required for stock-out');
  const successful: Array<{ inventoryItemId: string; itemName: string; quantity: number; newStock: number }> = [];
  const failed: Array<{ inventoryItemId: string; itemName?: string; error: string }> = [];
  let totalRemoved = 0;
  let discrepancies = 0;

  for (const item of params.items) {
    try {
      const result = await stockOut({
        inventoryItemId: item.inventoryItemId,
        quantity: item.quantity,
        reason: params.reason,
        referenceId: params.referenceId,
        receiptImage: params.receiptImage,
        userId: params.userId,
        notes: params.notes,
        allowNegative: true,
      });
      successful.push({
        inventoryItemId: item.inventoryItemId,
        itemName: result.inventoryItem.name,
        quantity: item.quantity,
        newStock: result.inventoryItem.currentStock,
      });
      totalRemoved += item.quantity;
      if (result.discrepancy) discrepancies++;
    } catch (error: any) {
      const inv = getDb().inventory_items.find((i) => i.id === item.inventoryItemId);
      failed.push({
        inventoryItemId: item.inventoryItemId,
        itemName: inv?.name,
        error: error?.message || 'Unknown error',
      });
    }
  }
  return { successful, failed, totalRemoved, discrepancies };
}

// ----------------------------------------------------------------------------
// Queries
// ----------------------------------------------------------------------------

export async function getTransactionHistory(inventoryItemId: string, limit = 50) {
  await initDb();
  return getDb()
    .stock_transactions.filter((t) => t.inventoryItemId === inventoryItemId)
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, limit)
    .map((t) => enrichTransaction(t));
}

export async function getAllTransactions(filters?: {
  type?: 'IN' | 'OUT';
  reason?: StockTransactionReason;
  startDate?: string;
  endDate?: string;
  limit?: number;
}) {
  await initDb();
  const { type, reason, startDate, endDate, limit = 100 } = filters || {};
  const start = startDate ? new Date(startDate).getTime() : null;
  const end = endDate ? new Date(endDate).getTime() : null;
  return getDb()
    .stock_transactions.filter((t) => {
      if (type && t.type !== type) return false;
      if (reason && t.reason !== reason) return false;
      const ts = new Date(t.createdAt).getTime();
      if (start !== null && ts < start) return false;
      if (end !== null && ts > end) return false;
      return true;
    })
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, limit)
    .map((t) => enrichTransaction(t));
}

export async function getAuditLogs(transactionId: string): Promise<StockAuditRecord[]> {
  await initDb();
  return getDb()
    .stock_transaction_metadata_audit.filter((a) => a.stockTransactionId === transactionId)
    .slice()
    .sort((a, b) => (a.changedAt < b.changedAt ? 1 : a.changedAt > b.changedAt ? -1 : 0));
}

export async function getTransaction(transactionId: string) {
  await initDb();
  const tx = getDb().stock_transactions.find((t) => t.id === transactionId);
  if (!tx) throw new Error(`Transaction ${transactionId} not found`);
  const auditLog = await getAuditLogs(transactionId);
  return { ...enrichTransaction(tx, true), auditLog };
}

export async function updateTransactionMetadata(
  transactionId: string,
  params: {
    notes?: string;
    referenceId?: string;
    receiptImage?: string;
    userId?: string;
  }
) {
  await initDb();
  const db = getDb();
  const tx = db.stock_transactions.find((t) => t.id === transactionId);
  if (!tx) throw new Error(`Transaction ${transactionId} not found`);

  const now = nowIso();
  const auditLogs: StockAuditRecord[] = [];

  if (params.notes !== undefined && params.notes !== tx.notes) {
    auditLogs.push({
      id: `stma_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      stockTransactionId: transactionId,
      field: 'notes',
      oldValue: tx.notes,
      newValue: params.notes,
      changedBy: params.userId ?? null,
      changedAt: now,
    });
    tx.notes = params.notes;
  }
  if (params.referenceId !== undefined && params.referenceId !== tx.referenceId) {
    auditLogs.push({
      id: `stma_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      stockTransactionId: transactionId,
      field: 'referenceId',
      oldValue: tx.referenceId,
      newValue: params.referenceId,
      changedBy: params.userId ?? null,
      changedAt: now,
    });
    tx.referenceId = params.referenceId;
  }
  if (params.receiptImage !== undefined && params.receiptImage !== tx.receiptImage) {
    auditLogs.push({
      id: `stma_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      stockTransactionId: transactionId,
      field: 'receiptImage',
      oldValue: tx.receiptImage,
      newValue: params.receiptImage,
      changedBy: params.userId ?? null,
      changedAt: now,
    });
    tx.receiptImage = params.receiptImage;
  }

  if (auditLogs.length === 0) {
    return { transaction: enrichTransaction(tx, true), auditLogs: [] };
  }
  db.stock_transaction_metadata_audit.push(...auditLogs);
  await save('stock_transactions', 'stock_transaction_metadata_audit');
  return { transaction: enrichTransaction(tx, true), auditLogs };
}
