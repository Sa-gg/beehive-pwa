// ============================================================================
// Customers (users with role CUSTOMER) — port of customers repository/service
// ============================================================================

import * as bcrypt from 'bcryptjs';
import { getDb, initDb, save } from '../db';
import { nowIso, type UserRecord } from '../types';

export interface CustomerDTO {
  id: string;
  email: string;
  name: string;
  role: 'CUSTOMER';
  phone: string | null;
  loyaltyPoints: number;
  cardNumber: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

function toDTO(user: UserRecord): CustomerDTO {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: 'CUSTOMER',
    phone: user.phone,
    loyaltyPoints: user.loyaltyPoints ?? 0,
    cardNumber: user.cardNumber,
    isActive: user.isActive,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function getAll(filters?: { isActive?: boolean; search?: string }): Promise<CustomerDTO[]> {
  await initDb();
  let customers = getDb().users.filter((u) => u.role === 'CUSTOMER');
  if (filters?.isActive !== undefined) customers = customers.filter((u) => u.isActive === filters.isActive);
  if (filters?.search) {
    const q = filters.search.toLowerCase();
    customers = customers.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q)
    );
  }
  return customers
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .map(toDTO);
}

export async function getById(id: string): Promise<CustomerDTO> {
  await initDb();
  const user = getDb().users.find((u) => u.id === id);
  if (!user) throw new Error('Customer not found');
  return toDTO(user);
}

export async function create(data: {
  email: string;
  password: string;
  name: string;
  phone?: string | null;
  cardNumber?: string | null;
}): Promise<CustomerDTO> {
  await initDb();
  if (!EMAIL_RE.test(data.email || '')) throw new Error('Invalid email format');
  const db = getDb();
  if (db.users.some((u) => u.email.toLowerCase() === data.email.toLowerCase())) {
    throw new Error('Email already exists');
  }
  if (data.cardNumber && db.users.some((u) => u.cardNumber === data.cardNumber)) {
    throw new Error('Card number already exists');
  }
  if (!data.password || data.password.length < 6) {
    throw new Error('Password must be at least 6 characters');
  }
  const now = nowIso();
  const user: UserRecord = {
    id: `USR-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
    email: data.email,
    password: await bcrypt.hash(data.password, 10),
    name: data.name,
    role: 'CUSTOMER',
    phone: data.phone || null,
    cardNumber: data.cardNumber || null,
    loyaltyPoints: 0,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };
  db.users.push(user);
  await save('users');
  return toDTO(user);
}

export async function update(
  id: string,
  data: Partial<{
    email: string;
    name: string;
    phone: string | null;
    loyaltyPoints: number;
    cardNumber: string | null;
    isActive: boolean;
  }>
): Promise<CustomerDTO> {
  await initDb();
  const db = getDb();
  const user = db.users.find((u) => u.id === id);
  if (!user) throw new Error('Customer not found');

  if (data.email !== undefined) {
    if (!EMAIL_RE.test(data.email)) throw new Error('Invalid email format');
    if (db.users.some((u) => u.id !== id && u.email.toLowerCase() === data.email!.toLowerCase())) {
      throw new Error('Email already exists');
    }
    user.email = data.email;
  }
  if (data.cardNumber) {
    if (db.users.some((u) => u.id !== id && u.cardNumber === data.cardNumber)) {
      throw new Error('Card number already exists');
    }
  }
  if (data.name !== undefined) user.name = data.name;
  if (data.phone !== undefined) user.phone = data.phone;
  if (data.loyaltyPoints !== undefined) user.loyaltyPoints = data.loyaltyPoints;
  if (data.cardNumber !== undefined) user.cardNumber = data.cardNumber;
  if (data.isActive !== undefined) user.isActive = data.isActive;
  user.updatedAt = nowIso();
  await save('users');
  return toDTO(user);
}

export async function remove(id: string): Promise<void> {
  await initDb();
  const db = getDb();
  const index = db.users.findIndex((u) => u.id === id);
  if (index === -1) throw new Error('Customer not found');
  db.users.splice(index, 1);
  await save('users');
}

export async function getStats() {
  await initDb();
  const customers = getDb().users.filter((u) => u.role === 'CUSTOMER');
  const totalLoyaltyPoints = customers.reduce((sum, c) => sum + (c.loyaltyPoints || 0), 0);
  return {
    totalCustomers: customers.length,
    activeCustomers: customers.filter((c) => c.isActive).length,
    totalLoyaltyPoints,
    averageLoyaltyPoints: customers.length > 0 ? totalLoyaltyPoints / customers.length : 0,
  };
}

export async function addLoyaltyPoints(id: string, points: number): Promise<CustomerDTO> {
  await initDb();
  const user = getDb().users.find((u) => u.id === id);
  if (!user) throw new Error('Customer not found');
  user.loyaltyPoints = Math.max(0, (user.loyaltyPoints || 0) + points);
  user.updatedAt = nowIso();
  await save('users');
  return toDTO(user);
}
