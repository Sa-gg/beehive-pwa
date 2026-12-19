// ============================================================================
// Expenses — port of BEEHIVE-BACKEND expenses repository + service
// ============================================================================

import { getDb, initDb, save } from '../db';
import { nowIso, type ExpenseCategory, type ExpenseFrequency, type ExpenseRecord } from '../types';

export type { ExpenseCategory, ExpenseFrequency };

export interface ExpenseDTO {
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

function toDTO(e: ExpenseRecord): ExpenseDTO {
  return {
    id: e.id,
    category: e.category,
    date: e.date,
    amount: e.amount,
    description: e.description,
    frequency: e.frequency,
    attachment: e.attachment,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function parseDate(value: string): Date {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid date format');
  return d;
}

export async function getAll(filters?: {
  startDate?: string;
  endDate?: string;
  category?: ExpenseCategory;
  frequency?: ExpenseFrequency;
}): Promise<ExpenseDTO[]> {
  await initDb();
  let expenses = getDb().expenses.slice();
  if (filters?.startDate || filters?.endDate) {
    const start = filters.startDate ? parseDate(filters.startDate).getTime() : null;
    const end = filters.endDate ? parseDate(filters.endDate).getTime() : null;
    expenses = expenses.filter((e) => {
      const ts = new Date(e.date).getTime();
      if (start !== null && ts < start) return false;
      if (end !== null && ts > end) return false;
      return true;
    });
  }
  if (filters?.category) expenses = expenses.filter((e) => e.category === filters.category);
  if (filters?.frequency) expenses = expenses.filter((e) => e.frequency === filters.frequency);
  return expenses
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .map(toDTO);
}

export async function getById(id: string): Promise<ExpenseDTO> {
  await initDb();
  const e = getDb().expenses.find((x) => x.id === id);
  if (!e) throw new Error('Expense not found');
  return toDTO(e);
}

export async function create(data: {
  category: ExpenseCategory;
  date: string;
  amount: number;
  description: string;
  frequency: ExpenseFrequency;
  attachment?: string;
}): Promise<ExpenseDTO> {
  await initDb();
  if (!(data.amount > 0)) throw new Error('Amount must be greater than 0');
  const date = parseDate(data.date);
  const now = nowIso();
  const expense: ExpenseRecord = {
    id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`,
    category: data.category,
    date: date.toISOString(),
    amount: data.amount,
    description: data.description,
    frequency: data.frequency,
    attachment: data.attachment || null,
    createdAt: now,
    updatedAt: now,
  };
  getDb().expenses.push(expense);
  await save('expenses');
  return toDTO(expense);
}

export async function update(
  id: string,
  data: Partial<{
    category: ExpenseCategory;
    date: string;
    amount: number;
    description: string;
    frequency: ExpenseFrequency;
    attachment: string;
  }>
): Promise<ExpenseDTO> {
  await initDb();
  const expense = getDb().expenses.find((x) => x.id === id);
  if (!expense) throw new Error('Expense not found');
  if (data.amount !== undefined && !(data.amount > 0)) throw new Error('Amount must be greater than 0');
  if (data.date !== undefined) {
    expense.date = parseDate(data.date).toISOString();
  }
  if (data.category !== undefined) expense.category = data.category;
  if (data.amount !== undefined) expense.amount = data.amount;
  if (data.description !== undefined) expense.description = data.description;
  if (data.frequency !== undefined) expense.frequency = data.frequency;
  if (data.attachment !== undefined) expense.attachment = data.attachment;
  expense.updatedAt = nowIso();
  await save('expenses');
  return toDTO(expense);
}

export async function remove(id: string): Promise<void> {
  await initDb();
  const db = getDb();
  const index = db.expenses.findIndex((x) => x.id === id);
  if (index === -1) throw new Error('Expense not found');
  db.expenses.splice(index, 1);
  await save('expenses');
}

export async function getSummary(startDate?: string, endDate?: string) {
  await initDb();
  const now = new Date();
  const start = startDate
    ? parseDate(startDate)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const end = endDate
    ? parseDate(endDate)
    : new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
  const startMs = start.getTime();
  const endMs = end.getTime();

  const all = getDb().expenses;
  const inRange = all.filter((e) => {
    const ts = new Date(e.date).getTime();
    return ts >= startMs && ts <= endMs;
  });

  const totalExpenses = inRange.reduce((sum, e) => sum + e.amount, 0);

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).getTime();
  const monthlyTotal = all
    .filter((e) => {
      const ts = new Date(e.date).getTime();
      return ts >= monthStart && ts <= monthEnd;
    })
    .reduce((sum, e) => sum + e.amount, 0);

  // Category breakdown
  const catTotals = new Map<string, number>();
  for (const e of inRange) catTotals.set(e.category, (catTotals.get(e.category) || 0) + e.amount);
  const categoryBreakdown = Array.from(catTotals.entries()).map(([category, total]) => ({
    category,
    total,
    percentage: totalExpenses > 0 ? (total / totalExpenses) * 100 : 0,
  }));

  // Frequency breakdown
  const freq = new Map<string, { total: number; count: number }>();
  for (const e of inRange) {
    const entry = freq.get(e.frequency) || { total: 0, count: 0 };
    entry.total += e.amount;
    entry.count += 1;
    freq.set(e.frequency, entry);
  }
  const frequencyBreakdown = Array.from(freq.entries()).map(([frequency, data]) => ({
    frequency,
    total: data.total,
    count: data.count,
  }));

  return { totalExpenses, monthlyTotal, categoryBreakdown, frequencyBreakdown };
}
