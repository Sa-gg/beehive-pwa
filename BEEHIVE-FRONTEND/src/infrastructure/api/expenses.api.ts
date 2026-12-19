import { callLocal } from './localCall';
import * as expensesService from '../../local/services/expenses.service';

export const ExpenseCategory = {
  RENT_LEASE: 'RENT_LEASE',
  UTILITIES: 'UTILITIES',
  ADMINISTRATIVE_SALARIES: 'ADMINISTRATIVE_SALARIES',
  SOFTWARE_SUBSCRIPTIONS: 'SOFTWARE_SUBSCRIPTIONS',
  MAINTENANCE: 'MAINTENANCE',
  OTHER: 'OTHER'
} as const

export type ExpenseCategory = typeof ExpenseCategory[keyof typeof ExpenseCategory]

export const ExpenseFrequency = {
  ONE_TIME: 'ONE_TIME',
  MONTHLY: 'MONTHLY',
  QUARTERLY: 'QUARTERLY',
  ANNUAL: 'ANNUAL'
} as const

export type ExpenseFrequency = typeof ExpenseFrequency[keyof typeof ExpenseFrequency]

export interface Expense {
  id: string
  category: ExpenseCategory
  date: string
  amount: number
  description: string
  frequency: ExpenseFrequency
  attachment?: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateExpenseDTO {
  category: ExpenseCategory
  date: string
  amount: number
  description: string
  frequency: ExpenseFrequency
  attachment?: string
}

export interface UpdateExpenseDTO {
  category?: ExpenseCategory
  date?: string
  amount?: number
  description?: string
  frequency?: ExpenseFrequency
  attachment?: string
}

export interface ExpenseFilters {
  startDate?: string
  endDate?: string
  category?: ExpenseCategory
  frequency?: ExpenseFrequency
}

export interface ExpenseSummary {
  totalExpenses: number
  monthlyTotal: number
  categoryBreakdown: {
    category: string
    total: number
    percentage: number
  }[]
  frequencyBreakdown: {
    frequency: string
    total: number
    count: number
  }[]
}

export const expensesApi = {
  async getAll(filters?: ExpenseFilters): Promise<Expense[]> {
    return callLocal(async () => (await expensesService.getAll(filters)) as unknown as Expense[]);
  },

  async getById(id: string): Promise<Expense> {
    return callLocal(async () => (await expensesService.getById(id)) as unknown as Expense);
  },

  async create(data: CreateExpenseDTO): Promise<Expense> {
    return callLocal(async () => (await expensesService.create(data)) as unknown as Expense);
  },

  async update(id: string, data: UpdateExpenseDTO): Promise<Expense> {
    return callLocal(async () => (await expensesService.update(id, data)) as unknown as Expense);
  },

  async delete(id: string): Promise<void> {
    return callLocal(() => expensesService.remove(id));
  },

  async getSummary(startDate?: string, endDate?: string): Promise<ExpenseSummary> {
    return callLocal(() => expensesService.getSummary(startDate, endDate));
  }
}

// Helper function to convert category enum to display text
export const getCategoryDisplay = (category: ExpenseCategory | string): string => {
  const displayMap: Record<string, string> = {
    RENT_LEASE: 'Rent/Lease',
    UTILITIES: 'Utilities (Water/Electricity/Gas)',
    ADMINISTRATIVE_SALARIES: 'Administrative Salaries',
    SOFTWARE_SUBSCRIPTIONS: 'Software/Subscriptions',
    MAINTENANCE: 'Maintenance',
    OTHER: 'Other'
  }
  return displayMap[category] || category
}

// Helper function to convert frequency enum to display text
export const getFrequencyDisplay = (frequency: ExpenseFrequency | string): string => {
  const displayMap: Record<string, string> = {
    ONE_TIME: 'One-Time',
    MONTHLY: 'Monthly',
    QUARTERLY: 'Quarterly',
    ANNUAL: 'Annual'
  }
  return displayMap[frequency] || frequency
}
