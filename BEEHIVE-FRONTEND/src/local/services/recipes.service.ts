// ============================================================================
// Recipes & ingredient availability — port of BEEHIVE-BACKEND recipe.service.ts
// ============================================================================

import { getDb, initDb, save } from '../db';
import { nowIso, type IngredientRecord, type InventoryItemRecord } from '../types';

const STAMP = 'mii';

function round6(value: number): number {
  return Math.round(value * 1000000) / 1000000;
}

function enrichIngredient(ing: IngredientRecord) {
  const db = getDb();
  const inv = db.inventory_items.find((i) => i.id === ing.inventoryItemId);
  const variant = ing.variantId ? db.menu_item_variants.find((v) => v.id === ing.variantId) : null;
  const item = db.menu_items.find((m) => m.id === ing.menuItemId);
  return {
    id: ing.id,
    menuItemId: ing.menuItemId,
    inventoryItemId: ing.inventoryItemId,
    variantId: ing.variantId,
    quantity: ing.quantity,
    createdAt: ing.createdAt,
    updatedAt: ing.updatedAt,
    menu_item: item ? { name: item.name, categoryId: item.categoryId } : undefined,
    inventory_item: inv
      ? {
          id: inv.id,
          name: inv.name,
          unit: inv.unit,
          currentStock: inv.currentStock,
          minStock: inv.minStock,
          status: inv.status,
          category: inv.category,
        }
      : undefined,
    variant: variant ? { id: variant.id, name: variant.name } : null,
  };
}

// ----------------------------------------------------------------------------
// Core reads
// ----------------------------------------------------------------------------

/** Exact recipe rows: variantId null = base recipe, or a specific variant. */
export function getRecipeRecords(menuItemId: string, variantId?: string | null, includeAll = false): IngredientRecord[] {
  const rows = getDb().menu_item_ingredients.filter((i) => i.menuItemId === menuItemId);
  if (includeAll) return rows;
  const target = variantId || null;
  return rows.filter((i) => (i.variantId ?? null) === target);
}

/** Effective recipe = base ingredients overridden by variant-specific ones. */
export function getEffectiveRecipeRecords(menuItemId: string, variantId?: string | null): IngredientRecord[] {
  const all = getDb().menu_item_ingredients.filter((i) => i.menuItemId === menuItemId);
  const base = all.filter((i) => (i.variantId ?? null) === null);
  if (!variantId) return base;
  const variantRows = all.filter((i) => i.variantId === variantId);
  const overridden = new Set(variantRows.map((v) => v.inventoryItemId));
  return [...base.filter((b) => !overridden.has(b.inventoryItemId)), ...variantRows];
}

// ----------------------------------------------------------------------------
// Ingredient CRUD
// ----------------------------------------------------------------------------

export async function addIngredient(data: {
  menuItemId: string;
  inventoryItemId: string;
  quantity: number;
  variantId?: string | null;
}) {
  await initDb();
  const { menuItemId, inventoryItemId, quantity } = data;
  const variantId = data.variantId || null;
  if (quantity === undefined || quantity === null || Number.isNaN(Number(quantity)) || Number(quantity) <= 0) {
    throw new Error('Ingredient quantity must be greater than 0');
  }
  const qty = Number(quantity);
  const db = getDb();
  const menuItem = db.menu_items.find((m) => m.id === menuItemId);
  if (!menuItem) throw new Error(`Menu item ${menuItemId} not found`);
  const inventoryItem = db.inventory_items.find((i) => i.id === inventoryItemId);
  if (!inventoryItem) throw new Error(`Inventory item ${inventoryItemId} not found`);
  if (variantId) {
    const variant = db.menu_item_variants.find((v) => v.id === variantId);
    if (!variant) throw new Error(`Variant ${variantId} not found`);
    if (variant.menuItemId !== menuItemId) {
      throw new Error(`Variant ${variantId} does not belong to menu item ${menuItemId}`);
    }
  }

  const existing = db.menu_item_ingredients.find(
    (i) =>
      i.menuItemId === menuItemId &&
      i.inventoryItemId === inventoryItemId &&
      (i.variantId ?? null) === variantId
  );
  const now = nowIso();
  if (existing) {
    existing.quantity = qty;
    existing.updatedAt = now;
  } else {
    db.menu_item_ingredients.push({
      id: `${STAMP}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      menuItemId,
      inventoryItemId,
      variantId,
      quantity: qty,
      createdAt: now,
      updatedAt: now,
    });
  }
  await save('menu_item_ingredients');
  const saved = db.menu_item_ingredients.find(
    (i) =>
      i.menuItemId === menuItemId &&
      i.inventoryItemId === inventoryItemId &&
      (i.variantId ?? null) === variantId
  )!;
  return { success: true, data: enrichIngredient(saved), message: 'Ingredient added to recipe successfully' };
}

export async function removeIngredient(
  menuItemId: string,
  inventoryItemId: string,
  variantId?: string | null
) {
  await initDb();
  const db = getDb();
  const target = variantId || null;
  const index = db.menu_item_ingredients.findIndex(
    (i) =>
      i.menuItemId === menuItemId &&
      i.inventoryItemId === inventoryItemId &&
      (i.variantId ?? null) === target
  );
  if (index === -1) throw new Error('Ingredient not found in recipe');
  db.menu_item_ingredients.splice(index, 1);
  await save('menu_item_ingredients');
  return { success: true, message: 'Ingredient removed from recipe successfully' };
}

export async function getRecipe(menuItemId: string, variantId?: string | null, includeAll?: boolean) {
  await initDb();
  const rows = getRecipeRecords(menuItemId, variantId, includeAll);
  const data = rows
    .map(enrichIngredient)
    .sort((a, b) => (a.inventory_item?.name || '').localeCompare(b.inventory_item?.name || ''));
  return { success: true, data };
}

export async function getEffectiveRecipe(menuItemId: string, variantId?: string | null) {
  await initDb();
  const data = getEffectiveRecipeRecords(menuItemId, variantId).map(enrichIngredient);
  return { success: true, data };
}

export async function updateRecipe(
  menuItemId: string,
  ingredients: Array<{ inventoryItemId: string; quantity: number }>
) {
  await initDb();
  if (!Array.isArray(ingredients)) throw new Error('ingredients array is required');
  const db = getDb();
  const now = nowIso();
  // Replace all ingredients for this menu item (base recipe), same as backend
  db.menu_item_ingredients = db.menu_item_ingredients.filter((i) => i.menuItemId !== menuItemId);
  const created: IngredientRecord[] = [];
  for (const ing of ingredients) {
    if (!db.inventory_items.some((i) => i.id === ing.inventoryItemId)) {
      throw new Error(`Inventory item ${ing.inventoryItemId} not found`);
    }
    if (!ing.quantity || Number(ing.quantity) <= 0) {
      throw new Error('Ingredient quantity must be greater than 0');
    }
    const record: IngredientRecord = {
      id: `${STAMP}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      menuItemId,
      inventoryItemId: ing.inventoryItemId,
      variantId: null,
      quantity: Number(ing.quantity),
      createdAt: now,
      updatedAt: now,
    };
    db.menu_item_ingredients.push(record);
    created.push(record);
  }
  await save('menu_item_ingredients');
  return { success: true, data: created.map(enrichIngredient), message: 'Recipe updated successfully' };
}

export async function getMenuItemsUsingIngredient(inventoryItemId: string) {
  await initDb();
  const db = getDb();
  const ids = new Set(
    db.menu_item_ingredients.filter((i) => i.inventoryItemId === inventoryItemId).map((i) => i.menuItemId)
  );
  return {
    success: true,
    data: db.menu_items
      .filter((m) => ids.has(m.id))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((m) => ({ id: m.id, name: m.name, categoryId: m.categoryId, available: m.available })),
  };
}

export async function checkMenuItemAvailability(menuItemId: string) {
  await initDb();
  const db = getDb();
  const ingredients = db.menu_item_ingredients.filter((i) => i.menuItemId === menuItemId);
  const missingIngredients: Array<{ name: string; required: number; available: number; unit: string }> = [];
  for (const ingredient of ingredients) {
    const inv = db.inventory_items.find((i) => i.id === ingredient.inventoryItemId);
    if (inv && inv.currentStock < ingredient.quantity) {
      missingIngredients.push({
        name: inv.name,
        required: ingredient.quantity,
        available: inv.currentStock,
        unit: inv.unit,
      });
    }
  }
  return {
    success: true,
    data: { available: missingIngredients.length === 0, missingIngredients },
  };
}

export async function calculateMenuItemCost(menuItemId: string) {
  await initDb();
  const db = getDb();
  const ingredients = db.menu_item_ingredients.filter((i) => i.menuItemId === menuItemId);
  const cost = ingredients.reduce((total, ingredient) => {
    const inv = db.inventory_items.find((i) => i.id === ingredient.inventoryItemId);
    return total + ingredient.quantity * (inv?.costPerUnit ?? 0);
  }, 0);
  return { success: true, data: { cost } };
}

export async function getMenuItemsWithLowStock() {
  await initDb();
  const db = getDb();
  type Group = {
    menuItem: { id: string; name: string; categoryId: string; available: boolean };
    lowStockIngredients: Array<{
      name: string;
      currentStock: number;
      minStock: number;
      unit: string;
      status: string;
    }>;
  };
  const grouped = new Map<string, Group>();
  for (const ing of db.menu_item_ingredients) {
    const inv = db.inventory_items.find((i) => i.id === ing.inventoryItemId);
    if (!inv || (inv.status !== 'LOW_STOCK' && inv.status !== 'OUT_OF_STOCK')) continue;
    const menuItem = db.menu_items.find((m) => m.id === ing.menuItemId);
    if (!menuItem) continue;
    if (!grouped.has(menuItem.id)) {
      grouped.set(menuItem.id, {
        menuItem: {
          id: menuItem.id,
          name: menuItem.name,
          categoryId: menuItem.categoryId,
          available: menuItem.available,
        },
        lowStockIngredients: [],
      });
    }
    grouped.get(menuItem.id)!.lowStockIngredients.push({
      name: inv.name,
      currentStock: inv.currentStock,
      minStock: inv.minStock,
      unit: inv.unit,
      status: inv.status,
    });
  }
  return {
    success: true,
    data: Array.from(grouped.values()).sort((a, b) => a.menuItem.name.localeCompare(b.menuItem.name)),
  };
}

// ----------------------------------------------------------------------------
// Max servings calculations (accounting for PREPARING orders & cart)
// ----------------------------------------------------------------------------

function getPreparingOrdersData() {
  const db = getDb();
  const preparingOrders = db.orders.filter((o) => o.status === 'PREPARING');
  const itemsByOrder = new Map<string, typeof db.order_items>();
  for (const item of db.order_items) {
    if (!itemsByOrder.has(item.orderId)) itemsByOrder.set(item.orderId, []);
    itemsByOrder.get(item.orderId)!.push(item);
  }
  return preparingOrders.map((o) => ({ order: o, items: itemsByOrder.get(o.id) || [] }));
}

/** Reserved inventory quantities from PREPARING orders using effective recipes. */
function computeReservedFromPreparing(): Map<string, number> {
  const reserved = new Map<string, number>();
  for (const { items } of getPreparingOrdersData()) {
    for (const item of items) {
      const recipe = getEffectiveRecipeRecords(item.menuItemId, item.variantId);
      for (const ing of recipe) {
        reserved.set(ing.inventoryItemId, (reserved.get(ing.inventoryItemId) || 0) + ing.quantity * item.quantity);
      }
    }
  }
  return reserved;
}

/** Reserved inventory quantities from PREPARING orders + cart items (effective recipes). */
function computeReserved(preparingPlusCart?: Array<{ menuItemId: string; variantId?: string | null; quantity: number }>): Map<string, number> {
  const reserved = computeReservedFromPreparing();
  if (preparingPlusCart) {
    for (const cartItem of preparingPlusCart) {
      const recipe = getEffectiveRecipeRecords(cartItem.menuItemId, cartItem.variantId ?? null);
      for (const ing of recipe) {
        reserved.set(ing.inventoryItemId, (reserved.get(ing.inventoryItemId) || 0) + ing.quantity * cartItem.quantity);
      }
    }
  }
  return reserved;
}

function inventoryStockMap(): Map<string, number> {
  const map = new Map<string, number>();
  for (const inv of getDb().inventory_items) map.set(inv.id, inv.currentStock);
  return map;
}

function servingsFromRecipe(
  recipe: Array<{ inventoryItemId: string; quantity: number }>,
  reserved: Map<string, number>,
  stock: Map<string, number>
): number {
  if (recipe.length === 0) return -1;
  let maxServings = Infinity;
  for (const ing of recipe) {
    if (ing.quantity > 0) {
      const currentStock = stock.get(ing.inventoryItemId) ?? 0;
      const reservedQty = reserved.get(ing.inventoryItemId) || 0;
      const available = Math.max(0, currentStock - reservedQty);
      const rawServings = round6(available / ing.quantity);
      maxServings = Math.min(maxServings, Math.floor(rawServings));
    }
  }
  return maxServings === Infinity ? -1 : maxServings;
}

/**
 * All menu item max servings. Mirrors backend: uses every ingredient row of
 * the menu item and reserves ingredients from PREPARING orders (variant-agnostic).
 */
function computeAllMenuItemServings(cartItems?: Array<{ menuItemId: string; quantity: number }>): Map<string, number> {
  const db = getDb();
  const allIngredients = db.menu_item_ingredients;
  if (allIngredients.length === 0) return new Map();

  // Quantity per menu item from PREPARING orders (+ cart)
  const qtyByMenuItem = new Map<string, number>();
  for (const { items } of getPreparingOrdersData()) {
    for (const item of items) {
      qtyByMenuItem.set(item.menuItemId, (qtyByMenuItem.get(item.menuItemId) || 0) + item.quantity);
    }
  }
  if (cartItems) {
    for (const ci of cartItems) {
      qtyByMenuItem.set(ci.menuItemId, (qtyByMenuItem.get(ci.menuItemId) || 0) + ci.quantity);
    }
  }

  // Reserved per inventory item (variant-agnostic like backend)
  const reserved = new Map<string, number>();
  for (const ing of allIngredients) {
    const qty = qtyByMenuItem.get(ing.menuItemId) || 0;
    if (qty > 0) {
      reserved.set(ing.inventoryItemId, (reserved.get(ing.inventoryItemId) || 0) + ing.quantity * qty);
    }
  }

  const stock = inventoryStockMap();
  const ingredientsByMenuItem = new Map<string, Array<{ quantity: number; stock: number }>>();
  for (const ing of allIngredients) {
    if (!ingredientsByMenuItem.has(ing.menuItemId)) ingredientsByMenuItem.set(ing.menuItemId, []);
    const reservedQty = reserved.get(ing.inventoryItemId) || 0;
    const availableStock = Math.max(0, (stock.get(ing.inventoryItemId) ?? 0) - reservedQty);
    ingredientsByMenuItem.get(ing.menuItemId)!.push({ quantity: ing.quantity, stock: availableStock });
  }

  const result = new Map<string, number>();
  for (const [menuItemId, ingredients] of ingredientsByMenuItem) {
    if (ingredients.length === 0) {
      result.set(menuItemId, -1);
      continue;
    }
    let maxServings = Infinity;
    for (const ing of ingredients) {
      if (ing.quantity > 0) {
        maxServings = Math.min(maxServings, Math.floor(round6(ing.stock / ing.quantity)));
      }
    }
    result.set(menuItemId, maxServings === Infinity ? -1 : maxServings);
  }
  return result;
}

export async function getAllMaxServings() {
  await initDb();
  const map = computeAllMenuItemServings();
  const data: Record<string, number> = {};
  map.forEach((v, k) => {
    data[k] = v;
  });
  return { success: true, data };
}

export async function getMaxServingsWithCart(cartItems: Array<{ menuItemId: string; quantity: number }>) {
  await initDb();
  if (!Array.isArray(cartItems)) throw new Error('cartItems must be an array');
  const map = computeAllMenuItemServings(cartItems);
  const data: Record<string, number> = {};
  map.forEach((v, k) => {
    data[k] = v;
  });
  return { success: true, data };
}

export async function getMaxServings(menuItemId: string) {
  await initDb();
  const data = computeAllMenuItemServings();
  let maxServings = data.get(menuItemId);
  if (maxServings === undefined) {
    // Either no recipe (unlimited) or no ingredient rows at all
    const hasIngredients = getDb().menu_item_ingredients.some((i) => i.menuItemId === menuItemId);
    maxServings = hasIngredients ? 0 : -1;
  }
  return { success: true, data: { menuItemId, maxServings } };
}

// ----------------------------------------------------------------------------
// Variant servings (effective recipe per variant)
// ----------------------------------------------------------------------------

function computeVariantServings(menuItemId: string, cartItems?: Array<{ menuItemId: string; variantId?: string | null; quantity: number }>) {
  const db = getDb();
  const result: Record<string, number> = {};
  const variants = db.menu_item_variants.filter((v) => v.menuItemId === menuItemId && v.isActive);
  const reserved = computeReserved(cartItems);
  const stock = inventoryStockMap();

  result['base'] = servingsFromRecipe(getEffectiveRecipeRecords(menuItemId, null), reserved, stock);
  for (const variant of variants) {
    result[variant.id] = servingsFromRecipe(getEffectiveRecipeRecords(menuItemId, variant.id), reserved, stock);
  }
  return result;
}

export async function getVariantServings(menuItemId: string) {
  await initDb();
  return { success: true, data: computeVariantServings(menuItemId) };
}

export async function getVariantServingsWithCart(
  menuItemId: string,
  cartItems: Array<{ menuItemId: string; variantId?: string | null; quantity: number }>
) {
  await initDb();
  if (!Array.isArray(cartItems)) throw new Error('cartItems must be an array');
  return { success: true, data: computeVariantServings(menuItemId, cartItems) };
}

export async function getAllVariantServings() {
  await initDb();
  const db = getDb();
  const result: Record<string, Record<string, number>> = {};
  const menuItemIds = new Set(
    db.menu_item_variants.filter((v) => v.isActive).map((v) => v.menuItemId)
  );
  for (const menuItemId of menuItemIds) {
    result[menuItemId] = computeVariantServings(menuItemId);
  }
  return { success: true, data: result };
}

// ----------------------------------------------------------------------------
// Auto stock status updates for menu items
// ----------------------------------------------------------------------------

export async function updateMenuItemsStockStatus(
  inventoryItemId?: string,
  autoOutOfStock = false,
  autoInStock = false
): Promise<{
  markedOutOfStock: Array<{ id: string; name: string }>;
  markedInStock: Array<{ id: string; name: string }>;
}> {
  await initDb();
  const markedOutOfStock: Array<{ id: string; name: string }> = [];
  const markedInStock: Array<{ id: string; name: string }> = [];
  if (!autoOutOfStock && !autoInStock) return { markedOutOfStock, markedInStock };

  const db = getDb();
  const allMaxServings = computeAllMenuItemServings();

  let menuItemsToCheck: Array<{ id: string; name: string; outOfStock: boolean }>;
  if (inventoryItemId) {
    const ids = new Set(
      db.menu_item_ingredients
        .filter((i) => i.inventoryItemId === inventoryItemId)
        .map((i) => i.menuItemId)
    );
    menuItemsToCheck = db.menu_items
      .filter((m) => ids.has(m.id))
      .map((m) => ({ id: m.id, name: m.name, outOfStock: m.outOfStock ?? false }));
  } else {
    const ids = new Set(db.menu_item_ingredients.map((i) => i.menuItemId));
    menuItemsToCheck = db.menu_items
      .filter((m) => ids.has(m.id))
      .map((m) => ({ id: m.id, name: m.name, outOfStock: m.outOfStock ?? false }));
  }

  const now = nowIso();
  let changed = false;
  for (const menuItem of menuItemsToCheck) {
    const maxServings = allMaxServings.get(menuItem.id);
    if (maxServings === undefined || maxServings === -1) continue;
    const record = db.menu_items.find((m) => m.id === menuItem.id);
    if (!record) continue;

    if (autoOutOfStock && maxServings === 0 && !menuItem.outOfStock) {
      record.outOfStock = true;
      record.updatedAt = now;
      markedOutOfStock.push({ id: menuItem.id, name: menuItem.name });
      changed = true;
    }
    if (autoInStock && maxServings >= 1 && menuItem.outOfStock) {
      record.outOfStock = false;
      record.updatedAt = now;
      markedInStock.push({ id: menuItem.id, name: menuItem.name });
      changed = true;
    }
  }
  if (changed) await save('menu_items');
  return { markedOutOfStock, markedInStock };
}

/** Helper shared with other services: inventory item lookup type only. */
export type { InventoryItemRecord };
