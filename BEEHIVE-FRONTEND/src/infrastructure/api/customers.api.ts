import { callLocal } from './localCall';
import * as customersService from '../../local/services/customers.service';

export const UserRole = {
  CUSTOMER: 'CUSTOMER',
  CASHIER: 'CASHIER',
  COOK: 'COOK',
  MANAGER: 'MANAGER',
  ADMIN: 'ADMIN'
} as const

export type UserRole = typeof UserRole[keyof typeof UserRole]

export interface Customer {
  id: string
  email: string
  name: string
  role: UserRole
  phone: string | null
  loyaltyPoints: number
  cardNumber: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
  lastLoginAt: string | null
}

export interface CreateCustomerDTO {
  email: string
  password: string
  name: string
  phone?: string | null
  cardNumber?: string | null
}

export interface UpdateCustomerDTO {
  email?: string
  name?: string
  phone?: string | null
  loyaltyPoints?: number
  cardNumber?: string | null
  isActive?: boolean
}

export interface CustomerFilters {
  isActive?: boolean
  search?: string
}

export interface CustomerStats {
  totalCustomers: number
  activeCustomers: number
  totalLoyaltyPoints: number
  averageLoyaltyPoints: number
}

export const customersApi = {
  async getAll(filters?: CustomerFilters): Promise<Customer[]> {
    return callLocal(async () => (await customersService.getAll(filters)) as unknown as Customer[]);
  },

  async getById(id: string): Promise<Customer> {
    return callLocal(async () => (await customersService.getById(id)) as unknown as Customer);
  },

  async create(data: CreateCustomerDTO): Promise<Customer> {
    return callLocal(async () => (await customersService.create(data)) as unknown as Customer);
  },

  async update(id: string, data: UpdateCustomerDTO): Promise<Customer> {
    return callLocal(async () => (await customersService.update(id, data)) as unknown as Customer);
  },

  async delete(id: string): Promise<void> {
    return callLocal(() => customersService.remove(id));
  },

  async getStats(): Promise<CustomerStats> {
    return callLocal(() => customersService.getStats());
  },

  async addLoyaltyPoints(id: string, points: number): Promise<Customer> {
    return callLocal(async () => (await customersService.addLoyaltyPoints(id, points)) as unknown as Customer);
  }
}

// Helper function to format customer status
export const getStatusDisplay = (isActive: boolean): string => {
  return isActive ? 'Active' : 'Inactive'
}

// Helper function to format role display
export const getRoleDisplay = (role: UserRole): string => {
  const roleMap: Record<UserRole, string> = {
    [UserRole.CUSTOMER]: 'Customer',
    [UserRole.CASHIER]: 'Cashier',
    [UserRole.COOK]: 'Cook',
    [UserRole.MANAGER]: 'Manager',
    [UserRole.ADMIN]: 'Admin'
  }
  return roleMap[role] || role
}
