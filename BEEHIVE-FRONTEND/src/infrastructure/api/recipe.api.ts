import { callLocal } from './localCall';
import * as recipesService from '../../local/services/recipes.service';

export interface MenuItemIngredient {
  id: string;
  menuItemId: string;
  inventoryItemId: string;
  variantId: string | null;
  quantity: number;
  inventory_item: {
    id: string;
    name: string;
    unit: string;
    currentStock: number;
    minStock: number;
    status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'DISCREPANCY';
    category?: string;
  };
  variant?: {
    id: string;
    name: string;
  } | null;
}

export interface RecipeIngredient {
  inventoryItemId: string;
  quantity: number;
  variantId?: string | null;
}

export const recipeApi = {
  // Add ingredient to recipe (supports variant-specific)
  addIngredient: async (menuItemId: string, inventoryItemId: string, quantity: number, variantId?: string | null) => {
    return callLocal(() =>
      recipesService.addIngredient({ menuItemId, inventoryItemId, quantity, variantId: variantId || null })
    );
  },

  // Remove ingredient from recipe (supports variant-specific)
  removeIngredient: async (menuItemId: string, inventoryItemId: string, variantId?: string | null) => {
    return callLocal(() =>
      recipesService.removeIngredient(menuItemId, inventoryItemId, variantId || null)
    );
  },

  // Get recipe for a menu item (supports variant filtering)
  getRecipe: async (menuItemId: string, variantId?: string | null, includeAll?: boolean) => {
    return callLocal(async () => {
      const res = await recipesService.getRecipe(menuItemId, variantId, includeAll);
      return res.data as unknown as MenuItemIngredient[];
    });
  },

  // Get effective recipe (base + variant overrides merged)
  getEffectiveRecipe: async (menuItemId: string, variantId?: string | null) => {
    return callLocal(async () => {
      const res = await recipesService.getEffectiveRecipe(menuItemId, variantId);
      return res.data as unknown as MenuItemIngredient[];
    });
  },

  // Update entire recipe
  updateRecipe: async (menuItemId: string, ingredients: RecipeIngredient[]) => {
    return callLocal(() => recipesService.updateRecipe(menuItemId, ingredients));
  },

  // Check menu item availability
  checkAvailability: async (menuItemId: string) => {
    return callLocal(async () => (await recipesService.checkMenuItemAvailability(menuItemId)).data);
  },

  // Calculate menu item cost
  calculateCost: async (menuItemId: string) => {
    return callLocal(async () => (await recipesService.calculateMenuItemCost(menuItemId)).data);
  },

  // Get menu items using a specific ingredient
  getMenuItemsUsingIngredient: async (inventoryItemId: string) => {
    return callLocal(async () => (await recipesService.getMenuItemsUsingIngredient(inventoryItemId)).data);
  },

  // Get maximum servings for all menu items (for POS stock display)
  getAllMaxServings: async (): Promise<Record<string, number>> => {
    return callLocal(async () => (await recipesService.getAllMaxServings()).data);
  },

  // Get maximum servings accounting for cart items (shared ingredients)
  getMaxServingsWithCart: async (
    cartItems: Array<{ menuItemId: string; quantity: number }>
  ): Promise<Record<string, number>> => {
    return callLocal(async () => (await recipesService.getMaxServingsWithCart(cartItems)).data);
  },

  // Get maximum servings for a single menu item
  getMaxServings: async (menuItemId: string): Promise<number> => {
    return callLocal(async () => (await recipesService.getMaxServings(menuItemId)).data.maxServings);
  },

  // Get menu items with low stock ingredients
  getMenuItemsWithLowStock: async () => {
    return callLocal(async () => (await recipesService.getMenuItemsWithLowStock()).data);
  },

  // Get variant-specific max servings for a single menu item
  getVariantServings: async (menuItemId: string): Promise<Record<string, number>> => {
    return callLocal(async () => (await recipesService.getVariantServings(menuItemId)).data);
  },

  // Get variant-specific max servings WITH cart items considered
  getVariantServingsWithCart: async (
    menuItemId: string,
    cartItems: Array<{ menuItemId: string; variantId?: string | null; quantity: number }>
  ): Promise<Record<string, number>> => {
    return callLocal(async () => (await recipesService.getVariantServingsWithCart(menuItemId, cartItems)).data);
  },

  // Get variant-specific max servings for ALL menu items that have variants
  getAllVariantServings: async (): Promise<Record<string, Record<string, number>>> => {
    return callLocal(async () => (await recipesService.getAllVariantServings()).data);
  },
};
