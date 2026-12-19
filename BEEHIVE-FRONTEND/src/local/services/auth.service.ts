import * as bcrypt from 'bcryptjs';
import { getDb, initDb, save } from '../db';
import { makeToken, setSessionUser, getSessionUserId } from '../session';
import type { UserRecord, UserRole } from '../types';

interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  phone: string | null;
  loyaltyPoints: number;
  cardNumber: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

interface RegisterInput {
  phone: string;
  password: string;
  name: string;
  email?: string;
  role?: UserRole;
}

interface LoginInput {
  email?: string;
  phone?: string;
  username?: string;
  password: string;
}

function toPublicUser(user: UserRecord): PublicUser {
  const { password: _password, ...rest } = user;
  return { ...rest, loyaltyPoints: user.loyaltyPoints ?? 0 };
}

function findByEmail(email: string): UserRecord | undefined {
  const target = email.trim().toLowerCase();
  return getDb().users.find((u) => u.email.toLowerCase() === target);
}

function findByPhone(phone: string): UserRecord | undefined {
  const target = phone.replace(/\s/g, '');
  return getDb().users.find((u) => (u.phone || '').replace(/\s/g, '') === target);
}

export function getCurrentUserRecord(): UserRecord | null {
  const id = getSessionUserId();
  if (!id) return null;
  return getDb().users.find((u) => u.id === id) ?? null;
}

export function currentUserName(): string | null {
  return getCurrentUserRecord()?.name ?? null;
}

export async function login(data: LoginInput): Promise<{ user: PublicUser; token: string }> {
  await initDb();
  const identifier = (data.email || data.phone || data.username || '').trim();
  const password = data.password;
  if (!identifier || !password) {
    throw new Error('Email/phone and password are required');
  }

  let user: UserRecord | undefined;
  if (identifier.includes('@')) {
    user = findByEmail(identifier) || findByPhone(identifier);
  } else {
    user = findByPhone(identifier) || findByEmail(identifier);
  }

  if (!user) {
    throw new Error('Invalid email/phone or password');
  }
  if (!user.isActive) {
    throw new Error('Account is inactive. Please contact support.');
  }
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    throw new Error('Invalid email/phone or password');
  }

  const now = new Date().toISOString();
  user.lastLoginAt = now;
  user.updatedAt = now;
  await save('users');
  setSessionUser(user.id);
  return { user: toPublicUser(user), token: makeToken(user.id) };
}

export async function register(data: RegisterInput): Promise<{ user: PublicUser; token: string }> {
  await initDb();
  if (!data.phone) throw new Error('Phone number is required');
  const phone = data.phone.replace(/\s/g, '');
  if (!/^09[0-9]{9}$/.test(phone)) {
    throw new Error('Phone number must start with 09 and be 11 digits (e.g. 09123456789)');
  }
  if (!data.name || !data.name.trim()) {
    throw new Error('Name is required');
  }

  const existingPhone = findByPhone(phone);
  if (existingPhone) {
    if (!existingPhone.isActive) {
      throw new Error(
        `This phone number belongs to an archived account (${existingPhone.name}). Reactivate that account instead of creating a new one.`
      );
    }
    throw new Error('Phone number is already registered to another account.');
  }

  let email = data.email?.trim();
  if (email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid email format');
    const existingEmail = findByEmail(email);
    if (existingEmail) {
      if (!existingEmail.isActive) {
        throw new Error(
          `This email belongs to an archived account (${existingEmail.name}). Reactivate that account instead of creating a new one.`
        );
      }
      throw new Error('Email is already registered to another account.');
    }
  } else {
    email = `${phone.replace(/[^0-9]/g, '')}@phone.beehive`;
  }

  if (!data.password || data.password.length < 6) {
    throw new Error('Password must be at least 6 characters long');
  }

  const now = new Date().toISOString();
  const role: UserRole = data.role || 'CUSTOMER';
  const hashed = await bcrypt.hash(data.password, 10);
  const user: UserRecord = {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
    email,
    password: hashed,
    name: data.name.trim(),
    role,
    phone,
    cardNumber: role === 'CUSTOMER' ? `BH${Date.now().toString().slice(-8)}` : null,
    loyaltyPoints: 0,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  };

  getDb().users.push(user);
  await save('users');
  setSessionUser(user.id);
  return { user: toPublicUser(user), token: makeToken(user.id) };
}

export async function getMe(): Promise<PublicUser> {
  await initDb();
  const id = getSessionUserId();
  if (!id) throw new Error('Not authenticated');
  const user = getDb().users.find((u) => u.id === id);
  if (!user) throw new Error('User not found');
  return toPublicUser(user);
}

export async function updateMe(data: { name?: string; phone?: string }): Promise<PublicUser> {
  await initDb();
  const id = getSessionUserId();
  if (!id) throw new Error('Not authenticated');
  const user = getDb().users.find((u) => u.id === id);
  if (!user) throw new Error('User not found');
  if (data.name !== undefined) user.name = data.name;
  if (data.phone !== undefined) user.phone = data.phone;
  user.updatedAt = new Date().toISOString();
  await save('users');
  return toPublicUser(user);
}

export async function getAllUsers(role?: string): Promise<PublicUser[]> {
  await initDb();
  const users = getDb()
    .users.filter((u) => (role ? u.role === role : true))
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return users.map(toPublicUser);
}

export async function getUserById(id: string): Promise<PublicUser> {
  await initDb();
  const user = getDb().users.find((u) => u.id === id);
  if (!user) throw new Error('User not found');
  return toPublicUser(user);
}

export async function updateUser(
  id: string,
  data: Partial<{
    name: string;
    email: string;
    phone: string | null;
    password: string;
    role: UserRole;
    cardNumber: string | null;
    isActive: boolean;
    loyaltyPoints: number;
  }>
): Promise<PublicUser> {
  await initDb();
  const user = getDb().users.find((u) => u.id === id);
  if (!user) throw new Error('User not found');

  if (data.email !== undefined && data.email !== user.email) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      throw new Error('Invalid email format');
    }
    const other = findByEmail(data.email);
    if (other && other.id !== id) throw new Error('Email already in use');
    user.email = data.email;
  }

  if (data.password !== undefined) {
    if (data.password.length < 6) throw new Error('Password must be at least 6 characters long');
    user.password = await bcrypt.hash(data.password, 10);
  }

  if (data.name !== undefined) user.name = data.name;
  if (data.phone !== undefined) user.phone = data.phone;
  if (data.role !== undefined) user.role = data.role;
  if (data.cardNumber !== undefined) user.cardNumber = data.cardNumber;
  if (data.isActive !== undefined) user.isActive = data.isActive;
  if (data.loyaltyPoints !== undefined) user.loyaltyPoints = data.loyaltyPoints;

  user.updatedAt = new Date().toISOString();
  await save('users');
  return toPublicUser(user);
}

export async function deleteUser(id: string): Promise<void> {
  await initDb();
  const db = getDb();
  const index = db.users.findIndex((u) => u.id === id);
  if (index === -1) throw new Error('User not found');
  db.users.splice(index, 1);
  await save('users');
}

export async function addLoyaltyPoints(userId: string, points: number): Promise<PublicUser> {
  await initDb();
  const user = getDb().users.find((u) => u.id === userId);
  if (!user) throw new Error('User not found');
  user.loyaltyPoints = Math.max(0, (user.loyaltyPoints || 0) + points);
  user.updatedAt = new Date().toISOString();
  await save('users');
  return toPublicUser(user);
}

export async function validateManagerPin(
  pin: string
): Promise<{ valid: boolean; manager?: { id: string; name: string } }> {
  await initDb();
  const db = getDb();
  if (db.settings.managerPin !== pin) {
    throw new Error('Invalid manager PIN');
  }
  const managers = db.users.filter((u) => u.role === 'MANAGER');
  const admins = db.users.filter((u) => u.role === 'ADMIN');
  const all = [...managers, ...admins].filter((u) => u.isActive !== false);
  if (all.length === 0) throw new Error('No manager account found');
  return { valid: true, manager: { id: all[0].id, name: all[0].name } };
}
