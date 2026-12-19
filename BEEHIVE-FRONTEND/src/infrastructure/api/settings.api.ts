import { callLocal } from './localCall';
import * as settingsService from '../../local/services/settings.service';

export interface Settings {
  openTime: string;
  closeTime: string;
  lastResetDate: string | null;
}

export interface AutoStockSettings {
  autoOutOfStockWhenIngredientsRunOut: boolean;
  autoMarkInStockWhenAvailable: boolean;
}

export interface StockStatusUpdateResult {
  success: boolean;
  message: string;
  markedOutOfStock: Array<{ id: string; name: string }>;
  markedInStock: Array<{ id: string; name: string }>;
}

// Global settings shared across all accounts
export interface GlobalSettings {
  openTime: string;
  closeTime: string;
  lastResetDate: string | null;

  // Auto-stock management settings
  autoOutOfStockWhenIngredientsRunOut: boolean;
  autoMarkInStockWhenAvailable: boolean;

  // Payment settings
  cashChangeEnabled: boolean;

  // Printing settings
  printKitchenCopy: boolean;
  printKitchenCopyForOpenTab: boolean;

  // Experimental features
  linkedOrdersEnabled: boolean;
  loyaltySystemEnabled: boolean;

  // Order permissions
  allowVoidOrderItem: boolean;

  // Cashier permissions (whether actions require manager PIN)
  cashierCanVoidWithoutPin: boolean;
  cashierCanRefundWithoutPin: boolean;
  cashierCanComplimentaryWithoutPin: boolean;
  cashierCanWriteOffWithoutPin: boolean;
  cashierCanVoidAndReorderWithoutPin: boolean;

  // Cashier POS permissions
  cashierCanApplyServiceAmount: boolean;
  cashierCanApplyDiscount: boolean;
  cashierCanApplyDeliveryAmount: boolean;
}

export const settingsApi = {
  getSettings: async (): Promise<Settings> => {
    return callLocal(async () => (await settingsService.getSettings()) as unknown as Settings);
  },

  updateSettings: async (settings: Partial<Settings>): Promise<Settings> => {
    return callLocal(async () =>
      (await settingsService.updateSettings(settings)) as unknown as Settings
    );
  },

  forceResetOrderNumbers: async (): Promise<{ success: boolean; message: string }> => {
    return callLocal(() => settingsService.forceResetOrderNumbers());
  },

  getManagerPin: async (): Promise<{ pin: string }> => {
    return callLocal(() => settingsService.getManagerPin());
  },

  validateManagerPin: async (pin: string): Promise<{ valid: boolean }> => {
    return callLocal(() => settingsService.validateManagerPin(pin));
  },

  updateManagerPin: async (
    currentPin: string,
    newPin: string
  ): Promise<{ success: boolean; message: string }> => {
    return callLocal(() => settingsService.updateManagerPin(currentPin, newPin));
  },

  // Auto-stock settings
  getAutoStockSettings: async (): Promise<AutoStockSettings> => {
    return callLocal(() => settingsService.getAutoStockSettings());
  },

  updateAutoStockSettings: async (
    settings: Partial<AutoStockSettings>
  ): Promise<AutoStockSettings & { success: boolean }> => {
    return callLocal(() => settingsService.updateAutoStockSettings(settings));
  },

  // Manually trigger stock status update for all menu items
  triggerStockStatusUpdate: async (): Promise<StockStatusUpdateResult> => {
    return callLocal(() => settingsService.triggerStockStatusUpdate());
  },

  // Global settings (shared across all accounts)
  getGlobalSettings: async (): Promise<{ success: boolean; settings: GlobalSettings }> => {
    return callLocal(async () =>
      (await settingsService.getSettingsForGlobal()) as unknown as {
        success: boolean;
        settings: GlobalSettings;
      }
    );
  },

  updateGlobalSettings: async (
    settings: Partial<GlobalSettings>
  ): Promise<{ success: boolean; settings: GlobalSettings }> => {
    return callLocal(async () =>
      (await settingsService.updateGlobalSettings(settings)) as unknown as {
        success: boolean;
        settings: GlobalSettings;
      }
    );
  },
};
