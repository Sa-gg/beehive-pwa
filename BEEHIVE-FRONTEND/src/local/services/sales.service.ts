// ============================================================================
// Sales reports — port of BEEHIVE-BACKEND sales repository + service
// ============================================================================

import { getDb, initDb } from '../db';
import type { OrderRecord } from '../types';

export interface SalesReportFilters {
  period?: 'today' | 'week' | 'month';
  startDate?: string;
  endDate?: string;
}

function getDateRange(filters: SalesReportFilters): { startDate: Date; endDate: Date } {
  const now = new Date();
  const endDate = filters.endDate
    ? new Date(filters.endDate)
    : new Date(new Date(now).setHours(23, 59, 59, 999));
  let startDate: Date;

  if (filters.period === 'today') {
    startDate = new Date(new Date(now).setHours(0, 0, 0, 0));
  } else if (filters.period === 'week') {
    startDate = new Date(now);
    startDate.setDate(startDate.getDate() - 7);
    startDate.setHours(0, 0, 0, 0);
  } else if (filters.period === 'month') {
    startDate = new Date(now);
    startDate.setDate(startDate.getDate() - 30);
    startDate.setHours(0, 0, 0, 0);
  } else if (filters.startDate) {
    startDate = new Date(filters.startDate);
  } else {
    startDate = new Date(now);
    startDate.setDate(startDate.getDate() - 7);
    startDate.setHours(0, 0, 0, 0);
  }
  return { startDate, endDate };
}

function paidOrdersInRange(startDate: Date, endDate: Date): OrderRecord[] {
  const start = startDate.getTime();
  const end = endDate.getTime();
  return getDb()
    .orders.filter((o) => {
      if (o.paymentStatus !== 'PAID') return false;
      const ts = new Date(o.createdAt).getTime();
      return ts >= start && ts <= end;
    })
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

export async function getSalesReport(filters: SalesReportFilters) {
  await initDb();
  const db = getDb();
  const { startDate, endDate } = getDateRange(filters);

  const orders = paidOrdersInRange(startDate, endDate);
  const totalRevenue = orders.reduce((sum, o) => sum + o.totalAmount, 0);
  const totalOrders = orders.length;

  // Previous period (same length immediately before startDate)
  const periodLength = endDate.getTime() - startDate.getTime();
  const prevStart = startDate.getTime() - periodLength;
  const prevEnd = startDate.getTime();
  const previousRevenue = db.orders
    .filter((o) => {
      if (o.paymentStatus !== 'PAID') return false;
      const ts = new Date(o.createdAt).getTime();
      return ts >= prevStart && ts < prevEnd;
    })
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const averageOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0;
  const daysDiff = Math.max(1, Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)));
  const dailyAverage = totalRevenue / daysDiff;
  const revenueGrowth =
    previousRevenue > 0 ? ((totalRevenue - previousRevenue) / previousRevenue) * 100 : 0;

  // Daily sales
  const dailyMap = new Map<string, { totalSales: number; orders: number }>();
  for (const order of orders) {
    const dateKey = new Date(order.createdAt).toISOString().split('T')[0];
    const existing = dailyMap.get(dateKey);
    if (existing) {
      existing.totalSales += order.totalAmount;
      existing.orders += 1;
    } else {
      dailyMap.set(dateKey, { totalSales: order.totalAmount, orders: 1 });
    }
  }
  const dailySales = Array.from(dailyMap.entries()).map(([date, data]) => ({
    date,
    totalSales: data.totalSales,
    totalOrders: data.orders,
    averageOrder: data.orders > 0 ? data.totalSales / data.orders : 0,
  }));

  // Order items of paid orders in range
  const paidOrderIds = new Set(orders.map((o) => o.id));
  const orderItems = db.order_items.filter((i) => paidOrderIds.has(i.orderId));

  // Top selling items
  const itemSales = new Map<string, { itemId: string; itemName: string; quantity: number; revenue: number }>();
  for (const item of orderItems) {
    const existing = itemSales.get(item.menuItemId);
    const name = db.menu_items.find((m) => m.id === item.menuItemId)?.name || item.menuItemId;
    if (existing) {
      existing.quantity += item.quantity;
      existing.revenue += item.subtotal;
    } else {
      itemSales.set(item.menuItemId, {
        itemId: item.menuItemId,
        itemName: name,
        quantity: item.quantity,
        revenue: item.subtotal,
      });
    }
  }
  const topSellingItems = Array.from(itemSales.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  // Category sales
  const categoryMap = new Map<string, { revenue: number; orders: Set<string> }>();
  for (const item of orderItems) {
    const menuItem = db.menu_items.find((m) => m.id === item.menuItemId);
    const categoryRecord = menuItem ? db.categories.find((c) => c.id === menuItem.categoryId) : undefined;
    const category = categoryRecord?.displayName || menuItem?.categoryId || 'Uncategorized';
    const existing = categoryMap.get(category);
    if (existing) {
      existing.revenue += item.subtotal;
      existing.orders.add(item.orderId);
    } else {
      categoryMap.set(category, { revenue: item.subtotal, orders: new Set([item.orderId]) });
    }
  }
  const catTotalRevenue = Array.from(categoryMap.values()).reduce((sum, c) => sum + c.revenue, 0);
  const categorySales = Array.from(categoryMap.entries()).map(([category, data]) => ({
    category,
    revenue: data.revenue,
    orders: data.orders.size,
    percentage: catTotalRevenue > 0 ? (data.revenue / catTotalRevenue) * 100 : 0,
  }));

  // Hourly sales (24h, local time)
  const hourlyMap = new Map<number, { orders: number; revenue: number }>();
  for (const order of orders) {
    const hour = new Date(order.createdAt).getHours();
    const existing = hourlyMap.get(hour);
    if (existing) {
      existing.orders += 1;
      existing.revenue += order.totalAmount;
    } else {
      hourlyMap.set(hour, { orders: 1, revenue: order.totalAmount });
    }
  }
  const hourlySales = [];
  for (let hour = 0; hour < 24; hour++) {
    const data = hourlyMap.get(hour) || { orders: 0, revenue: 0 };
    hourlySales.push({ hour, orders: data.orders, revenue: data.revenue });
  }

  return {
    metrics: {
      totalRevenue,
      totalOrders,
      averageOrderValue,
      dailyAverage,
      previousPeriodRevenue: previousRevenue,
      revenueGrowth,
    },
    dailySales,
    topSellingItems,
    categorySales,
    hourlySales,
    period: {
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      type: (filters.period || 'custom') as 'today' | 'week' | 'month' | 'custom',
    },
  };
}
