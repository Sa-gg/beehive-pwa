import { callLocal } from './localCall';
import * as addonsService from '../../local/services/addons.service';

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type MenuItemType = 'BASE' | 'ADDON' | 'DRINK';

export interface VariantDTO {
  id: string;
  menuItemId: string;
  name: string;
  priceDelta: number;
  isDefault: boolean;
  sortOrder: number;
  isActive: boolean;
  outOfStock: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVariantDTO {
  menuItemId: string;
  name: string;
  priceDelta: number;
  isDefault?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateVariantDTO {
  name?: string;
  priceDelta?: number;
  isDefault?: boolean;
  sortOrder?: number;
  isActive?: boolean;
  outOfStock?: boolean;
}

export interface AddonItemDTO {
  id: string;
  name: string;
  price: number;
  image: string | null;
  description: string | null;
  available?: boolean;
}

export interface MenuItemAddonLinkDTO {
  id: string;
  baseItemId: string;
  addonItemId: string;
  maxQuantity: number;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  addon_item?: AddonItemDTO;
}

export interface CreateAddonLinkDTO {
  baseItemId: string;
  addonItemId: string;
  maxQuantity?: number;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateAddonLinkDTO {
  maxQuantity?: number;
  sortOrder?: number;
  isActive?: boolean;
}

export interface CreateAddonMenuItemDTO {
  name: string;
  categoryId: string;
  price: number;
  cost?: number;
  image?: string;
  description?: string;
  available?: boolean;
  prepTime?: number;
}

export interface MenuItemWithAddonsDTO {
  id: string;
  name: string;
  price: number;
  cost: number | null;
  image: string | null;
  description: string | null;
  available: boolean;
  featured: boolean;
  prepTime: number | null;
  nutrients: string | null;
  moodBenefits: string | null;
  itemType: MenuItemType;
  categoryId: string;
  category?: {
    id: string;
    name: string;
    displayName: string;
  };
  variants?: VariantDTO[];
  allowed_addons?: Array<{
    id: string;
    maxQuantity: number;
    sortOrder: number;
    addon_item: AddonItemDTO;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItemAddonDTO {
  addonItemId: string;
  quantity: number;
  unitPrice: number;
}

export interface PricedAddonDTO {
  addonItemId: string;
  addonName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface PricedOrderItemDTO {
  menuItemId: string;
  menuItemName: string;
  basePrice: number;
  quantity: number;
  variantId: string | null;
  variantName: string | null;
  variantPriceDelta: number;
  addons: PricedAddonDTO[];
  addonTotal: number;
  unitPrice: number;
  subtotal: number;
}

export interface CalculatePriceResponse {
  items: PricedOrderItemDTO[];
  subtotal: number;
}

// ============================================================================
// API FUNCTIONS (local IndexedDB-backed)
// ============================================================================

export const addonsApi = {
  // ============================================================================
  // VARIANTS
  // ============================================================================

  createVariant: async (data: CreateVariantDTO): Promise<VariantDTO> => {
    return callLocal(async () => (await addonsService.createVariant(data)) as unknown as VariantDTO);
  },

  createBulkVariants: async (
    menuItemId: string,
    variants: Array<{ name: string; priceDelta: number; isDefault?: boolean }>
  ): Promise<{ created: number }> => {
    return callLocal(() => addonsService.createBulkVariants(menuItemId, variants));
  },

  updateVariant: async (id: string, data: UpdateVariantDTO): Promise<VariantDTO> => {
    return callLocal(async () => (await addonsService.updateVariant(id, data)) as unknown as VariantDTO);
  },

  deleteVariant: async (id: string): Promise<void> => {
    return callLocal(async () => {
      await addonsService.deleteVariant(id);
    });
  },

  getVariantsByMenuItem: async (menuItemId: string, includeInactive = false): Promise<VariantDTO[]> => {
    return callLocal(async () => (await addonsService.getVariantsByMenuItem(menuItemId, includeInactive)) as unknown as VariantDTO[]);
  },

  // ============================================================================
  // ADD-ON LINKS
  // ============================================================================

  linkAddonToBaseItem: async (data: CreateAddonLinkDTO): Promise<MenuItemAddonLinkDTO> => {
    return callLocal(async () =>
      (await addonsService.linkAddonToBaseItem(data)) as unknown as MenuItemAddonLinkDTO
    );
  },

  bulkLinkAddons: async (baseItemId: string, addonItemIds: string[]): Promise<{ linked: number }> => {
    return callLocal(() => addonsService.bulkLinkAddons(baseItemId, addonItemIds));
  },

  updateAddonLink: async (id: string, data: UpdateAddonLinkDTO): Promise<MenuItemAddonLinkDTO> => {
    return callLocal(async () =>
      (await addonsService.updateAddonLink(id, data)) as unknown as MenuItemAddonLinkDTO
    );
  },

  unlinkAddon: async (id: string): Promise<void> => {
    return callLocal(() => addonsService.unlinkAddon(id));
  },

  getAddonsForBaseItem: async (baseItemId: string, includeInactive = false): Promise<MenuItemAddonLinkDTO[]> => {
    return callLocal(async () =>
      (await addonsService.getAddonsForBaseItem(baseItemId, includeInactive)) as unknown as MenuItemAddonLinkDTO[]
    );
  },

  // ============================================================================
  // ADD-ON MENU ITEMS
  // ============================================================================

  createAddonMenuItem: async (data: CreateAddonMenuItemDTO): Promise<AddonItemDTO> => {
    return callLocal(async () =>
      (await addonsService.createAddonMenuItem(data)) as unknown as AddonItemDTO
    );
  },

  getAllAddonMenuItems: async (includeUnavailable = false): Promise<AddonItemDTO[]> => {
    return callLocal(async () =>
      (await addonsService.getAllAddonMenuItems(includeUnavailable)) as unknown as AddonItemDTO[]
    );
  },

  // ============================================================================
  // EXTENDED QUERIES
  // ============================================================================

  getMenuItemWithAddons: async (menuItemId: string): Promise<MenuItemWithAddonsDTO | null> => {
    return callLocal(async () =>
      (await addonsService.getMenuItemWithAddons(menuItemId)) as unknown as MenuItemWithAddonsDTO | null
    );
  },

  getMenuItemsForBrowsing: async (filters?: {
    categoryId?: string;
    available?: boolean;
    featured?: boolean;
    search?: string;
  }): Promise<MenuItemWithAddonsDTO[]> => {
    return callLocal(async () =>
      (await addonsService.getMenuItemsForBrowsing(filters)) as unknown as MenuItemWithAddonsDTO[]
    );
  },

  // ============================================================================
  // PRICE CALCULATION
  // ============================================================================

  calculatePrice: async (
    items: Array<{
      menuItemId: string;
      quantity: number;
      variantId?: string;
      addons?: Array<{
        addonItemId: string;
        quantity: number;
      }>;
    }>
  ): Promise<CalculatePriceResponse> => {
    return callLocal(async () =>
      (await addonsService.calculatePrice(items)) as unknown as CalculatePriceResponse
    );
  },
};

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Calculate order item subtotal locally (for UI responsiveness)
 * Formula: (basePrice + variantDelta + SUM(addon.price * addon.qty)) * quantity
 */
export function calculateOrderItemSubtotal(params: {
  basePrice: number;
  variantPriceDelta?: number;
  addons?: Array<{ unitPrice: number; quantity: number }>;
  quantity: number;
}): number {
  const addonTotal = (params.addons || []).reduce(
    (sum, addon) => sum + addon.unitPrice * addon.quantity,
    0
  );
  const unitPrice = params.basePrice + (params.variantPriceDelta || 0) + addonTotal;
  return unitPrice * params.quantity;
}

/**
 * Format add-on display name with quantity
 */
export function formatAddonDisplay(addon: { name: string; quantity: number; unitPrice: number }): string {
  if (addon.quantity === 1) {
    return `+ ${addon.name} (₱${addon.unitPrice.toFixed(2)})`;
  }
  return `+ ${addon.name} ×${addon.quantity} (₱${(addon.unitPrice * addon.quantity).toFixed(2)})`;
}
