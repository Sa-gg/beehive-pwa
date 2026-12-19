import { callLocal } from './localCall';
import { getDeviceId } from '../../shared/utils/deviceId';
import * as ordersService from '../../local/services/orders.service';

// Payment status enum matching backend
export type PaymentStatus = 'UNPAID' | 'PAID' | 'REFUNDED' | 'COMPLIMENTARY' | 'WRITTEN_OFF' | 'VOIDED';
export type OrderStatus = 'PENDING' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
export type OrderItemStatus = 'PREPARING' | 'COMPLETED' | 'VOIDED';

// Order item add-on for creating orders
export interface OrderItemAddonRequest {
  addonItemId: string;
  quantity: number;
  unitPrice: number;
}

export interface OrderItem {
  menuItemId: string;
  quantity: number;
  price: number;
  variantId?: string;
  notes?: string;
  addons?: OrderItemAddonRequest[];
}

export interface CreateOrderRequest {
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
  items: OrderItem[];
  paymentMethod?: string;
  deviceId?: string;
}

export interface UpdateOrderRequest {
  customerName?: string;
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
  customerPhone?: string;
  loyaltyCardCode?: string;
}

export interface OrderItemAddonResponse {
  id: string;
  addonItemId: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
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
  // Loyalty info (included when payment is processed)
  loyaltyStampAwarded?: boolean;
  loyaltyMessage?: string;
  loyaltyRewardUnlocked?: boolean;
  currentStamps?: number;
  availableRewards?: number;
  order_items: Array<{
    id: string;
    orderId: string;
    menuItemId: string;
    quantity: number;
    price: number;
    subtotal: number;
    status: OrderItemStatus;
    variantId?: string | null;
    notes?: string | null;
    variant?: {
      id: string;
      name: string;
      priceDelta: number;
    } | null;
    order_item_addons?: OrderItemAddonResponse[];
    createdAt: string;
    updatedAt: string;
    menu_items?: {
      name: string;
      category?: { id: string; name: string; displayName: string } | null;
      image: string | null;
      itemType?: string;
    };
  }>;
}

const asOrder = async (p: Promise<unknown>) => (await p) as unknown as OrderResponse;
const asOrders = async (p: Promise<unknown>) => (await p) as unknown as OrderResponse[];

export const ordersApi = {
  // Get all orders (optionally filtered by status)
  getAll: async (status?: string): Promise<OrderResponse[]> => {
    return callLocal(() => asOrders(ordersService.getAll(status)));
  },

  // Get order by ID
  getById: async (id: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.getById(id)));
  },

  // Track order by order number (for guests)
  trackByOrderNumber: async (orderNumber: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.trackByOrderNumber(orderNumber)));
  },

  // Get orders for current device (guest tracking)
  getMyOrders: async (): Promise<OrderResponse[]> => {
    const deviceId = getDeviceId();
    return callLocal(() => asOrders(ordersService.getAll({ deviceId, limit: 20 })));
  },

  // Create new order (automatically includes device ID for guests)
  create: async (data: CreateOrderRequest): Promise<OrderResponse> => {
    const deviceId = getDeviceId();
    return callLocal(() => asOrder(ordersService.create({ ...(data as any), deviceId })));
  },

  // Update order
  update: async (id: string, data: UpdateOrderRequest): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.update(id, data)));
  },

  // Delete order
  delete: async (id: string): Promise<void> => {
    return callLocal(() => ordersService.remove(id));
  },

  // Update order status
  updateStatus: async (id: string, status: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.updateStatus(id, status)));
  },

  // Mark order as paid
  markAsPaid: async (id: string, paymentMethod: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.markAsPaid(id, paymentMethod)));
  },

  // Get linked orders (reorders)
  getLinkedOrders: async (id: string): Promise<OrderResponse[]> => {
    return callLocal(() => asOrders(ordersService.getLinkedOrders(id)));
  },

  // Merge orders for single receipt/payment
  mergeOrders: async (orderIds: string[]): Promise<{
    success: boolean;
    data: {
      mergedOrderIds: string[];
      orderNumbers: string[];
      customerName: string | null;
      tableNumber: string | null;
      items: Array<{
        menuItemId: string;
        name: string;
        quantity: number;
        price: number;
        subtotal: number;
      }>;
      subtotal: number;
      tax: number;
      totalAmount: number;
      orderType: string;
    };
  }> => {
    return callLocal(async () => {
      const data = await ordersService.mergeOrders(orderIds);
      return { success: true, data: data as any };
    });
  },

  // Mark merged orders as paid
  markMergedOrdersAsPaid: async (orderIds: string[], paymentMethod: string): Promise<OrderResponse[]> => {
    return callLocal(() => asOrders(ordersService.markMergedOrdersAsPaid(orderIds, paymentMethod)));
  },

  // Void an order (requires manager authorization)
  voidOrder: async (id: string, reason: string, authorizedBy: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.voidOrder(id, { reason, authorizedBy })));
  },

  // Refund a paid order (requires manager authorization)
  refundOrder: async (id: string, reason: string, authorizedBy: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.refundOrder(id, { reason, authorizedBy })));
  },

  // Mark order as complimentary (requires manager authorization)
  markAsComplimentary: async (id: string, reason: string, authorizedBy: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.markAsComplimentary(id, { reason, authorizedBy })));
  },

  // Write off an unpaid order (customer left without paying, requires manager authorization)
  writeOff: async (id: string, reason: string, authorizedBy: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.writeOff(id, { reason, authorizedBy })));
  },

  // Mark order as paid with optional payment method
  markAsPaidSimple: async (id: string, paymentMethod?: string): Promise<OrderResponse> => {
    return callLocal(() =>
      asOrder(
        ordersService.update(id, {
          paymentStatus: 'PAID',
          paymentMethod: paymentMethod || 'CASH',
          paidAt: new Date().toISOString(),
        })
      )
    );
  },

  // ============================================
  // TAB ORDER METHODS (Item-level management)
  // ============================================

  // Add items to an existing tab order (unpaid order)
  addItemsToTab: async (orderId: string, items: OrderItem[]): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.addItemsToTab(orderId, items as any)));
  },

  // Update individual order item status
  updateOrderItemStatus: async (
    orderId: string,
    itemId: string,
    status: 'PREPARING' | 'COMPLETED' | 'VOIDED'
  ): Promise<any> => {
    return callLocal(() => ordersService.updateOrderItemStatus(orderId, itemId, status));
  },

  // Mark all items in a tab order as completed
  markAllItemsCompleted: async (orderId: string): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.markAllItemsCompleted(orderId)));
  },

  // Void a single order item (requires manager authorization)
  voidOrderItem: async (
    orderId: string,
    itemId: string,
    reason: string,
    authorizedBy: string
  ): Promise<OrderResponse> => {
    return callLocal(() => asOrder(ordersService.voidOrderItem(orderId, itemId, reason, authorizedBy)));
  },
};
