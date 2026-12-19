// ============================================================================
// Dashboard stats — port of BEEHIVE-BACKEND dashboard repository
// ============================================================================

import { getDb, initDb } from '../db';

export async function getStats() {
  await initDb();
  const db = getDb();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const t0 = startOfToday.getTime();
  const y0 = startOfYesterday.getTime();

  const createdAtMs = (iso: string) => new Date(iso).getTime();

  const todayPaidOrders = db.orders.filter(
    (o) =>
      createdAtMs(o.createdAt) >= t0 &&
      o.paymentStatus === 'PAID' &&
      o.status !== 'CANCELLED'
  );
  const yesterdayPaidOrders = db.orders.filter((o) => {
    const ts = createdAtMs(o.createdAt);
    return ts >= y0 && ts < t0 && o.paymentStatus === 'PAID' && o.status !== 'CANCELLED';
  });

  const countedStatuses = ['PENDING', 'PREPARING', 'READY', 'COMPLETED'];
  const todayOrders = db.orders.filter((o) => {
    const ts = createdAtMs(o.createdAt);
    return ts >= t0 && countedStatuses.includes(o.status);
  });
  const yesterdayOrders = db.orders.filter((o) => {
    const ts = createdAtMs(o.createdAt);
    return ts >= y0 && ts < t0 && countedStatuses.includes(o.status);
  });

  const totalSales = todayPaidOrders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
  const yesterdaySales = yesterdayPaidOrders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
  const salesChange =
    yesterdaySales > 0 ? ((totalSales - yesterdaySales) / yesterdaySales) * 100 : totalSales > 0 ? 100 : 0;

  const ordersToday = todayOrders.length;
  const ordersYesterday = yesterdayOrders.length;
  const ordersChange =
    ordersYesterday > 0 ? ((ordersToday - ordersYesterday) / ordersYesterday) * 100 : ordersToday > 0 ? 100 : 0;

  const pendingOrders = db.orders.filter((o) => o.status === 'PREPARING').length;

  return {
    stats: {
      totalSales,
      ordersToday,
      activeCustomers: 0,
      pendingOrders,
      salesChange,
      ordersChange,
      customersChange: 0,
    },
  };
}
