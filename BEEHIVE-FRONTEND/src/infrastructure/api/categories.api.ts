import { callLocal } from './localCall';
import * as categoriesService from '../../local/services/categories.service';

export interface CategoryDTO {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryWithItemsDTO extends CategoryDTO {
  menuItems: Array<{
    id: string;
    name: string;
    price: number;
    available: boolean;
    featured: boolean;
  }>;
  _count: {
    menuItems: number;
  };
}

export interface CreateCategoryDTO {
  name: string;
  displayName: string;
  description?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface UpdateCategoryDTO {
  name?: string;
  displayName?: string;
  description?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  count?: number;
  message?: string;
  error?: string;
}

export const categoriesApi = {
  // Get all categories
  getAll: async (includeInactive: boolean = false): Promise<ApiResponse<CategoryDTO[]>> => {
    return callLocal(async () =>
      (await categoriesService.getAll(includeInactive)) as unknown as ApiResponse<CategoryDTO[]>
    );
  },

  // Get category by ID
  getById: async (id: string): Promise<ApiResponse<CategoryDTO>> => {
    return callLocal(async () =>
      (await categoriesService.getById(id)) as unknown as ApiResponse<CategoryDTO>
    );
  },

  // Create a new category
  create: async (data: CreateCategoryDTO): Promise<ApiResponse<CategoryDTO>> => {
    return callLocal(async () =>
      (await categoriesService.create(data)) as unknown as ApiResponse<CategoryDTO>
    );
  },

  // Update a category
  update: async (id: string, data: UpdateCategoryDTO): Promise<ApiResponse<CategoryDTO>> => {
    return callLocal(async () =>
      (await categoriesService.update(id, data)) as unknown as ApiResponse<CategoryDTO>
    );
  },

  // Delete a category (soft delete by default)
  delete: async (id: string, force: boolean = false): Promise<ApiResponse<null>> => {
    return callLocal(async () =>
      (await categoriesService.remove(id, force)) as unknown as ApiResponse<null>
    );
  },

  // Reorder categories
  reorder: async (categoryOrders: Array<{ id: string; sortOrder: number }>) => {
    const categoryIds = categoryOrders.map((c) => c.id);
    return callLocal(async () =>
      (await categoriesService.reorder(categoryIds)) as unknown as ApiResponse<CategoryDTO[]>
    );
  },

  // Get category with menu items
  getWithMenuItems: async (id: string) => {
    return callLocal(async () =>
      (await categoriesService.getWithMenuItems(id)) as unknown as ApiResponse<CategoryWithItemsDTO>
    );
  },
};
