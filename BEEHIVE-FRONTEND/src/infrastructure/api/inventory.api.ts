import { callLocal } from './localCall';
import * as inventoryService from '../../local/services/inventory.service';

export interface InventoryItemDTO {
  id: string;
  name: string;
  category: 'INGREDIENTS' | 'BEVERAGES' | 'PACKAGING' | 'SUPPLIES';
  currentStock: number;
  minStock: number;
  maxStock: number;
  unit: string;
  costPerUnit: number;
  supplier: string;
  status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'DISCREPANCY';
  restockFrequencyDays: number | null;
  lastRestocked: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateInventoryItemRequest {
  name: string;
  category: 'INGREDIENTS' | 'BEVERAGES' | 'PACKAGING' | 'SUPPLIES';
  currentStock: number;
  minStock: number;
  maxStock: number;
  unit: string;
  costPerUnit: number;
  supplier: string;
  restockFrequencyDays?: number;
}

export interface UpdateInventoryItemRequest {
  name?: string;
  category?: 'INGREDIENTS' | 'BEVERAGES' | 'PACKAGING' | 'SUPPLIES';
  currentStock?: number;
  minStock?: number;
  maxStock?: number;
  unit?: string;
  costPerUnit?: number;
  supplier?: string;
  restockFrequencyDays?: number;
}

export interface InventoryStats {
  totalItems: number;
  lowStock: number;
  outOfStock: number;
  discrepancy?: number;
  totalValue: number;
}

type RawInventoryItem = inventoryService.InventoryItemDTO;

function toDTO(item: RawInventoryItem): InventoryItemDTO {
  return {
    ...item,
    createdAt: new Date(item.createdAt),
    updatedAt: new Date(item.updatedAt),
    lastRestocked: item.lastRestocked ? new Date(item.lastRestocked) : null,
  };
}

export const inventoryApi = {
  async getAll(filters?: { category?: string; status?: string; search?: string }): Promise<InventoryItemDTO[]> {
    return callLocal(async () => (await inventoryService.getAll(filters)).map(toDTO));
  },

  async getById(id: string): Promise<InventoryItemDTO> {
    return callLocal(async () => toDTO(await inventoryService.getById(id)));
  },

  async create(data: CreateInventoryItemRequest): Promise<InventoryItemDTO> {
    return callLocal(async () => toDTO(await inventoryService.create(data)));
  },

  async update(id: string, data: UpdateInventoryItemRequest): Promise<InventoryItemDTO> {
    return callLocal(async () => toDTO(await inventoryService.update(id, data)));
  },

  async updateStock(id: string, stock: number): Promise<InventoryItemDTO> {
    return callLocal(async () => toDTO(await inventoryService.updateStock(id, stock)));
  },

  async delete(id: string, reason?: string): Promise<void> {
    return callLocal(() => inventoryService.remove(id, reason));
  },

  async getStats(): Promise<InventoryStats> {
    return callLocal(() => inventoryService.getStats());
  },

  async getAlerts(): Promise<{
    lowStock: InventoryItemDTO[];
    outOfStock: InventoryItemDTO[];
    total: number;
  }> {
    return callLocal(async () => {
      const alerts = await inventoryService.getAlerts();
      return {
        lowStock: alerts.lowStock.map(toDTO),
        outOfStock: alerts.outOfStock.map(toDTO),
        total: alerts.total,
      };
    });
  },
};
