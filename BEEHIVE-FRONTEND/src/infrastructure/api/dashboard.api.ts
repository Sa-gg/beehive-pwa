import { callLocal } from './localCall';
import * as dashboardService from '../../local/services/dashboard.service';

export interface DashboardStats {
  totalSales: number;
  ordersToday: number;
  activeCustomers: number;
  pendingOrders: number;
  salesChange: number;
  ordersChange: number;
  customersChange: number;
}

export interface DashboardResponse {
  stats: DashboardStats;
}

export const dashboardApi = {
  async getStats(): Promise<DashboardResponse> {
    return callLocal(() => dashboardService.getStats());
  },
};
