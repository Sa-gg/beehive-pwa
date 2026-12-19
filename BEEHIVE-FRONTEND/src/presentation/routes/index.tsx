import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom'
import { MainLayout } from '../components/layout/MainLayout'
import { ProtectedRoute } from '../components/common/ProtectedRoute'

// Pages are imported statically (no lazy chunks) so the whole app ships in a
// single JS bundle. That keeps the PWA precache to a handful of files and makes
// first-time offline installation fast and reliable.

// Auth Pages
import { LoginPage } from '../pages/auth/LoginPage'

// Admin Pages (Protected)
import { DashboardPage } from '../pages/admin/DashboardPage'
import { POSPage } from '../pages/admin/POSPage'
import { OrdersPage } from '../pages/admin/OrdersPage'
import { InventoryPage } from '../pages/admin/InventoryPage'
import { RecipesPage } from '../pages/admin/RecipesPage'
import { SalesPage } from '../pages/admin/SalesPage'
import { ReportsPage } from '../pages/admin/ReportsPage'
import { ExpensesPage } from '../pages/admin/ExpensesPage'
import { AccountsPage } from '../pages/admin/AccountsPage'
import { ProductsPage } from '../pages/admin/ProductsPage'
import { SettingsPage } from '../pages/admin/SettingsPage'
import { StockTransactionsPage } from '../pages/admin/StockTransactionsPage'
import { LoyaltyPage } from '../pages/admin/LoyaltyPage'

// Error Pages
import { NotFoundPage } from '../pages/error/NotFoundPage'

/**
 * Route Configuration
 * Organized by feature areas following clean architecture
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <MainLayout />,
    children: [
      // Root redirects to admin (which redirects to login if unauthenticated)
      {
        index: true,
        element: <Navigate to="/admin" replace />,
      },

      // Auth Routes (both /login and /auth/login work)
      {
        path: 'login',
        element: <LoginPage />,
      },
      {
        path: 'auth',
        children: [
          {
            path: 'login',
            element: <LoginPage />,
          },
        ],
      },

      // Admin Routes (Protected - Permission-based access)
      {
        path: 'admin',
        children: [
          {
            index: true,
            element: (
              <ProtectedRoute requiredPermission="viewDashboard">
                <DashboardPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'pos',
            element: (
              <ProtectedRoute requiredPermission="accessPOS">
                <POSPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'orders',
            element: (
              <ProtectedRoute requiredPermission="viewOrders">
                <OrdersPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'inventory',
            element: (
              <ProtectedRoute requiredPermission="viewInventory">
                <InventoryPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'inventory/transactions',
            element: (
              <ProtectedRoute requiredPermission="viewInventory">
                <StockTransactionsPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'recipes',
            element: (
              <ProtectedRoute requiredPermission="viewRecipes">
                <RecipesPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'sales',
            element: (
              <ProtectedRoute requiredPermission="viewSales">
                <SalesPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'reports',
            element: (
              <ProtectedRoute requiredPermission="viewReports">
                <ReportsPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'expenses',
            element: (
              <ProtectedRoute requiredPermission="viewExpenses">
                <ExpensesPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'accounts',
            element: (
              <ProtectedRoute requiredPermission="viewAccounts">
                <AccountsPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'products',
            element: (
              <ProtectedRoute requiredPermission="viewProducts">
                <ProductsPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'settings',
            element: (
              <ProtectedRoute requiredPermission="viewSettings">
                <SettingsPage />
              </ProtectedRoute>
            ),
          },
          {
            path: 'loyalty',
            element: (
              <ProtectedRoute requiredPermission="manageOrders">
                <LoyaltyPage />
              </ProtectedRoute>
            ),
          },
        ],
      },

      // Error Routes
      {
        path: '*',
        element: <NotFoundPage />,
      },
    ],
  },
]

export const router = createBrowserRouter(routes)
