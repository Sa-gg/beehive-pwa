// ============================================================================
// Add-ons & variants — port of BEEHIVE-BACKEND addon repository + service
// ============================================================================

import { getDb, initDb, save } from '../db';
import { nowIso, uid, type AddonLinkRecord, type MenuItemRecord, type MenuItemType, type VariantRecord } from '../types';

// ----------------------------------------------------------------------------
// Response mapping
// ----------------------------------------------------------------------------

function toVariantDTO(v: VariantRecord) {
  return { ...v };
}

function enrichLink(link: AddonLinkRecord) {
  const addon = getDb().menu_items.find((m) => m.id === link.addonItemId);
  return {
    ...link,
    addon_item: addon
      ? {
          id: addon.id,
          name: addon.name,
          price: addon.price,
          image: addon.image,
          description: addon.description,
          available: addon.available,
        }
      : undefined,
  };
}

function toMenuItemWithAddons(item: MenuItemRecord) {
  const db = getDb();
  const category = db.categories.find((c) => c.id === item.categoryId);
  return {
    ...item,
    category: category
      ? { id: category.id, name: category.name, displayName: category.displayName }
      : undefined,
    variants: db.menu_item_variants
      .filter((v) => v.menuItemId === item.id && v.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(toVariantDTO),
    allowed_addons: db.menu_item_addons
      .filter((l) => l.baseItemId === item.id && l.isActive)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(enrichLink),
  };
}

// ----------------------------------------------------------------------------
// Variants
// ----------------------------------------------------------------------------

export async function createVariant(data: {
  menuItemId: string;
  name: string;
  priceDelta: number;
  isDefault?: boolean;
  sortOrder?: number;
  isActive?: boolean;
}) {
  await initDb();
  if (!data.menuItemId || !data.name || data.priceDelta === undefined) {
    throw new Error('Missing required fields: menuItemId, name, priceDelta');
  }
  const db = getDb();
  const menuItem = db.menu_items.find((m) => m.id === data.menuItemId);
  if (!menuItem) throw new Error(`Menu item not found: ${data.menuItemId}`);
  if (menuItem.itemType === 'ADDON') {
    throw new Error(`Cannot add variants to add-on items. "${menuItem.name}" is an add-on.`);
  }
  if (db.menu_item_variants.some((v) => v.menuItemId === data.menuItemId && v.name === data.name)) {
    throw new Error(`Variant "${data.name}" already exists for this item`);
  }

  const now = nowIso();
  if (data.isDefault) {
    for (const v of db.menu_item_variants) {
      if (v.menuItemId === data.menuItemId && v.isDefault) {
        v.isDefault = false;
        v.updatedAt = now;
      }
    }
  }
  const variant: VariantRecord = {
    id: uid(),
    menuItemId: data.menuItemId,
    name: data.name,
    priceDelta: Number(data.priceDelta),
    isDefault: data.isDefault ?? false,
    sortOrder: data.sortOrder ?? 0,
    isActive: data.isActive ?? true,
    outOfStock: false,
    createdAt: now,
    updatedAt: now,
  };
  db.menu_item_variants.push(variant);
  await save('menu_item_variants');
  return toVariantDTO(variant);
}

export async function createBulkVariants(
  menuItemId: string,
  variants: Array<{ name: string; priceDelta: number; isDefault?: boolean }>
) {
  await initDb();
  if (!menuItemId || !Array.isArray(variants)) {
    throw new Error('Missing required fields: menuItemId, variants (array)');
  }
  const db = getDb();
  const menuItem = db.menu_items.find((m) => m.id === menuItemId);
  if (!menuItem) throw new Error(`Menu item not found: ${menuItemId}`);
  if (menuItem.itemType === 'ADDON') {
    throw new Error('Cannot add variants to add-on items');
  }

  const now = nowIso();
  const hasDefault = variants.some((v) => v.isDefault);
  let defaultSet = false;
  const shouldUnsetExisting = hasDefault || variants.length > 0;
  if (shouldUnsetExisting) {
    for (const v of db.menu_item_variants) {
      if (v.menuItemId === menuItemId && hasDefault && v.isDefault) {
        v.isDefault = false;
        v.updatedAt = now;
      }
    }
  }
  variants.forEach((v, index) => {
    let isDefault: boolean;
    if (hasDefault) {
      isDefault = !!v.isDefault && !defaultSet;
      if (isDefault) defaultSet = true;
    } else {
      isDefault = index === 0;
    }
    db.menu_item_variants.push({
      id: uid(),
      menuItemId,
      name: v.name,
      priceDelta: Number(v.priceDelta),
      isDefault,
      sortOrder: index,
      isActive: true,
      outOfStock: false,
      createdAt: now,
      updatedAt: now,
    });
  });
  await save('menu_item_variants');
  return { created: variants.length };
}

export async function updateVariant(
  id: string,
  data: Partial<{
    name: string;
    priceDelta: number;
    isDefault: boolean;
    sortOrder: number;
    isActive: boolean;
    outOfStock: boolean;
  }>
) {
  await initDb();
  const db = getDb();
  const variant = db.menu_item_variants.find((v) => v.id === id);
  if (!variant) throw new Error('Variant not found');
  const now = nowIso();
  if (data.isDefault) {
    for (const other of db.menu_item_variants) {
      if (other.menuItemId === variant.menuItemId && other.isDefault && other.id !== id) {
        other.isDefault = false;
        other.updatedAt = now;
      }
    }
  }
  if (data.name !== undefined) variant.name = data.name;
  if (data.priceDelta !== undefined) variant.priceDelta = Number(data.priceDelta);
  if (data.isDefault !== undefined) variant.isDefault = data.isDefault;
  if (data.sortOrder !== undefined) variant.sortOrder = data.sortOrder;
  if (data.isActive !== undefined) variant.isActive = data.isActive;
  if (data.outOfStock !== undefined) variant.outOfStock = data.outOfStock;
  variant.updatedAt = now;
  await save('menu_item_variants');
  return toVariantDTO(variant);
}

export async function deleteVariant(id: string) {
  await initDb();
  const db = getDb();
  const index = db.menu_item_variants.findIndex((v) => v.id === id);
  if (index === -1) throw new Error('Variant not found');
  const usedInOrders = db.order_items.some((i) => i.variantId === id);
  if (usedInOrders) {
    // Soft delete to preserve order history
    db.menu_item_variants[index].isActive = false;
    db.menu_item_variants[index].updatedAt = nowIso();
    await save('menu_item_variants');
    return toVariantDTO(db.menu_item_variants[index]);
  }
  db.menu_item_variants.splice(index, 1);
  await save('menu_item_variants');
  return undefined;
}

export async function getVariantsByMenuItem(menuItemId: string, includeInactive = false) {
  await initDb();
  return getDb()
    .menu_item_variants.filter((v) => v.menuItemId === menuItemId && (includeInactive || v.isActive))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(toVariantDTO);
}

// ----------------------------------------------------------------------------
// Add-on links
// ----------------------------------------------------------------------------

export async function linkAddonToBaseItem(data: {
  baseItemId: string;
  addonItemId: string;
  maxQuantity?: number;
  sortOrder?: number;
  isActive?: boolean;
}) {
  await initDb();
  if (!data.baseItemId || !data.addonItemId) {
    throw new Error('Missing required fields: baseItemId, addonItemId');
  }
  const db = getDb();
  const baseItem = db.menu_items.find((m) => m.id === data.baseItemId);
  if (!baseItem) throw new Error(`Base menu item not found: ${data.baseItemId}`);
  if (baseItem.itemType === 'ADDON') {
    throw new Error(`Cannot add add-ons to an add-on item. "${baseItem.name}" is an add-on.`);
  }
  const addonItem = db.menu_items.find((m) => m.id === data.addonItemId);
  if (!addonItem) throw new Error(`Add-on menu item not found: ${data.addonItemId}`);
  if (addonItem.itemType !== 'ADDON') {
    throw new Error(
      `Menu item "${addonItem.name}" is not an ADDON type. Only ADDON items can be linked as add-ons.`
    );
  }
  if (db.menu_item_addons.some((l) => l.baseItemId === data.baseItemId && l.addonItemId === data.addonItemId)) {
    throw new Error(`Add-on "${addonItem.name}" is already linked to "${baseItem.name}"`);
  }
  const now = nowIso();
  const link: AddonLinkRecord = {
    id: uid(),
    baseItemId: data.baseItemId,
    addonItemId: data.addonItemId,
    maxQuantity: data.maxQuantity ?? 5,
    sortOrder: data.sortOrder ?? 0,
    isActive: data.isActive ?? true,
    createdAt: now,
    updatedAt: now,
  };
  db.menu_item_addons.push(link);
  await save('menu_item_addons');
  return enrichLink(link);
}

export async function bulkLinkAddons(baseItemId: string, addonItemIds: string[]) {
  await initDb();
  if (!baseItemId || !Array.isArray(addonItemIds)) {
    throw new Error('Missing required fields: baseItemId, addonItemIds (array)');
  }
  const db = getDb();
  const validAddonIds: string[] = [];
  const invalidIds: string[] = [];
  for (const id of addonItemIds) {
    const item = db.menu_items.find((m) => m.id === id && m.itemType === 'ADDON');
    if (item) validAddonIds.push(id);
    else invalidIds.push(id);
  }
  if (invalidIds.length > 0) {
    throw new Error(`Invalid or non-ADDON items: ${invalidIds.join(', ')}`);
  }
  const now = nowIso();
  let linked = 0;
  validAddonIds.forEach((addonItemId, index) => {
    const existing = db.menu_item_addons.find(
      (l) => l.baseItemId === baseItemId && l.addonItemId === addonItemId
    );
    if (existing) {
      existing.isActive = true;
      existing.sortOrder = index;
      existing.updatedAt = now;
    } else {
      db.menu_item_addons.push({
        id: uid(),
        baseItemId,
        addonItemId,
        maxQuantity: 5,
        sortOrder: index,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });
    }
    linked++;
  });
  await save('menu_item_addons');
  return { linked };
}

export async function updateAddonLink(
  id: string,
  data: Partial<{ maxQuantity: number; sortOrder: number; isActive: boolean }>
) {
  await initDb();
  const link = getDb().menu_item_addons.find((l) => l.id === id);
  if (!link) throw new Error('Add-on link not found');
  if (data.maxQuantity !== undefined) link.maxQuantity = data.maxQuantity;
  if (data.sortOrder !== undefined) link.sortOrder = data.sortOrder;
  if (data.isActive !== undefined) link.isActive = data.isActive;
  link.updatedAt = nowIso();
  await save('menu_item_addons');
  return enrichLink(link);
}

export async function unlinkAddon(id: string) {
  await initDb();
  const db = getDb();
  const index = db.menu_item_addons.findIndex((l) => l.id === id);
  if (index === -1) throw new Error('Add-on link not found');
  db.menu_item_addons.splice(index, 1);
  await save('menu_item_addons');
}

export async function getAddonsForBaseItem(baseItemId: string, includeInactive = false) {
  await initDb();
  return getDb()
    .menu_item_addons.filter((l) => l.baseItemId === baseItemId && (includeInactive || l.isActive))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(enrichLink);
}

// ----------------------------------------------------------------------------
// Add-on menu items
// ----------------------------------------------------------------------------

export async function createAddonMenuItem(data: {
  name: string;
  categoryId: string;
  price: number;
  cost?: number;
  image?: string;
  description?: string;
  available?: boolean;
  prepTime?: number;
}) {
  await initDb();
  if (!data.name || !data.categoryId || data.price === undefined) {
    throw new Error('Missing required fields: name, categoryId, price');
  }
  const db = getDb();
  if (!db.categories.some((c) => c.id === data.categoryId)) throw new Error('Category not found');
  const now = nowIso();
  const item: MenuItemRecord = {
    id: uid(),
    name: data.name,
    categoryId: data.categoryId,
    price: Number(data.price),
    cost: data.cost ?? 0,
    image: data.image ?? null,
    description: data.description ?? null,
    available: data.available ?? true,
    featured: false,
    prepTime: data.prepTime ?? 2,
    itemType: 'ADDON' as MenuItemType,
    showInMenu: false,
    archived: false,
    outOfStock: false,
    createdAt: now,
    updatedAt: now,
  };
  db.menu_items.push(item);
  await save('menu_items');
  const category = db.categories.find((c) => c.id === item.categoryId);
  return {
    id: item.id,
    name: item.name,
    price: item.price,
    cost: item.cost,
    image: item.image,
    description: item.description,
    available: item.available,
    prepTime: item.prepTime,
    itemType: item.itemType,
    categoryId: item.categoryId,
    category: category ? { id: category.id, name: category.name, displayName: category.displayName } : undefined,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export async function getAllAddonMenuItems(includeUnavailable = false) {
  await initDb();
  const db = getDb();
  return db.menu_items
    .filter((m) => m.itemType === 'ADDON' && (includeUnavailable || m.available))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((m) => {
      const category = db.categories.find((c) => c.id === m.categoryId);
      return {
        ...m,
        category: category
          ? { id: category.id, name: category.name, displayName: category.displayName }
          : undefined,
      };
    });
}

// ----------------------------------------------------------------------------
// Extended queries
// ----------------------------------------------------------------------------

export async function getMenuItemWithAddons(menuItemId: string) {
  await initDb();
  const item = getDb().menu_items.find((m) => m.id === menuItemId);
  if (!item) return null;
  return toMenuItemWithAddons(item);
}

export async function getMenuItemsForBrowsing(filters?: {
  categoryId?: string;
  available?: boolean;
  featured?: boolean;
  search?: string;
}) {
  await initDb();
  const db = getDb();
  let items = db.menu_items.filter((m) => m.itemType !== 'ADDON' || m.showInMenu === true);
  if (filters?.categoryId) items = items.filter((m) => m.categoryId === filters.categoryId);
  if (filters?.available !== undefined) items = items.filter((m) => m.available === filters.available);
  if (filters?.featured !== undefined) items = items.filter((m) => m.featured === filters.featured);
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    items = items.filter(
      (m) => m.name.toLowerCase().includes(q) || (m.description || '').toLowerCase().includes(q)
    );
  }
  items = items.slice().sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return 0;
  });
  return items.map(toMenuItemWithAddons);
}

// ----------------------------------------------------------------------------
// Price calculation
// ----------------------------------------------------------------------------

export async function calculatePrice(
  items: Array<{
    menuItemId: string;
    quantity: number;
    variantId?: string;
    addons?: Array<{ addonItemId: string; quantity: number }>;
  }>
) {
  await initDb();
  const db = getDb();
  const pricedItems: Array<{
    menuItemId: string;
    menuItemName: string;
    basePrice: number;
    quantity: number;
    variantId: string | null;
    variantName: string | null;
    variantPriceDelta: number;
    addons: Array<{
      addonItemId: string;
      addonName: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
    }>;
    addonTotal: number;
    unitPrice: number;
    subtotal: number;
  }> = [];

  for (const item of items) {
    const menuItem = db.menu_items.find((m) => m.id === item.menuItemId);
    if (!menuItem) throw new Error(`Menu item not found: ${item.menuItemId}`);
    if (!menuItem.available) throw new Error(`Menu item "${menuItem.name}" is not available`);
    if (menuItem.itemType === 'ADDON') {
      throw new Error(`Cannot order add-on "${menuItem.name}" directly. Add-ons must be attached to a base item.`);
    }

    let variantPriceDelta = 0;
    let variantName: string | null = null;
    if (item.variantId) {
      const variant = db.menu_item_variants.find((v) => v.id === item.variantId);
      if (!variant) throw new Error(`Variant not found: ${item.variantId}`);
      if (variant.menuItemId !== item.menuItemId) {
        throw new Error(`Variant "${variant.name}" does not belong to this menu item`);
      }
      if (!variant.isActive) throw new Error(`Variant "${variant.name}" is not available`);
      if (variant.outOfStock) throw new Error(`Variant "${variant.name}" is out of stock`);
      variantPriceDelta = variant.priceDelta;
      variantName = variant.name;
    }

    const pricedAddons: Array<{
      addonItemId: string;
      addonName: string;
      quantity: number;
      unitPrice: number;
      subtotal: number;
    }> = [];

    if (item.addons && item.addons.length > 0) {
      const allowedLinks = db.menu_item_addons.filter(
        (l) => l.baseItemId === item.menuItemId && l.isActive
      );
      for (const addon of item.addons) {
        const link = allowedLinks.find((l) => l.addonItemId === addon.addonItemId);
        if (!link) {
          throw new Error(`Add-on "${addon.addonItemId}" is not allowed for "${menuItem.name}"`);
        }
        if (addon.quantity > (link.maxQuantity || 5)) {
          throw new Error(`Add-on quantity exceeds maximum allowed (${link.maxQuantity || 5})`);
        }
        if (addon.quantity <= 0) throw new Error('Add-on quantity must be greater than 0');
        const addonItem = db.menu_items.find((m) => m.id === addon.addonItemId);
        if (!addonItem || !addonItem.available) {
          throw new Error(`Add-on "${addon.addonItemId}" is not available`);
        }
        pricedAddons.push({
          addonItemId: addon.addonItemId,
          addonName: addonItem.name,
          quantity: addon.quantity,
          unitPrice: addonItem.price,
          subtotal: addonItem.price * addon.quantity,
        });
      }
    }

    const addonTotal = pricedAddons.reduce((sum, a) => sum + a.subtotal, 0);
    const unitPrice = menuItem.price + variantPriceDelta + addonTotal;
    const subtotal = unitPrice * item.quantity;

    pricedItems.push({
      menuItemId: item.menuItemId,
      menuItemName: menuItem.name,
      basePrice: menuItem.price,
      quantity: item.quantity,
      variantId: item.variantId || null,
      variantName,
      variantPriceDelta,
      addons: pricedAddons,
      addonTotal,
      unitPrice,
      subtotal,
    });
  }

  return { items: pricedItems, subtotal: pricedItems.reduce((sum, i) => sum + i.subtotal, 0) };
}
