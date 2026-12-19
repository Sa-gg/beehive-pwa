import { getDb, initDb, saveSettings, saveMeta } from '../db';
import { updateMenuItemsStockStatus } from './recipes.service';
import type { SettingsRecord } from '../types';

type PublicSettings = Omit<SettingsRecord, 'managerPin'>;

function toPublic(settings: SettingsRecord): PublicSettings {
  const { managerPin: _managerPin, ...rest } = settings;
  return { ...rest };
}

const TIME_RE = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

const UPDATABLE_FIELDS: Array<keyof PublicSettings> = [
  'openTime',
  'closeTime',
  'lastResetDate',
  'autoOutOfStockWhenIngredientsRunOut',
  'autoMarkInStockWhenAvailable',
  'cashChangeEnabled',
  'printKitchenCopy',
  'printKitchenCopyForOpenTab',
  'linkedOrdersEnabled',
  'loyaltySystemEnabled',
  'allowVoidOrderItem',
  'cashierCanVoidWithoutPin',
  'cashierCanRefundWithoutPin',
  'cashierCanComplimentaryWithoutPin',
  'cashierCanWriteOffWithoutPin',
  'cashierCanVoidAndReorderWithoutPin',
  'cashierCanApplyServiceAmount',
  'cashierCanApplyDiscount',
  'cashierCanApplyDeliveryAmount',
];

/** Full settings record including the manager PIN (internal use only). */
export async function getSettingsRecord(): Promise<SettingsRecord> {
  await initDb();
  return getDb().settings;
}

export async function getSettings(): Promise<PublicSettings> {
  await initDb();
  return toPublic(getDb().settings);
}

export async function updateSettings(partial: Partial<PublicSettings>): Promise<PublicSettings> {
  await initDb();
  if (partial.openTime && !TIME_RE.test(partial.openTime)) {
    throw new Error('Invalid open time format. Use HH:MM');
  }
  if (partial.closeTime && !TIME_RE.test(partial.closeTime)) {
    throw new Error('Invalid close time format. Use HH:MM');
  }
  const settings = getDb().settings;
  for (const key of UPDATABLE_FIELDS) {
    if ((partial as any)[key] !== undefined) {
      (settings as any)[key] = (partial as any)[key];
    }
  }
  await saveSettings();
  return toPublic(settings);
}

export async function forceResetOrderNumbers(): Promise<{ success: boolean; message: string }> {
  await initDb();
  const db = getDb();
  db.meta.forceResetOrderNumbers = true;
  db.settings.lastResetDate = new Date().toISOString().split('T')[0];
  await saveMeta();
  await saveSettings();
  return { success: true, message: 'Order numbers will be reset for the next order' };
}

export async function getManagerPin(): Promise<{ pin: string }> {
  await initDb();
  return { pin: getDb().settings.managerPin };
}

export async function validateManagerPin(pin: string): Promise<{ valid: boolean }> {
  await initDb();
  if (!pin || typeof pin !== 'string' || pin.length !== 4) {
    throw new Error('PIN must be 4 digits');
  }
  return { valid: getDb().settings.managerPin === pin };
}

export async function updateManagerPin(
  currentPin: string,
  newPin: string
): Promise<{ success: boolean; message: string }> {
  await initDb();
  if (!currentPin || typeof currentPin !== 'string' || currentPin.length !== 4) {
    throw new Error('Current PIN must be 4 digits');
  }
  if (!newPin || typeof newPin !== 'string' || newPin.length !== 4) {
    throw new Error('New PIN must be 4 digits');
  }
  const settings = getDb().settings;
  if (settings.managerPin !== currentPin) {
    throw new Error('Current PIN is incorrect');
  }
  settings.managerPin = newPin;
  await saveSettings();
  return { success: true, message: 'Manager PIN updated successfully' };
}

export async function getAutoStockSettings(): Promise<{
  autoOutOfStockWhenIngredientsRunOut: boolean;
  autoMarkInStockWhenAvailable: boolean;
}> {
  await initDb();
  const s = getDb().settings;
  return {
    autoOutOfStockWhenIngredientsRunOut: s.autoOutOfStockWhenIngredientsRunOut,
    autoMarkInStockWhenAvailable: s.autoMarkInStockWhenAvailable,
  };
}

export async function updateAutoStockSettings(partial: {
  autoOutOfStockWhenIngredientsRunOut?: boolean;
  autoMarkInStockWhenAvailable?: boolean;
}): Promise<{
  success: boolean;
  autoOutOfStockWhenIngredientsRunOut: boolean;
  autoMarkInStockWhenAvailable: boolean;
}> {
  await initDb();
  const s = getDb().settings;
  if (typeof partial.autoOutOfStockWhenIngredientsRunOut === 'boolean') {
    s.autoOutOfStockWhenIngredientsRunOut = partial.autoOutOfStockWhenIngredientsRunOut;
  }
  if (typeof partial.autoMarkInStockWhenAvailable === 'boolean') {
    s.autoMarkInStockWhenAvailable = partial.autoMarkInStockWhenAvailable;
  }
  await saveSettings();
  return {
    success: true,
    autoOutOfStockWhenIngredientsRunOut: s.autoOutOfStockWhenIngredientsRunOut,
    autoMarkInStockWhenAvailable: s.autoMarkInStockWhenAvailable,
  };
}

export async function triggerStockStatusUpdate(): Promise<{
  success: boolean;
  message: string;
  markedOutOfStock: Array<{ id: string; name: string }>;
  markedInStock: Array<{ id: string; name: string }>;
}> {
  await initDb();
  const s = getDb().settings;
  const autoOut = s.autoOutOfStockWhenIngredientsRunOut;
  const autoIn = s.autoMarkInStockWhenAvailable;
  if (!autoOut && !autoIn) {
    throw new Error('No auto-stock settings enabled. Enable at least one setting to trigger update.');
  }
  const result = await updateMenuItemsStockStatus(undefined, autoOut, autoIn);
  return {
    success: true,
    message: `Updated ${result.markedOutOfStock.length + result.markedInStock.length} menu items`,
    ...result,
  };
}

export async function getSettingsForGlobal(): Promise<{ success: boolean; settings: PublicSettings }> {
  await initDb();
  return { success: true, settings: toPublic(getDb().settings) };
}

export async function updateGlobalSettings(
  partial: Partial<PublicSettings> & { managerPin?: string }
): Promise<{ success: boolean; settings: PublicSettings }> {
  await initDb();
  const safe: Partial<PublicSettings> = { ...partial };
  delete (safe as any).managerPin;
  const settings = getDb().settings;
  for (const key of UPDATABLE_FIELDS) {
    if ((safe as any)[key] !== undefined) {
      (settings as any)[key] = (safe as any)[key];
    }
  }
  await saveSettings();
  return { success: true, settings: toPublic(settings) };
}
