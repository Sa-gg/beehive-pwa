import { callLocal } from './localCall';
import * as stockService from '../../local/services/stockTransactions.service';

export interface StockTransaction {
  id: string;
  inventoryItemId: string;
  type: 'IN' | 'OUT';
  reason: 'PURCHASE' | 'ORDER' | 'WASTE' | 'ADJUSTMENT' | 'RECONCILIATION' | 'VOID' | 'CREATED' | 'EDITED' | 'DELETED';
  quantity: number;
  balanceBefore?: number;
  balanceAfter?: number;
  status: 'NORMAL' | 'DISCREPANCY';
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
  createdAt: string;
  inventory_item?: {
    name: string;
    unit: string;
    category?: string;
  };
}

export interface StockInParams {
  inventoryItemId: string;
  quantity: number;
  reason?: 'PURCHASE' | 'RECONCILIATION';
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}

export interface StockOutParams {
  inventoryItemId: string;
  quantity: number;
  reason: 'ORDER' | 'WASTE' | 'ADJUSTMENT';
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}

export interface AdjustStockParams {
  inventoryItemId: string;
  newStock: number;
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}

export interface UpdateTransactionMetadataParams {
  notes?: string;
  referenceId?: string;
  receiptImage?: string;
}

export interface TransactionMetadataAuditLog {
  id: string;
  transactionId: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  changedBy: string | null;
  changedAt: string;
}

export interface BulkStockItem {
  inventoryItemId: string;
  quantity: number;
}

export interface BulkStockInParams {
  items: BulkStockItem[];
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}

export interface BulkStockOutParams {
  items: BulkStockItem[];
  reason: 'WASTE' | 'ADJUSTMENT';
  referenceId?: string;
  receiptImage?: string;
  userId?: string;
  notes?: string;
}

export interface BulkStockResult {
  successful: Array<{ inventoryItemId: string; itemName: string; quantity: number; newStock: number }>;
  failed: Array<{ inventoryItemId: string; itemName?: string; error: string }>;
  totalAdded?: number;
  totalRemoved?: number;
  discrepancies?: number;
}

const asTransactions = async (p: Promise<unknown>) => (await p) as unknown as StockTransaction[];

export const stockTransactionApi = {
  // Stock-In: Add inventory
  stockIn: async (params: StockInParams) => {
    return callLocal(() => stockService.stockIn(params));
  },

  // Stock-Out: Remove inventory
  stockOut: async (params: StockOutParams) => {
    return callLocal(() => stockService.stockOut(params));
  },

  // Adjust Stock: Manual adjustment
  adjustStock: async (params: AdjustStockParams) => {
    return callLocal(() => stockService.adjustStock(params));
  },

  // Bulk Stock-In: Add inventory to multiple items
  bulkStockIn: async (params: BulkStockInParams): Promise<BulkStockResult> => {
    return callLocal(async () => (await stockService.bulkStockIn(params)) as BulkStockResult);
  },

  // Bulk Stock-Out: Remove inventory from multiple items
  bulkStockOut: async (params: BulkStockOutParams): Promise<BulkStockResult> => {
    return callLocal(async () => (await stockService.bulkStockOut(params)) as BulkStockResult);
  },

  // Get transaction history for an inventory item
  getTransactionHistory: async (inventoryItemId: string, limit = 50) => {
    return callLocal(async () => asTransactions(stockService.getTransactionHistory(inventoryItemId, limit)));
  },

  // Get all transactions with filters
  getAllTransactions: async (filters?: {
    type?: 'IN' | 'OUT';
    reason?: 'PURCHASE' | 'ORDER' | 'WASTE' | 'ADJUSTMENT' | 'RECONCILIATION';
    startDate?: string;
    endDate?: string;
    limit?: number;
  }) => {
    return callLocal(async () => asTransactions(stockService.getAllTransactions(filters)));
  },

  // Get single transaction with audit log
  getTransaction: async (transactionId: string) => {
    return callLocal(async () => {
      const tx = await stockService.getTransaction(transactionId);
      return tx as unknown as StockTransaction & { auditLog?: TransactionMetadataAuditLog[] };
    });
  },

  // Update transaction metadata (receipt, reference, notes) - does NOT create new transaction
  updateTransactionMetadata: async (transactionId: string, params: UpdateTransactionMetadataParams) => {
    return callLocal(() => stockService.updateTransactionMetadata(transactionId, params));
  },

  // Get audit logs for a transaction
  getAuditLogs: async (transactionId: string) => {
    return callLocal(async () => {
      const logs = await stockService.getAuditLogs(transactionId);
      return logs.map((l) => ({
        id: l.id,
        transactionId: l.stockTransactionId,
        field: l.field,
        oldValue: l.oldValue,
        newValue: l.newValue,
        changedBy: l.changedBy,
        changedAt: l.changedAt,
      }));
    });
  },
};
