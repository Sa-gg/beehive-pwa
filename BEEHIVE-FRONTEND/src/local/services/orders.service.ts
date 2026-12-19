// ============================================================================
// Orders — port of BEEHIVE-BACKEND order repository + service, including
// order numbering, inventory deduction on completion, replenishment on void,
// tab-order item management and loyalty stamp integration on payment.
// ============================================================================

import { getDb, initDb, save } from '../db';
import { emitOrderEvent } from '../events';
import { currentUserName } from './auth.service';
import { isReferenceProcessed, stockIn, stockOut } from './stockTransactions.service';
import { awardStamp, reverseStamp, canAwardStamp } from './loyalty.service';
import {
  nowIso,
  type OrderItemAddonRecord,
  type OrderItemRecord,
  type OrderRecord,
  type OrderStatus,
  type PaymentStatus,
} from '../types';

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function enrichOrderItem(item: OrderItemRecord) {
  const db = getDb();
  const menuItem = db.menu_items.find((m) => m.id === item.menuItemId);
  const category = menuItem ? db.categories.find((c) => c.id === menuItem.categoryId) : undefined;
  const variant = item.variantId ? db.menu_item_variants.find((v) => v.id === item.variantId) : null;
  const addons = db.order_item_addons
    .filter((a) => a.orderItemId === item.id)
    .map((a) => ({
      ...a,
      addon_item: db.menu_items.find((m) => m.id === a.addonItemId)
        ? { name: db.menu_items.find((m) => m.id === a.addonItemId)!.name }
        : undefined,
    }));
  return {
    id: item.id,
    orderId: item.orderId,
    menuItemId: item.menuItemId,
    quantity: item.quantity,
    price: item.price,
    subtotal: item.subtotal,
    status: item.status,
    variantId: item.variantId,
    notes: item.notes,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    menu_items: menuItem
      ? {
          name: menuItem.name,
          category: category ? { id: category.id, name: category.name, displayName: category.displayName } : null,
          image: menuItem.image,
          itemType: menuItem.itemType,
        }
      : undefined,
    variant: variant ? { id: variant.id, name: variant.name, priceDelta: variant.priceDelta } : null,
    order_item_addons: addons,
  };
}

export interface OrderResponse {
  id: string;
  orderNumber: string;
  customerName: string | null;
  customerPhone: string | null;
  loyaltyCardCode: string | null;
  tableNumber: string | null;
  orderType: 'DINE_IN' | 'TAKEOUT' | 'DELIVERY';
  status: OrderStatus;
  subtotal: number;
  tax: number;
  totalAmount: number;
  discountAmount: number;
  deliveryFee: number;
  serviceFee: number;
  cashReceived: number | null;
  changeAmount: number | null;
  paymentMethod: string | null;
  paymentStatus: PaymentStatus;
  linkedOrderId: string | null;
  createdBy: string | null;
  processedBy: string | null;
  deviceId: string | null;
  notes: string | null;
  authorizedBy: string | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  paidAt: string | null;
  order_items: ReturnType<typeof enrichOrderItem>[];
  loyaltyStampAwarded?: boolean;
  loyaltyMessage?: string;
  loyaltyRewardUnlocked?: boolean;
  currentStamps?: number;
  availableRewards?: number;
}

function enrichOrder(order: OrderRecord): OrderResponse {
  const items = getDb()
    .order_items.filter((i) => i.orderId === order.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    .map(enrichOrderItem);
  return { ...order, order_items: items };
}

function findOrderRecord(id: string): OrderRecord {
  const order = getDb().orders.find((o) => o.id === id);
  if (!order) throw new Error('Order not found');
  return order;
}

function generateOrderNumber(): string {
  const today = new Date();
  const datePrefix = `${today.getFullYear()}${String(today.getMonth() + 1).padStart(2, '0')}${String(
    today.getDate()
  ).padStart(2, '0')}`;
  const prefix = `ORD-${datePrefix}-`;
  let nextNum = 1;
  const todayOrders = getDb().orders.filter((o) => o.orderNumber.startsWith(prefix));
  for (const order of todayOrders) {
    const match = order.orderNumber.match(/ORD-\d{8}-(\d+)/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num >= nextNum) nextNum = num + 1;
    }
  }
  return `${prefix}${String(nextNum).padStart(5, '0')}`;
}

// ----------------------------------------------------------------------------
// Inventory side effects
// ----------------------------------------------------------------------------

function effectiveRecipeRows(menuItemId: string, variantId: string | null | undefined) {
  const all = getDb().menu_item_ingredients.filter((i) => i.menuItemId === menuItemId);
  const base = all.filter((i) => (i.variantId ?? null) === null);
  if (!variantId) return base;
  const variantRows = all.filter((i) => i.variantId === variantId);
  const overridden = new Set(variantRows.map((v) => v.inventoryItemId));
  return [...base.filter((b) => !overridden.has(b.inventoryItemId)), ...variantRows];
}

async function deductInventoryForCompletedOrder(orderId: string): Promise<void> {
  const db = getDb();
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) return;
  if (await isReferenceProcessed(orderId)) return;

  const items = db.order_items.filter((i) => i.orderId === orderId);
  if (items.length === 0) return;

  const requirements = new Map<string, { name: string; unit: string; totalRequired: number }>();
  for (const orderItem of items) {
    const recipe = effectiveRecipeRows(orderItem.menuItemId, orderItem.variantId);
    for (const ing of recipe) {
      const inv = db.inventory_items.find((i) => i.id === ing.inventoryItemId);
      const existing = requirements.get(ing.inventoryItemId);
      if (existing) {
        existing.totalRequired += ing.quantity * orderItem.quantity;
      } else {
        requirements.set(ing.inventoryItemId, {
          name: inv?.name || ing.inventoryItemId,
          unit: inv?.unit || '',
          totalRequired: ing.quantity * orderItem.quantity,
        });
      }
    }
  }

  for (const [inventoryItemId, req] of requirements) {
    try {
      await stockOut({
        inventoryItemId,
        quantity: round2(req.totalRequired),
        reason: 'ORDER',
        referenceId: orderId,
        notes: `Auto-deducted for order ${order.orderNumber}`,
        allowNegative: true,
      });
    } catch (error: any) {
      console.error(`Failed to deduct ${req.name}: ${error?.message || error}`);
    }
  }
}

async function replenishInventoryForVoidedOrder(orderId: string, reason: string): Promise<void> {
  const db = getDb();
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) return;
  const items = db.order_items.filter((i) => i.orderId === orderId);

  const requirements = new Map<string, { name: string; unit: string; totalRequired: number }>();
  for (const orderItem of items) {
    const recipe = effectiveRecipeRows(orderItem.menuItemId, orderItem.variantId);
    for (const ing of recipe) {
      const inv = db.inventory_items.find((i) => i.id === ing.inventoryItemId);
      const existing = requirements.get(ing.inventoryItemId);
      if (existing) {
        existing.totalRequired += ing.quantity * orderItem.quantity;
      } else {
        requirements.set(ing.inventoryItemId, {
          name: inv?.name || ing.inventoryItemId,
          unit: inv?.unit || '',
          totalRequired: ing.quantity * orderItem.quantity,
        });
      }
    }
  }

  for (const [inventoryItemId, req] of requirements) {
    try {
      await stockIn({
        inventoryItemId,
        quantity: round2(req.totalRequired),
        reason: 'VOID',
        referenceId: `void_${orderId}`,
        notes: `Stock replenished - voided order ${order.orderNumber}: ${reason}`,
      });
    } catch (error: any) {
      console.error(`Failed to replenish ${req.name}: ${error?.message || error}`);
    }
  }
}

// ----------------------------------------------------------------------------
// Loyalty side effects
// ----------------------------------------------------------------------------

interface LoyaltyResult {
  loyaltyStampAwarded?: boolean;
  loyaltyMessage?: string;
  loyaltyRewardUnlocked?: boolean;
  currentStamps?: number;
  availableRewards?: number;
}

async function awardLoyaltyIfEligible(order: OrderRecord): Promise<LoyaltyResult> {
  // Only orders tied to a loyalty customer (phone or physical card) earn stamps
  if (!order.customerPhone && !order.loyaltyCardCode) return {};
  try {
    const check = await canAwardStamp(order.id);
    if (!check.canAward) return {};
    const result = await awardStamp({
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerPhone: order.customerPhone || undefined,
      deviceId: order.deviceId || undefined,
      customerName: order.customerName || undefined,
    });
    return {
      loyaltyStampAwarded: true,
      loyaltyMessage: result.message,
      loyaltyRewardUnlocked: result.rewardUnlocked,
      currentStamps: result.loyalty.currentStamps,
      availableRewards: result.loyalty.availableRewards,
    };
  } catch (error: any) {
    console.error('Loyalty stamp award failed:', error?.message || error);
    return {};
  }
}

async function reverseLoyaltyIfNeeded(order: OrderRecord): Promise<void> {
  if (!order.customerPhone && !order.loyaltyCardCode) return;
  try {
    await reverseStamp({
      orderId: order.id,
      orderNumber: order.orderNumber,
      customerPhone: order.customerPhone || undefined,
      cardCode: order.loyaltyCardCode || undefined,
    });
  } catch (error: any) {
    console.error('Loyalty stamp reversal failed:', error?.message || error);
  }
}

// ----------------------------------------------------------------------------
// Read operations
// ----------------------------------------------------------------------------

export async function getAll(opts?: string | { status?: string; deviceId?: string; limit?: number }): Promise<OrderResponse[]> {
  await initDb();
  let orders = getDb().orders.slice();
  let limit: number | undefined;
  if (typeof opts === 'string') {
    if (opts) orders = orders.filter((o) => o.status === opts);
  } else if (opts) {
    if (opts.status) orders = orders.filter((o) => o.status === opts.status);
    if (opts.deviceId) orders = orders.filter((o) => o.deviceId === opts.deviceId);
    limit = opts.limit;
  }
  orders.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  if (limit) orders = orders.slice(0, limit);
  return orders.map(enrichOrder);
}

export async function getById(id: string): Promise<OrderResponse> {
  await initDb();
  return enrichOrder(findOrderRecord(id));
}

export async function trackByOrderNumber(orderNumber: string): Promise<OrderResponse> {
  await initDb();
  const order = getDb().orders.find((o) => o.orderNumber === orderNumber);
  if (!order) throw new Error('Order not found');
  return enrichOrder(order);
}

export async function getLinkedOrders(orderId: string): Promise<OrderResponse[]> {
  await initDb();
  const db = getDb();
  const order = db.orders.find((o) => o.id === orderId);
  if (!order) return [];
  const linkedId = order.linkedOrderId || order.id;
  return db.orders
    .filter((o) => o.id === linkedId || o.linkedOrderId === linkedId)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))
    .map(enrichOrder);
}

// ----------------------------------------------------------------------------
// Create / update
// ----------------------------------------------------------------------------

interface CreateOrderItemInput {
  menuItemId: string;
  quantity: number;
  price: number;
  variantId?: string;
  variantPriceDelta?: number;
  notes?: string;
  addons?: Array<{ addonItemId: string; quantity: number; unitPrice: number }>;
}

export interface CreateOrderInput {
  customerName?: string;
  customerPhone?: string;
  loyaltyCardCode?: string;
  tableNumber?: string;
  orderType?: 'DINE_IN' | 'TAKEOUT' | 'DELIVERY';
  linkedOrderId?: string;
  createdBy?: string;
  deliveryFee?: number;
  serviceFee?: number;
  discountAmount?: number;
  cashReceived?: number;
  changeAmount?: number;
  items: CreateOrderItemInput[];
  paymentMethod?: string;
  deviceId?: string;
  notes?: string;
}

export async function create(data: CreateOrderInput): Promise<OrderResponse> {
  await initDb();
  if (!data.items || data.items.length === 0) throw new Error('Order must contain at least one item');
  for (const item of data.items) {
    if (!item.quantity || item.quantity <= 0) throw new Error('Item quantity must be greater than 0');
  }

  const db = getDb();
  const now = nowIso();
  const orderId = `order_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  const orderNumber = generateOrderNumber();

  const subtotal = round2(
    data.items.reduce((sum, item) => {
      const addonTotal = (item.addons || []).reduce((aSum, a) => aSum + a.unitPrice * a.quantity, 0);
      const unitPrice = item.price + (item.variantPriceDelta || 0) + addonTotal;
      return sum + unitPrice * item.quantity;
    }, 0)
  );
  const deliveryFee = data.deliveryFee || 0;
  const serviceFee = data.serviceFee || 0;
  const discountAmount = data.discountAmount || 0;
  const tax = 0;
  const totalAmount = round2(subtotal + deliveryFee + serviceFee - discountAmount);

  const order: OrderRecord = {
    id: orderId,
    orderNumber,
    customerName: data.customerName || null,
    customerPhone: data.customerPhone || null,
    loyaltyCardCode: data.loyaltyCardCode ? data.loyaltyCardCode.toUpperCase() : null,
    tableNumber: data.tableNumber || null,
    orderType: data.orderType || 'DINE_IN',
    status: 'PREPARING',
    subtotal,
    tax,
    totalAmount,
    paymentMethod: data.paymentMethod || null,
    paymentStatus: 'UNPAID',
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    linkedOrderId: data.linkedOrderId || null,
    // Accountability: always attribute the order to the actual logged-in staff
    // member (name), never a generic role label.
    createdBy: data.createdBy || currentUserName() || (data.deviceId ? 'GUEST' : null),
    deviceId: data.deviceId || null,
    processedBy: null,
    authorizedBy: null,
    discountAmount,
    notes: data.notes || null,
    paidAt: null,
    cashReceived: data.cashReceived ?? null,
    changeAmount: data.changeAmount ?? null,
    deliveryFee,
    serviceFee,
  };
  db.orders.push(order);

  const createdItems: OrderItemRecord[] = [];
  for (const item of data.items) {
    const addonTotal = (item.addons || []).reduce((aSum, a) => aSum + a.unitPrice * a.quantity, 0);
    const unitPrice = item.price + (item.variantPriceDelta || 0) + addonTotal;
    const orderItem: OrderItemRecord = {
      id: `orderItem_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      orderId,
      menuItemId: item.menuItemId,
      quantity: item.quantity,
      price: item.price,
      subtotal: round2(unitPrice * item.quantity),
      status: 'PREPARING',
      createdAt: now,
      updatedAt: now,
      variantId: item.variantId || null,
      notes: item.notes || null,
    };
    db.order_items.push(orderItem);
    createdItems.push(orderItem);

    for (const addon of item.addons || []) {
      const addonRecord: OrderItemAddonRecord = {
        id: `orderItemAddon_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
        orderItemId: orderItem.id,
        addonItemId: addon.addonItemId,
        quantity: addon.quantity,
        unitPrice: addon.unitPrice,
        subtotal: round2(addon.unitPrice * addon.quantity),
        createdAt: now,
      };
      db.order_item_addons.push(addonRecord);
    }
  }

  await save('orders', 'order_items', 'order_item_addons');
  const enriched = enrichOrder(order);
  emitOrderEvent('NEW_ORDER', enriched);
  return enriched;
}

export interface UpdateOrderInput {
  customerName?: string;
  customerPhone?: string;
  loyaltyCardCode?: string;
  tableNumber?: string;
  orderType?: 'DINE_IN' | 'TAKEOUT' | 'DELIVERY';
  status?: OrderStatus;
  paymentMethod?: string;
  paymentStatus?: PaymentStatus;
  processedBy?: string | null;
  discountAmount?: number;
  deliveryFee?: number;
  serviceFee?: number;
  cashReceived?: number | null;
  changeAmount?: number | null;
  notes?: string | null;
  authorizedBy?: string | null;
  paidAt?: string | null;
  linkedOrderId?: string | null;
}

export async function update(id: string, data: UpdateOrderInput): Promise<OrderResponse> {
  await initDb();
  const order = findOrderRecord(id);
  const wasCompleted = order.status === 'COMPLETED';
  const wasPaid = order.paymentStatus === 'PAID';
  const now = nowIso();

  if (data.customerName !== undefined) order.customerName = data.customerName;
  if (data.customerPhone !== undefined) order.customerPhone = data.customerPhone;
  if (data.loyaltyCardCode !== undefined) {
    order.loyaltyCardCode = data.loyaltyCardCode ? data.loyaltyCardCode.toUpperCase() : null;
  }
  if (data.tableNumber !== undefined) order.tableNumber = data.tableNumber;
  if (data.orderType !== undefined) order.orderType = data.orderType;
  if (data.status !== undefined) {
    order.status = data.status;
    if (data.status === 'COMPLETED' && !wasCompleted) order.completedAt = now;
  }
  if (data.paymentMethod !== undefined) order.paymentMethod = data.paymentMethod;
  if (data.paymentStatus !== undefined) {
    order.paymentStatus = data.paymentStatus;
    if (data.paymentStatus === 'PAID' && !wasPaid && data.paidAt === undefined) {
      order.paidAt = now;
    }
  }
  if (data.processedBy !== undefined) order.processedBy = data.processedBy;
  if (data.discountAmount !== undefined) order.discountAmount = data.discountAmount;
  if (data.deliveryFee !== undefined) order.deliveryFee = data.deliveryFee;
  if (data.serviceFee !== undefined) order.serviceFee = data.serviceFee;
  if (data.cashReceived !== undefined) order.cashReceived = data.cashReceived;
  if (data.changeAmount !== undefined) order.changeAmount = data.changeAmount;
  if (data.notes !== undefined) order.notes = data.notes;
  if (data.authorizedBy !== undefined) order.authorizedBy = data.authorizedBy;
  if (data.paidAt !== undefined) order.paidAt = data.paidAt ? new Date(data.paidAt).toISOString() : null;
  if (data.linkedOrderId !== undefined) order.linkedOrderId = data.linkedOrderId;
  order.updatedAt = now;

  // Recalculate total if fees/discount changed while subtotal is known
  if (
    data.discountAmount !== undefined ||
    data.deliveryFee !== undefined ||
    data.serviceFee !== undefined
  ) {
    order.totalAmount = round2(order.subtotal + order.deliveryFee + order.serviceFee - order.discountAmount);
  }

  let loyalty: LoyaltyResult = {};

  // Accountability: stamp who handled the money/completion.
  // - When an order becomes PAID, processedBy is the staff member who took payment.
  // - When an order becomes COMPLETED without a prior payment handler, processedBy
  //   is the staff member who completed it.
  // - A later kitchen/status click must not overwrite the cashier who took payment.
  const nowCompleting = !wasCompleted && order.status === 'COMPLETED';
  const nowPaying = !wasPaid && order.paymentStatus === 'PAID';
  if (data.processedBy === undefined) {
    if (nowPaying || (nowCompleting && !order.processedBy)) {
      const actor = currentUserName();
      if (actor) order.processedBy = actor;
    }
  }

  // Completing an order deducts stock (idempotent per order)
  if (nowCompleting) {
    await deductInventoryForCompletedOrder(id);
  }

  // Payment transitions
  if (nowPaying) {
    loyalty = await awardLoyaltyIfEligible(order);
  } else if (wasPaid && (order.paymentStatus === 'VOIDED' || order.paymentStatus === 'REFUNDED')) {
    await reverseLoyaltyIfNeeded(order);
  }

  await save('orders');
  const enriched = { ...enrichOrder(order), ...loyalty };
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

export async function remove(id: string): Promise<void> {
  await initDb();
  const db = getDb();
  const index = db.orders.findIndex((o) => o.id === id);
  if (index === -1) throw new Error('Order not found');
  const itemIds = db.order_items.filter((i) => i.orderId === id).map((i) => i.id);
  db.order_item_addons = db.order_item_addons.filter((a) => !itemIds.includes(a.orderItemId));
  db.order_items = db.order_items.filter((i) => i.orderId !== id);
  db.orders.splice(index, 1);
  await save('orders', 'order_items', 'order_item_addons');
  emitOrderEvent('ORDER_UPDATE', { id, deleted: true });
}

export async function updateStatus(id: string, status: string, processedByArg?: string | null): Promise<OrderResponse> {
  await initDb();
  const validStatuses = ['PENDING', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED'];
  if (!validStatuses.includes(status)) throw new Error('Invalid order status');
  const order = findOrderRecord(id);
  const isCompleting = status === 'COMPLETED' && order.status !== 'COMPLETED';
  const now = nowIso();
  order.status = status as OrderStatus;
  if (isCompleting) {
    // Keep the cashier who already took payment; otherwise stamp the completer.
    if (!order.processedBy) {
      const processedBy = processedByArg || currentUserName();
      if (processedBy) order.processedBy = processedBy;
    }
    order.completedAt = now;
  }
  order.updatedAt = now;
  await save('orders');
  if (isCompleting) {
    await deductInventoryForCompletedOrder(id);
  }
  const enriched = enrichOrder(order);
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

export async function markAsPaid(id: string, paymentMethod: string): Promise<OrderResponse> {
  await initDb();
  const order = findOrderRecord(id);
  const wasPaid = order.paymentStatus === 'PAID';
  const now = nowIso();
  order.paymentStatus = 'PAID';
  order.paymentMethod = paymentMethod;
  if (!wasPaid) {
    order.paidAt = now;
    const actor = currentUserName();
    if (actor) order.processedBy = actor;
  }
  order.updatedAt = now;
  const loyalty = wasPaid ? {} : await awardLoyaltyIfEligible(order);
  await save('orders');
  const enriched = { ...enrichOrder(order), ...loyalty };
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

export async function mergeOrders(orderIds: string[]) {
  await initDb();
  if (!orderIds || orderIds.length < 2) throw new Error('At least 2 orders are required to merge');
  const orders = orderIds.map((id) => enrichOrder(findOrderRecord(id)));
  for (const order of orders) {
    if (order.status === 'CANCELLED') throw new Error(`Cannot merge cancelled order: ${order.orderNumber}`);
    if (order.paymentStatus === 'PAID') throw new Error(`Cannot merge already paid order: ${order.orderNumber}`);
  }

  const allItems: Array<{
    menuItemId: string;
    name: string;
    quantity: number;
    price: number;
    subtotal: number;
  }> = [];
  for (const order of orders) {
    for (const item of order.order_items) {
      const existing = allItems.find((i) => i.menuItemId === item.menuItemId);
      if (existing) {
        existing.quantity += item.quantity;
        existing.subtotal += item.subtotal;
      } else {
        allItems.push({
          menuItemId: item.menuItemId,
          name: item.menu_items?.name || item.menuItemId,
          quantity: item.quantity,
          price: item.price,
          subtotal: item.subtotal,
        });
      }
    }
  }

  const subtotal = allItems.reduce((sum, item) => sum + item.subtotal, 0);
  const tax = subtotal * 0.12;
  const totalAmount = subtotal + tax;
  const primary = orders[0];

  return {
    mergedOrderIds: orderIds,
    orderNumbers: orders.map((o) => o.orderNumber),
    customerName: primary.customerName || orders.find((o) => o.customerName)?.customerName || null,
    tableNumber: primary.tableNumber || orders.find((o) => o.tableNumber)?.tableNumber || null,
    items: allItems,
    subtotal,
    tax,
    totalAmount,
    orderType: primary.orderType,
  };
}

export async function markMergedOrdersAsPaid(orderIds: string[], paymentMethod: string): Promise<OrderResponse[]> {
  await initDb();
  return Promise.all(orderIds.map((id) => markAsPaid(id, paymentMethod)));
}

// ----------------------------------------------------------------------------
// Void / refund / complimentary / write-off
// ----------------------------------------------------------------------------

export async function voidOrder(
  id: string,
  params: { reason: string; authorizedBy: string; processedBy?: string | null }
): Promise<OrderResponse> {
  await initDb();
  if (!params.reason) throw new Error('Reason is required for voiding an order');
  if (!params.authorizedBy) throw new Error('Manager authorization is required');
  const order = findOrderRecord(id);
  const wasCompleted = order.status === 'COMPLETED';
  const now = nowIso();
  order.status = 'CANCELLED';
  order.paymentStatus = 'VOIDED';
  order.notes = params.reason;
  order.authorizedBy = params.authorizedBy;
  order.processedBy = params.processedBy ?? currentUserName();
  order.updatedAt = now;

  await save('orders');
  await reverseLoyaltyIfNeeded(order);
  if (wasCompleted) {
    await replenishInventoryForVoidedOrder(id, params.reason);
  }
  const enriched = enrichOrder(order);
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

export async function refundOrder(
  id: string,
  params: { reason: string; authorizedBy: string; processedBy?: string | null }
): Promise<OrderResponse> {
  await initDb();
  if (!params.reason) throw new Error('Reason is required for refunding an order');
  if (!params.authorizedBy) throw new Error('Manager authorization is required');
  const order = findOrderRecord(id);
  const wasCompleted = order.status === 'COMPLETED';
  const wasPaid = order.paymentStatus === 'PAID';
  order.status = 'COMPLETED';
  order.paymentStatus = 'REFUNDED';
  order.notes = params.reason;
  order.authorizedBy = params.authorizedBy;
  order.processedBy = params.processedBy ?? currentUserName() ?? order.processedBy;
  if (!order.completedAt) order.completedAt = nowIso();
  order.updatedAt = nowIso();
  await save('orders');
  if (!wasCompleted) await deductInventoryForCompletedOrder(id);
  if (wasPaid) await reverseLoyaltyIfNeeded(order);
  const enriched = enrichOrder(order);
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

export async function markAsComplimentary(
  id: string,
  params: { reason: string; authorizedBy: string; processedBy?: string | null }
): Promise<OrderResponse> {
  await initDb();
  if (!params.reason) throw new Error('Reason is required for complimentary orders');
  if (!params.authorizedBy) throw new Error('Manager authorization is required');
  const order = findOrderRecord(id);
  const wasCompleted = order.status === 'COMPLETED';
  const now = nowIso();
  order.status = 'COMPLETED';
  order.paymentStatus = 'COMPLIMENTARY';
  order.notes = params.reason;
  order.authorizedBy = params.authorizedBy;
  order.processedBy = params.processedBy ?? currentUserName() ?? order.processedBy;
  if (!order.completedAt) order.completedAt = now;
  order.paidAt = now;
  order.updatedAt = now;
  await save('orders');
  if (!wasCompleted) await deductInventoryForCompletedOrder(id);
  const enriched = enrichOrder(order);
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

export async function writeOff(
  id: string,
  params: { reason: string; authorizedBy: string; processedBy?: string | null }
): Promise<OrderResponse> {
  await initDb();
  if (!params.reason) throw new Error('Reason is required for write-off');
  if (!params.authorizedBy) throw new Error('Manager authorization is required');
  const order = findOrderRecord(id);
  const wasCompleted = order.status === 'COMPLETED';
  order.status = 'COMPLETED';
  order.paymentStatus = 'WRITTEN_OFF';
  order.notes = params.reason;
  order.authorizedBy = params.authorizedBy;
  order.processedBy = params.processedBy ?? currentUserName() ?? order.processedBy;
  if (!order.completedAt) order.completedAt = nowIso();
  order.updatedAt = nowIso();
  await save('orders');
  if (!wasCompleted) await deductInventoryForCompletedOrder(id);
  const enriched = enrichOrder(order);
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

// ----------------------------------------------------------------------------
// Tab-order item management
// ----------------------------------------------------------------------------

export async function addItemsToTab(orderId: string, items: CreateOrderItemInput[]): Promise<OrderResponse> {
  await initDb();
  const order = findOrderRecord(orderId);
  if (order.paymentStatus !== 'UNPAID') {
    throw new Error('Can only add items to unpaid orders (tab orders)');
  }
  if (!items || items.length === 0) throw new Error('Items array is required');
  for (const item of items) {
    if (!item.quantity || item.quantity <= 0) throw new Error('Item quantity must be greater than 0');
  }

  const db = getDb();
  const now = nowIso();
  let newItemsSubtotal = 0;

  for (const item of items) {
    const addonTotal = (item.addons || []).reduce((s, a) => s + a.unitPrice * a.quantity, 0);
    const unitPrice = item.price + (item.variantPriceDelta || 0) + addonTotal;
    const subtotal = round2(unitPrice * item.quantity);
    newItemsSubtotal += subtotal;

    const orderItem: OrderItemRecord = {
      id: `orderItem_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
      orderId,
      menuItemId: item.menuItemId,
      quantity: item.quantity,
      price: item.price,
      subtotal,
      status: 'PREPARING',
      createdAt: now,
      updatedAt: now,
      variantId: item.variantId || null,
      notes: item.notes || null,
    };
    db.order_items.push(orderItem);

    for (const addon of item.addons || []) {
      db.order_item_addons.push({
        id: `orderItemAddon_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
        orderItemId: orderItem.id,
        addonItemId: addon.addonItemId,
        quantity: addon.quantity,
        unitPrice: addon.unitPrice,
        subtotal: round2(addon.unitPrice * addon.quantity),
        createdAt: now,
      });
    }
  }

  order.subtotal = round2(order.subtotal + newItemsSubtotal);
  order.totalAmount = round2(order.subtotal + order.deliveryFee + order.serviceFee - order.discountAmount);
  order.status = 'PREPARING';
  order.updatedAt = now;
  await save('orders', 'order_items', 'order_item_addons');
  const enriched = enrichOrder(order);
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

export async function updateOrderItemStatus(
  orderId: string,
  itemId: string,
  status: 'PREPARING' | 'COMPLETED' | 'VOIDED'
) {
  await initDb();
  if (!['PREPARING', 'COMPLETED', 'VOIDED'].includes(status)) {
    throw new Error('Valid status (PREPARING, COMPLETED, VOIDED) is required');
  }
  const db = getDb();
  const item = db.order_items.find((i) => i.id === itemId && i.orderId === orderId);
  if (!item) throw new Error('Order item not found');
  item.status = status;
  item.updatedAt = nowIso();
  await save('order_items');
  const order = db.orders.find((o) => o.id === orderId);
  if (order) emitOrderEvent('ORDER_UPDATE', enrichOrder(order));
  return { ...item };
}

export async function markAllItemsCompleted(orderId: string): Promise<OrderResponse> {
  await initDb();
  const order = findOrderRecord(orderId);
  const now = nowIso();
  for (const item of getDb().order_items) {
    if (item.orderId === orderId && item.status !== 'VOIDED') {
      item.status = 'COMPLETED';
      item.updatedAt = now;
    }
  }
  await save('order_items');
  const enriched = enrichOrder(order);
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

export async function voidOrderItem(
  orderId: string,
  itemId: string,
  _reason: string,
  _authorizedBy: string
): Promise<OrderResponse> {
  await initDb();
  const db = getDb();
  const order = findOrderRecord(orderId);
  const item = db.order_items.find((i) => i.id === itemId && i.orderId === orderId);
  if (!item) throw new Error('Order item not found');
  item.status = 'VOIDED';
  item.updatedAt = nowIso();

  const remaining = db.order_items.filter((i) => i.orderId === orderId && i.status !== 'VOIDED');
  order.subtotal = round2(remaining.reduce((sum, i) => sum + i.subtotal, 0));
  order.totalAmount = round2(order.subtotal + order.deliveryFee + order.serviceFee - order.discountAmount);
  order.updatedAt = nowIso();
  await save('orders', 'order_items');
  const enriched = enrichOrder(order);
  emitOrderEvent('ORDER_UPDATE', enriched);
  return enriched;
}

/** Re-export type for API layer convenience. */
export type { OrderRecord };
