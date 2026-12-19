import { callLocal } from './localCall';
import * as menuItemsService from '../../local/services/menuItems.service';
import * as uploadsService from '../../local/services/uploads.service';

export type MenuItemType = 'BASE' | 'ADDON' | 'DRINK';

export interface CategoryInfo {
  id: string;
  name: string;
  displayName: string;
}

export interface MenuItemDTO {
  id: string;
  name: string;
  categoryId: string;
  category?: CategoryInfo;
  price: number;
  cost: number | null;
  image: string | null;
  description: string | null;
  available: boolean;
  featured: boolean;
  prepTime: number | null;
  itemType: MenuItemType;
  showInMenu?: boolean;
  outOfStock?: boolean;
  archived?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMenuItemDTO {
  name: string;
  categoryId: string;
  price: number;
  cost?: number;
  image?: string;
  description?: string;
  available?: boolean;
  featured?: boolean;
  prepTime?: number;
  itemType?: MenuItemType;
  showInMenu?: boolean;
}

export interface UpdateMenuItemDTO {
  name?: string;
  categoryId?: string;
  price?: number;
  cost?: number;
  image?: string;
  description?: string;
  available?: boolean;
  featured?: boolean;
  prepTime?: number;
  itemType?: MenuItemType;
  showInMenu?: boolean;
}

export interface MenuItemFilters {
  categoryId?: string;
  available?: boolean;
  featured?: boolean;
  search?: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  count?: number;
  message?: string;
}

export const menuItemsApi = {
  // Get all menu items with optional filters
  getAll: async (filters?: MenuItemFilters): Promise<ApiResponse<MenuItemDTO[]>> => {
    return callLocal(async () =>
      (await menuItemsService.getAll(filters)) as unknown as ApiResponse<MenuItemDTO[]>
    );
  },

  // Get menu item by ID
  getById: async (id: string): Promise<ApiResponse<MenuItemDTO>> => {
    return callLocal(async () =>
      (await menuItemsService.getById(id)) as unknown as ApiResponse<MenuItemDTO>
    );
  },

  // Create new menu item
  create: async (data: CreateMenuItemDTO): Promise<ApiResponse<MenuItemDTO>> => {
    return callLocal(async () =>
      (await menuItemsService.create(data)) as unknown as ApiResponse<MenuItemDTO>
    );
  },

  // Update menu item
  update: async (id: string, data: UpdateMenuItemDTO): Promise<ApiResponse<MenuItemDTO>> => {
    return callLocal(async () =>
      (await menuItemsService.update(id, data)) as unknown as ApiResponse<MenuItemDTO>
    );
  },

  // Delete menu item
  delete: async (id: string): Promise<ApiResponse<void>> => {
    return callLocal(async () =>
      (await menuItemsService.remove(id)) as unknown as ApiResponse<void>
    );
  },

  // Toggle availability (manager excludes from menu)
  toggleAvailability: async (id: string): Promise<ApiResponse<MenuItemDTO>> => {
    return callLocal(async () =>
      (await menuItemsService.toggleAvailability(id)) as unknown as ApiResponse<MenuItemDTO>
    );
  },

  // Toggle out of stock (ingredients ran out)
  toggleOutOfStock: async (id: string): Promise<ApiResponse<MenuItemDTO>> => {
    return callLocal(async () =>
      (await menuItemsService.toggleOutOfStock(id)) as unknown as ApiResponse<MenuItemDTO>
    );
  },

  // Toggle featured
  toggleFeatured: async (id: string): Promise<ApiResponse<MenuItemDTO>> => {
    return callLocal(async () =>
      (await menuItemsService.toggleFeatured(id)) as unknown as ApiResponse<MenuItemDTO>
    );
  },

  // Bulk update out of stock
  bulkUpdateOutOfStock: async (ids: string[], outOfStock: boolean) => {
    return callLocal(async () =>
      (await menuItemsService.bulkUpdateOutOfStock(ids, outOfStock)) as unknown as ApiResponse<{
        count: number;
      }>
    );
  },

  // Get statistics
  getStats: async (): Promise<
    ApiResponse<{ total: number; available: number; unavailable: number; featured: number }>
  > => {
    return callLocal(async () =>
      (await menuItemsService.getStats()) as unknown as ApiResponse<{
        total: number;
        available: number;
        unavailable: number;
        featured: number;
      }>
    );
  },
};

// Upload API (local: stores compressed images as data URLs in IndexedDB)
export const uploadApi = {
  // Upload image file
  uploadImage: async (
    formData: FormData
  ): Promise<
    ApiResponse<{ path: string; filename: string; size: number; mimetype: string }>
  > => {
    return callLocal(async () =>
      (await uploadsService.uploadImage(formData)) as unknown as ApiResponse<{
        path: string;
        filename: string;
        size: number;
        mimetype: string;
      }>
    );
  },

  // Download image from URL
  downloadImageUrl: async (
    url: string
  ): Promise<ApiResponse<{ path: string; originalUrl: string }>> => {
    return callLocal(async () =>
      (await uploadsService.downloadImageUrl(url)) as unknown as ApiResponse<{
        path: string;
        originalUrl: string;
      }>
    );
  },
};
