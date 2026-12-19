import { callLocal } from './localCall';
import * as salesService from '../../local/services/sales.service';

export interface SalesMetrics {
  totalRevenue: number;
  totalOrders: number;
  averageOrderValue: number;
  dailyAverage: number;
  previousPeriodRevenue: number;
  revenueGrowth: number;
}

export interface DailySales {
  date: string;
  totalSales: number;
  totalOrders: number;
  averageOrder: number;
}

export interface TopSellingItem {
  itemId: string;
  itemName: string;
  quantity: number;
  revenue: number;
}

export interface CategorySales {
  category: string;
  revenue: number;
  orders: number;
  percentage: number;
}

export interface HourlySales {
  hour: number;
  orders: number;
  revenue: number;
}

export interface SalesReport {
  metrics: SalesMetrics;
  dailySales: DailySales[];
  topSellingItems: TopSellingItem[];
  categorySales: CategorySales[];
  hourlySales: HourlySales[];
  period: {
    startDate: string;
    endDate: string;
    type: 'today' | 'week' | 'month' | 'custom';
  };
}

export const salesApi = {
  async getReport(filters: {
    period?: 'today' | 'week' | 'month';
    startDate?: string;
    endDate?: string;
  }): Promise<SalesReport> {
    return callLocal(async () =>
      (await salesService.getSalesReport(filters)) as unknown as SalesReport
    );
  },
};
