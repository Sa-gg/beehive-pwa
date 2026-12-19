// ============================================================================
// Local (browser-side) database record types.
// These mirror the PostgreSQL/Prisma schema + extra fields used by the UI.
// All dates are stored as ISO strings inside IndexedDB.
// ============================================================================

export type UserRole = 'CUSTOMER' | 'CASHIER' | 'COOK' | 'MANAGER' | 'ADMIN';
export type MenuItemType = 'BASE' | 'ADDON' | 'DRINK';
export type OrderType = 'DINE_IN' | 'TAKEOUT' | 'DELIVERY';
export type OrderStatus = 'PENDING' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
export type OrderItemStatus = 'PREPARING' | 'COMPLETED' | 'VOIDED';
export type PaymentStatus = 'UNPAID' | 'PAID' | 'REFUNDED' | 'COMPLIMENTARY' | 'WRITTEN_OFF' | 'VOIDED';
export type InventoryCategory = 'INGREDIENTS' | 'BEVERAGES' | 'PACKAGING' | 'SUPPLIES';
export type InventoryStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'DISCREPANCY';
export type ExpenseCategory =
  | 'RENT_LEASE'
  | 'UTILITIES'
  | 'ADMINISTRATIVE_SALARIES'
  | 'SOFTWARE_SUBSCRIPTIONS'
  | 'MAINTENANCE'
  | 'OTHER';
export type ExpenseFrequency = 'ONE_TIME' | 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
export type StockTransactionType = 'IN' | 'OUT';
export type StockTransactionReason =
  | 'PURCHASE'
  | 'ORDER'
  | 'WASTE'
  | 'ADJUSTMENT'
  | 'RECONCILIATION'
  | 'VOID'
  | 'CREATED'
  | 'EDITED'
  | 'DELETED';
export type StockTransactionStatus = 'NORMAL' | 'DISCREPANCY';
export type LoyaltyTransactionType =
  | 'STAMP_EARNED'
  | 'STAMP_REVERSED'
  | 'REWARD_UNLOCKED'
  | 'REWARD_REDEEMED'
  | 'CARD_ISSUED'
  | 'CARD_LINKED';

export interface UserRecord {
  id: string;
  email: string;
  password: string; // bcrypt hash
  name: string;
  role: UserRole;
  phone: string | null;
  cardNumber: string | null;
  loyaltyPoints: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface CategoryRecord {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MenuItemRecord {
  id: string;
  name: string;
  price: number;
  cost: number | null;
  image: string | null;
  description: string | null;
  available: boolean;
  featured: boolean;
  prepTime: number | null;
  createdAt: string;
  updatedAt: string;
  categoryId: string;
  itemType: MenuItemType;
  showInMenu: boolean;
  archived: boolean;
  outOfStock: boolean;
}

export interface VariantRecord {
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

export interface AddonLinkRecord {
  id: string;
  baseItemId: string;
  addonItemId: string;
  maxQuantity: number;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface IngredientRecord {
  id: string;
  menuItemId: string;
  inventoryItemId: string;
  variantId: string | null;
  quantity: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  customerName: string | null;
  customerPhone: string | null;
  loyaltyCardCode: string | null;
  tableNumber: string | null;
  status: OrderStatus;
  subtotal: number;
  tax: number;
  totalAmount: number;
  paymentMethod: string | null;
  paymentStatus: PaymentStatus;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
  orderType: OrderType;
  linkedOrderId: string | null;
  createdBy: string | null;
  deviceId: string | null;
  processedBy: string | null;
  authorizedBy: string | null;
  discountAmount: number;
  notes: string | null;
  paidAt: string | null;
  cashReceived: number | null;
  changeAmount: number | null;
  deliveryFee: number;
  serviceFee: number;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  menuItemId: string;
  quantity: number;
  price: number;
  subtotal: number;
  status: OrderItemStatus;
  createdAt: string;
  updatedAt: string;
  variantId: string | null;
  notes: string | null;
}

export interface OrderItemAddonRecord {
  id: string;
  orderItemId: string;
  addonItemId: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  createdAt: string;
}

export interface InventoryItemRecord {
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
  lastRestocked: string;
  createdAt: string;
  updatedAt: string;
  restockFrequencyDays: number | null;
  archived: boolean;
}

export interface StockTransactionRecord {
  id: string;
  inventoryItemId: string;
  type: StockTransactionType;
  reason: StockTransactionReason;
  quantity: number;
  balanceBefore: number | null;
  balanceAfter: number | null;
  status: StockTransactionStatus;
  referenceId: string | null;
  receiptImage: string | null;
  userId: string | null;
  notes: string | null;
  createdAt: string;
}

export interface StockAuditRecord {
  id: string;
  stockTransactionId: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  changedBy: string | null;
  changedAt: string;
}

export interface ExpenseRecord {
  id: string;
  category: ExpenseCategory;
  date: string;
  amount: number;
  description: string;
  frequency: ExpenseFrequency;
  attachment: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyCustomerRecord {
  id: string;
  customerPhone: string | null;
  customerEmail: string | null;
  deviceId: string | null;
  customerName: string | null;
  cardCode: string | null;
  currentStamps: number;
  totalStamps: number;
  rewardsEarned: number;
  rewardsRedeemed: number;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyTransactionRecord {
  id: string;
  customerLoyaltyId: string;
  type: LoyaltyTransactionType;
  orderId: string | null;
  orderNumber: string | null;
  stampsBefore: number;
  stampsAfter: number;
  stampsChange: number;
  rewardItemId: string | null;
  rewardItemName: string | null;
  notes: string | null;
  processedBy: string | null;
  createdAt: string;
}

export interface UploadRecord {
  filename: string;
  path: string;
  mime: string;
  size: number;
  dataUrl: string;
  createdAt: string;
}

export interface SettingsRecord {
  openTime: string;
  closeTime: string;
  lastResetDate: string | null;
  managerPin: string;
  autoOutOfStockWhenIngredientsRunOut: boolean;
  autoMarkInStockWhenAvailable: boolean;
  cashChangeEnabled: boolean;
  printKitchenCopy: boolean;
  printKitchenCopyForOpenTab: boolean;
  linkedOrdersEnabled: boolean;
  loyaltySystemEnabled: boolean;
  allowVoidOrderItem: boolean;
  cashierCanVoidWithoutPin: boolean;
  cashierCanRefundWithoutPin: boolean;
  cashierCanComplimentaryWithoutPin: boolean;
  cashierCanWriteOffWithoutPin: boolean;
  cashierCanVoidAndReorderWithoutPin: boolean;
  cashierCanApplyServiceAmount: boolean;
  cashierCanApplyDiscount: boolean;
  cashierCanApplyDeliveryAmount: boolean;
}

export interface DbMeta {
  schemaVersion: number;
  seededAt: string;
  forceResetOrderNumbers?: boolean;
}

export const CURRENT_SCHEMA_VERSION = 1;

/** Generate a reasonably unique id (crypto.randomUUID when available). */
export function uid(prefix = ''): string {
  let core: string;
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    core = crypto.randomUUID();
  } else {
    core = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random()
      .toString(36)
      .slice(2)}`;
  }
  return prefix ? `${prefix}_${core}` : core;
}

export const nowIso = (): string => new Date().toISOString();
