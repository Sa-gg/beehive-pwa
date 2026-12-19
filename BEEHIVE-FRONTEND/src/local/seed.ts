// ============================================================================
// Seed data — ported from BEEHIVE-BACKEND/prisma/seed.ts
// Menu item images point to optimized, bundled WebP files in /menu-images.
// ============================================================================

import * as bcrypt from 'bcryptjs';
import type {
  CategoryRecord,
  DbMeta,
  MenuItemRecord,
  SettingsRecord,
  UserRecord,
  UserRole,
} from './types';
import { CURRENT_SCHEMA_VERSION } from './types';

const DEFAULT_PASSWORD = 'password123';

interface RawCategory {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
}

const CATEGORIES: RawCategory[] = [
  { id: 'cat-pizza-57991e57', name: 'PIZZA', displayName: 'Pizza', description: null, sortOrder: 0, isActive: true },
  { id: 'cat-appetizer-9df02c98', name: 'APPETIZER', displayName: 'Appetizer', description: null, sortOrder: 1, isActive: true },
  { id: 'cat-hot_drinks-a131a103', name: 'HOT_DRINKS', displayName: 'Hot Drinks', description: null, sortOrder: 2, isActive: true },
  { id: 'cat-cold_drinks-1835add3', name: 'COLD_DRINKS', displayName: 'Cold Drinks', description: null, sortOrder: 3, isActive: true },
  { id: 'cat-smoothie-73b7077d', name: 'SMOOTHIE', displayName: 'Smoothie', description: null, sortOrder: 4, isActive: true },
  { id: 'cat-platter-54ff7feb', name: 'PLATTER', displayName: 'Platter', description: null, sortOrder: 5, isActive: true },
  { id: 'cat-savers-c1764908', name: 'SAVERS', displayName: 'Savers', description: null, sortOrder: 6, isActive: true },
  { id: 'cat-value_meal-a865e467', name: 'VALUE_MEAL', displayName: 'Value Meal', description: null, sortOrder: 7, isActive: true },
];

interface RawMenuItem {
  id: string;
  name: string;
  price: number;
  cost: number;
  categoryId: string;
  description: string | null;
  available: boolean;
  featured: boolean;
  prepTime: number;
}

const MENU_ITEMS: RawMenuItem[] = [
  // Pizza
  { id: 'menu-bacon-pepperoni-1766851877797', name: 'Bacon Pepperoni', price: 299, cost: 120, categoryId: 'cat-pizza-57991e57', description: 'Classic bacon and pepperoni pizza with mozzarella', available: true, featured: true, prepTime: 15 },
  { id: 'menu-beef-wagon-1766851877968', name: 'Beef Wagon', price: 329, cost: 140, categoryId: 'cat-pizza-57991e57', description: 'Loaded beef pizza with special sauce', available: true, featured: false, prepTime: 15 },
  { id: 'menu-creamy-spinach-1766851877973', name: 'Creamy Spinach', price: 279, cost: 100, categoryId: 'cat-pizza-57991e57', description: 'Healthy spinach pizza with creamy sauce', available: true, featured: false, prepTime: 15 },
  { id: 'menu-ham--cheese-hawaiian-1766851877979', name: 'Ham & Cheese Hawaiian', price: 289, cost: 110, categoryId: 'cat-pizza-57991e57', description: 'Hawaiian style with ham and pineapple', available: true, featured: true, prepTime: 15 },

  // Appetizers
  { id: 'menu-beef-burger-1766851877984', name: 'Beef Burger', price: 129, cost: 55, categoryId: 'cat-appetizer-9df02c98', description: 'Juicy beef burger with special sauce', available: true, featured: true, prepTime: 10 },
  { id: 'menu-chicken-burger-1766851877992', name: 'Chicken Burger', price: 119, cost: 50, categoryId: 'cat-appetizer-9df02c98', description: 'Crispy chicken burger', available: true, featured: false, prepTime: 10 },
  { id: 'menu-burger-w-fries-1766851877998', name: 'Burger w/ Fries', price: 159, cost: 70, categoryId: 'cat-appetizer-9df02c98', description: 'Burger combo with crispy fries', available: true, featured: false, prepTime: 12 },
  { id: 'menu-cheesy-fries-1766851878006', name: 'Cheesy Fries', price: 89, cost: 35, categoryId: 'cat-appetizer-9df02c98', description: 'Crispy fries with melted cheese', available: true, featured: true, prepTime: 8 },
  { id: 'menu-chili-fries-1766851878012', name: 'Chili Fries', price: 99, cost: 40, categoryId: 'cat-appetizer-9df02c98', description: 'Fries with spicy chili topping', available: true, featured: false, prepTime: 8 },
  { id: 'menu-meaty-chili-fries-1766851878023', name: 'Meaty Chili Fries', price: 129, cost: 55, categoryId: 'cat-appetizer-9df02c98', description: 'Loaded fries with meat and chili', available: true, featured: false, prepTime: 10 },
  { id: 'menu-meaty-fries-1766851878032', name: 'Meaty Fries', price: 119, cost: 50, categoryId: 'cat-appetizer-9df02c98', description: 'Fries topped with seasoned meat', available: true, featured: false, prepTime: 10 },
  { id: 'menu-nacho-fries-1766851878039', name: 'Nacho Fries', price: 109, cost: 45, categoryId: 'cat-appetizer-9df02c98', description: 'Fries with nacho cheese and toppings', available: true, featured: false, prepTime: 8 },
  { id: 'menu-nachos-1766851878045', name: 'Nachos', price: 99, cost: 40, categoryId: 'cat-appetizer-9df02c98', description: 'Classic nachos with cheese and salsa', available: true, featured: false, prepTime: 8 },
  { id: 'menu-lumpia-shanghai-1766851878051', name: 'Lumpia Shanghai', price: 79, cost: 30, categoryId: 'cat-appetizer-9df02c98', description: 'Crispy Filipino spring rolls', available: true, featured: true, prepTime: 10 },
  { id: 'menu-pancit-canton-chili-mansi-1766851878056', name: 'Pancit Canton Chili Mansi', price: 89, cost: 35, categoryId: 'cat-appetizer-9df02c98', description: 'Stir-fried noodles with chili calamansi', available: true, featured: false, prepTime: 10 },
  { id: 'menu-pancit-canton-extra-hot-1766851878062', name: 'Pancit Canton Extra Hot', price: 99, cost: 40, categoryId: 'cat-appetizer-9df02c98', description: 'Extra spicy stir-fried noodles', available: true, featured: false, prepTime: 10 },

  // Hot Drinks
  { id: 'menu-hot-coffee-1766851878068', name: 'Hot Coffee', price: 59, cost: 15, categoryId: 'cat-hot_drinks-a131a103', description: 'Freshly brewed hot coffee', available: true, featured: true, prepTime: 3 },
  { id: 'menu-hot-coffee-with-milk-1766851878074', name: 'Hot Coffee with Milk', price: 69, cost: 20, categoryId: 'cat-hot_drinks-a131a103', description: 'Hot coffee with creamy milk', available: true, featured: false, prepTime: 3 },
  { id: 'menu-hot-chocolate-1766851878082', name: 'Hot Chocolate', price: 79, cost: 25, categoryId: 'cat-hot_drinks-a131a103', description: 'Rich and creamy hot chocolate', available: true, featured: true, prepTime: 3 },
  { id: 'menu-hot-matcha-1766851878088', name: 'Hot Matcha', price: 89, cost: 35, categoryId: 'cat-hot_drinks-a131a103', description: 'Premium hot matcha latte', available: true, featured: false, prepTime: 4 },

  // Cold Drinks
  { id: 'menu-caramel-macchiato-1766851878096', name: 'Caramel Macchiato', price: 99, cost: 40, categoryId: 'cat-cold_drinks-1835add3', description: 'Espresso with vanilla and caramel', available: true, featured: true, prepTime: 4 },
  { id: 'menu-caramel-matcha-1766851878102', name: 'Caramel Matcha', price: 109, cost: 45, categoryId: 'cat-cold_drinks-1835add3', description: 'Iced matcha with caramel drizzle', available: true, featured: false, prepTime: 4 },
  { id: 'menu-dirty-matcha-latte-1766851878107', name: 'Dirty Matcha Latte', price: 119, cost: 50, categoryId: 'cat-cold_drinks-1835add3', description: 'Matcha with espresso shot', available: true, featured: true, prepTime: 5 },
  { id: 'menu-iced-americano-1766851878111', name: 'Iced Americano', price: 79, cost: 25, categoryId: 'cat-cold_drinks-1835add3', description: 'Classic iced americano', available: true, featured: true, prepTime: 3 },
  { id: 'menu-iced-caramel-milk-1766851878116', name: 'Iced Caramel Milk', price: 89, cost: 30, categoryId: 'cat-cold_drinks-1835add3', description: 'Caramel flavored iced milk', available: true, featured: false, prepTime: 3 },
  { id: 'menu-iced-chocolate-1766851878121', name: 'Iced Chocolate', price: 89, cost: 30, categoryId: 'cat-cold_drinks-1835add3', description: 'Refreshing iced chocolate', available: true, featured: false, prepTime: 3 },
  { id: 'menu-iced-coffee-1766851878129', name: 'Iced Coffee', price: 69, cost: 20, categoryId: 'cat-cold_drinks-1835add3', description: 'Classic iced coffee', available: true, featured: true, prepTime: 3 },
  { id: 'menu-iced-matcha-1766851878136', name: 'Iced Matcha', price: 99, cost: 40, categoryId: 'cat-cold_drinks-1835add3', description: 'Refreshing iced matcha', available: true, featured: false, prepTime: 4 },
  { id: 'menu-salted-caramel-1766851878145', name: 'Salted Caramel', price: 99, cost: 40, categoryId: 'cat-cold_drinks-1835add3', description: 'Salted caramel iced latte', available: true, featured: true, prepTime: 4 },
  { id: 'menu-spanish-latte-1766851878150', name: 'Spanish Latte', price: 99, cost: 40, categoryId: 'cat-cold_drinks-1835add3', description: 'Sweet condensed milk latte', available: true, featured: true, prepTime: 4 },

  // Smoothies
  { id: 'menu-blueberry-smoothie-1766851878156', name: 'Blueberry Smoothie', price: 129, cost: 55, categoryId: 'cat-smoothie-73b7077d', description: 'Fresh blueberry yogurt smoothie', available: true, featured: true, prepTime: 5 },
  { id: 'menu-strawberry-smoothie-1766851878162', name: 'Strawberry Smoothie', price: 129, cost: 55, categoryId: 'cat-smoothie-73b7077d', description: 'Fresh strawberry yogurt smoothie', available: true, featured: true, prepTime: 5 },

  // Platters
  { id: 'menu-beef-tapa-1766851878166', name: 'Beef Tapa', price: 189, cost: 113.4, categoryId: 'cat-platter-54ff7feb', description: null, available: true, featured: true, prepTime: 10 },
  { id: 'menu-boneless-bangus-1766851878172', name: 'Boneless Bangus', price: 179, cost: 107.4, categoryId: 'cat-platter-54ff7feb', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-chicharon-bulaklak-1766851878176', name: 'Chicharon Bulaklak', price: 199, cost: 119.4, categoryId: 'cat-platter-54ff7feb', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-hungarian-1766851878179', name: 'Hungarian', price: 159, cost: 95.39, categoryId: 'cat-platter-54ff7feb', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-hungarian-w-fries-1766851878184', name: 'Hungarian w/ Fries', price: 189, cost: 113.4, categoryId: 'cat-platter-54ff7feb', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-pork-sisig-1766851878188', name: 'Pork Sisig', price: 169, cost: 101.4, categoryId: 'cat-platter-54ff7feb', description: null, available: true, featured: false, prepTime: 10 },

  // Savers
  { id: 'menu-beef-tapa-1766851878192', name: 'Beef Tapa', price: 129, cost: 77.39, categoryId: 'cat-savers-c1764908', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-burger-steak-1766851878198', name: 'Burger Steak', price: 119, cost: 71.39, categoryId: 'cat-savers-c1764908', description: null, available: false, featured: true, prepTime: 10 },
  { id: 'menu-cheesy-hungarian-1766851878201', name: 'Cheesy Hungarian', price: 109, cost: 65.39, categoryId: 'cat-savers-c1764908', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-chicken-fillet-1766851878206', name: 'Chicken Fillet', price: 119, cost: 71.39, categoryId: 'cat-savers-c1764908', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-fish-fillet-1766851878208', name: 'Fish Fillet', price: 119, cost: 71.39, categoryId: 'cat-savers-c1764908', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-fried-liempo-1766851878213', name: 'Fried Liempo', price: 129, cost: 77.39, categoryId: 'cat-savers-c1764908', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-garlic-pepper-beef-1766851878218', name: 'Garlic Pepper Beef', price: 139, cost: 83.39, categoryId: 'cat-savers-c1764908', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-grilled-liempo-1766851878221', name: 'Grilled Liempo', price: 129, cost: 77.39, categoryId: 'cat-savers-c1764908', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-pork-sisig-1766851878228', name: 'Pork Sisig', price: 119, cost: 71.39, categoryId: 'cat-savers-c1764908', description: null, available: true, featured: false, prepTime: 10 },

  // Value Meals
  { id: 'menu-boneless-bangus-1766851878234', name: 'Boneless Bangus', price: 159, cost: 95.39, categoryId: 'cat-value_meal-a865e467', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-chicharon-bulaklak-1766851878241', name: 'Chicharon Bulaklak', price: 179, cost: 107.4, categoryId: 'cat-value_meal-a865e467', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-hungarian-1766851878247', name: 'Hungarian', price: 149, cost: 89.39, categoryId: 'cat-value_meal-a865e467', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-pork-bbq-grilled-1766851878253', name: 'Pork BBQ Grilled', price: 169, cost: 101.4, categoryId: 'cat-value_meal-a865e467', description: null, available: true, featured: false, prepTime: 10 },
  { id: 'menu-spare-ribs-1766851878259', name: 'Spare Ribs', price: 189, cost: 113.4, categoryId: 'cat-value_meal-a865e467', description: null, available: true, featured: false, prepTime: 10 },
];

/** Seed IDs, exported so the build-time image optimizer maps the same files. */
export const SEED_CATEGORIES = CATEGORIES;
export const SEED_MENU_ITEMS = MENU_ITEMS;

export const DEFAULT_SETTINGS: SettingsRecord = {
  openTime: '08:00',
  closeTime: '22:00',
  lastResetDate: null,
  managerPin: '1234',
  autoOutOfStockWhenIngredientsRunOut: false,
  autoMarkInStockWhenAvailable: false,
  cashChangeEnabled: true,
  printKitchenCopy: false,
  printKitchenCopyForOpenTab: false,
  linkedOrdersEnabled: false,
  loyaltySystemEnabled: false,
  allowVoidOrderItem: true,
  cashierCanVoidWithoutPin: false,
  cashierCanRefundWithoutPin: false,
  cashierCanComplimentaryWithoutPin: false,
  cashierCanWriteOffWithoutPin: false,
  cashierCanVoidAndReorderWithoutPin: false,
  cashierCanApplyServiceAmount: false,
  cashierCanApplyDiscount: false,
  cashierCanApplyDeliveryAmount: false,
};

export interface SeedResult {
  users: UserRecord[];
  categories: CategoryRecord[];
  menu_items: MenuItemRecord[];
  settings: SettingsRecord;
  meta: DbMeta;
}

export function buildSeedData(now: string = new Date().toISOString()): SeedResult {
  const passwordHash = bcrypt.hashSync(DEFAULT_PASSWORD, 10);

  const baseUsers: Array<{
    id: string;
    email: string;
    name: string;
    role: UserRole;
    phone: string;
  }> = [
    { id: `user-admin-${now}`, email: 'admin@beehive.com', name: 'Admin User', role: 'ADMIN', phone: '09511617396' },
    { id: `user-manager-${now}`, email: 'manager@beehive.com', name: 'Manager User', role: 'MANAGER', phone: '09123456789' },
    { id: `user-cashier-${now}`, email: 'cashier@beehive.com', name: 'Cashier User', role: 'CASHIER', phone: '09234567890' },
    { id: `user-cook-${now}`, email: 'cook@beehive.com', name: 'Cook User', role: 'COOK', phone: '09345678901' },
  ];

  const users: UserRecord[] = baseUsers.map((u) => ({
    ...u,
    password: passwordHash,
    cardNumber: null,
    loyaltyPoints: 0,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    lastLoginAt: null,
  }));

  const categories: CategoryRecord[] = CATEGORIES.map((c) => ({
    ...c,
    createdAt: now,
    updatedAt: now,
  }));

  const menu_items: MenuItemRecord[] = MENU_ITEMS.map((item) => ({
    ...item,
    image: `/menu-images/${item.id}.webp`,
    itemType: 'BASE',
    showInMenu: false,
    archived: false,
    outOfStock: false,
    createdAt: now,
    updatedAt: now,
  }));

  const settings: SettingsRecord = { ...DEFAULT_SETTINGS };

  const meta: DbMeta = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    seededAt: now,
  };

  return { users, categories, menu_items, settings, meta };
}
