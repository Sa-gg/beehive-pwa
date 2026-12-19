import { callLocal } from './localCall';
import * as authService from '../../local/services/auth.service';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RegisterRequest {
  phone: string;
  password: string;
  name: string;
  email?: string;
  role?: 'CUSTOMER' | 'CASHIER' | 'COOK' | 'MANAGER' | 'ADMIN';
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: 'CUSTOMER' | 'CASHIER' | 'COOK' | 'MANAGER' | 'ADMIN';
  phone?: string;
  loyaltyPoints: number;
  cardNumber?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export const authApi = {
  async login(data: LoginRequest): Promise<AuthResponse> {
    return callLocal(async () => (await authService.login(data)) as unknown as AuthResponse);
  },

  async register(data: RegisterRequest): Promise<AuthResponse> {
    return callLocal(async () => (await authService.register(data)) as unknown as AuthResponse);
  },

  async getMe(): Promise<User> {
    return callLocal(async () => (await authService.getMe()) as unknown as User);
  },

  async updateMe(data: { name?: string; phone?: string }): Promise<User> {
    return callLocal(async () => (await authService.updateMe(data)) as unknown as User);
  },

  async getAllUsers(role?: string): Promise<User[]> {
    return callLocal(async () => (await authService.getAllUsers(role)) as unknown as User[]);
  },

  async updateUser(id: string, data: Partial<User> & { password?: string }): Promise<User> {
    return callLocal(async () => (await authService.updateUser(id, data)) as unknown as User);
  },

  async deleteUser(id: string): Promise<void> {
    return callLocal(() => authService.deleteUser(id));
  },

  async addLoyaltyPoints(userId: string, points: number): Promise<User> {
    return callLocal(async () => (await authService.addLoyaltyPoints(userId, points)) as unknown as User);
  },

  // Validate manager PIN for authorization
  async validateManagerPin(
    pin: string
  ): Promise<{ valid: boolean; manager?: { id: string; name: string } }> {
    return callLocal(() => authService.validateManagerPin(pin));
  },
};
