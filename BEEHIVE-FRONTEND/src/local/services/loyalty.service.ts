// ============================================================================
// Loyalty system (local-first). The backend in the original repo never mounted
// /api/loyalty routes, so this implements the full behaviour expected by the
// Loyalty UI + POS: stamps, rewards, physical cards, lookup & transactions.
// ============================================================================

import { getDb, initDb, save } from '../db';
import { nowIso, uid, type LoyaltyCustomerRecord, type LoyaltyTransactionRecord } from '../types';

export const STAMPS_FOR_REWARD = 10;

export interface CustomerLoyaltyDTO {
  id: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  deviceId?: string | null;
  customerName?: string | null;
  cardCode?: string | null;
  currentStamps: number;
  totalStamps: number;
  rewardsEarned: number;
  rewardsRedeemed: number;
  availableRewards: number;
  stampsToNextReward: number;
  createdAt: string;
  updatedAt: string;
}

interface LoyaltyLookup {
  customerPhone?: string;
  customerEmail?: string;
  deviceId?: string;
  cardCode?: string;
}

function normalizePhone(phone?: string | null): string {
  return (phone || '').replace(/\s+/g, '');
}

function toLoyaltyDTO(rec: LoyaltyCustomerRecord): CustomerLoyaltyDTO {
  const availableRewards = Math.max(0, rec.rewardsEarned - rec.rewardsRedeemed);
  return {
    id: rec.id,
    customerPhone: rec.customerPhone,
    customerEmail: rec.customerEmail,
    deviceId: rec.deviceId,
    customerName: rec.customerName,
    cardCode: rec.cardCode,
    currentStamps: rec.currentStamps,
    totalStamps: rec.totalStamps,
    rewardsEarned: rec.rewardsEarned,
    rewardsRedeemed: rec.rewardsRedeemed,
    availableRewards,
    stampsToNextReward: STAMPS_FOR_REWARD - rec.currentStamps,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

function toTxDTO(tx: LoyaltyTransactionRecord) {
  return { ...tx };
}

function findByParams(params: LoyaltyLookup): LoyaltyCustomerRecord | undefined {
  const db = getDb();
  const phone = normalizePhone(params.customerPhone);
  const email = (params.customerEmail || '').trim().toLowerCase();
  const deviceId = params.deviceId;
  const cardCode = (params.cardCode || '').trim().toUpperCase();
  if (!phone && !email && !deviceId && !cardCode) return undefined;
  return db.loyalty_customers.find((c) => {
    if (phone && normalizePhone(c.customerPhone) === phone) return true;
    if (email && (c.customerEmail || '').toLowerCase() === email) return true;
    if (deviceId && c.deviceId === deviceId) return true;
    if (cardCode && (c.cardCode || '').toUpperCase() === cardCode) return true;
    return false;
  });
}

function createLoyaltyRecord(data: {
  customerPhone?: string | null;
  customerEmail?: string | null;
  deviceId?: string | null;
  customerName?: string | null;
  cardCode?: string | null;
}): LoyaltyCustomerRecord {
  const now = nowIso();
  const rec: LoyaltyCustomerRecord = {
    id: `loyalty_${uid()}`,
    customerPhone: data.customerPhone ? normalizePhone(data.customerPhone) : null,
    customerEmail: data.customerEmail ? data.customerEmail.trim().toLowerCase() : null,
    deviceId: data.deviceId || null,
    customerName: data.customerName || null,
    cardCode: data.cardCode ? data.cardCode.trim().toUpperCase() : null,
    currentStamps: 0,
    totalStamps: 0,
    rewardsEarned: 0,
    rewardsRedeemed: 0,
    createdAt: now,
    updatedAt: now,
  };
  getDb().loyalty_customers.push(rec);
  return rec;
}

function findOrCreateRecord(params: LoyaltyLookup & { customerName?: string }): LoyaltyCustomerRecord {
  const existing = findByParams(params);
  if (existing) return existing;
  return createLoyaltyRecord({
    customerPhone: params.customerPhone || null,
    customerEmail: params.customerEmail || null,
    deviceId: params.deviceId || null,
    customerName: params.customerName || null,
    cardCode: params.cardCode || null,
  });
}

function addTransaction(
  rec: LoyaltyCustomerRecord,
  type: LoyaltyTransactionRecord['type'],
  data: Partial<LoyaltyTransactionRecord> & {
    stampsBefore: number;
    stampsAfter: number;
    stampsChange: number;
  }
): LoyaltyTransactionRecord {
  const tx: LoyaltyTransactionRecord = {
    id: `lt_${uid()}`,
    customerLoyaltyId: rec.id,
    type,
    orderId: data.orderId ?? null,
    orderNumber: data.orderNumber ?? null,
    stampsBefore: data.stampsBefore,
    stampsAfter: data.stampsAfter,
    stampsChange: data.stampsChange,
    rewardItemId: data.rewardItemId ?? null,
    rewardItemName: data.rewardItemName ?? null,
    notes: data.notes ?? null,
    processedBy: data.processedBy ?? null,
    createdAt: nowIso(),
  };
  getDb().loyalty_transactions.push(tx);
  return tx;
}

// ----------------------------------------------------------------------------
// Lookups
// ----------------------------------------------------------------------------

export async function lookup(params: LoyaltyLookup) {
  await initDb();
  const rec = findByParams(params);
  return { success: true, found: !!rec, customer: rec ? toLoyaltyDTO(rec) : null };
}

export async function getStatus(params: LoyaltyLookup) {
  await initDb();
  const rec = findByParams(params);
  if (!rec) return { success: true, found: false };
  const dto = toLoyaltyDTO(rec);
  return {
    success: true,
    found: true,
    currentStamps: dto.currentStamps,
    stampsToNextReward: dto.stampsToNextReward,
    availableRewards: dto.availableRewards,
    totalStamps: dto.totalStamps,
  };
}

export async function findOrCreate(params: LoyaltyLookup & { customerName?: string }) {
  await initDb();
  const rec = findOrCreateRecord(params);
  if (params.customerName && !rec.customerName) {
    rec.customerName = params.customerName;
    rec.updatedAt = nowIso();
  }
  await save('loyalty_customers');
  return { success: true, customer: toLoyaltyDTO(rec) };
}

export async function getById(id: string) {
  await initDb();
  const rec = getDb().loyalty_customers.find((c) => c.id === id);
  if (!rec) throw new Error('Loyalty customer not found');
  return { success: true, customer: toLoyaltyDTO(rec) };
}

export async function getAll() {
  await initDb();
  const customers = getDb()
    .loyalty_customers.slice()
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
    .map(toLoyaltyDTO);
  return { success: true, customers };
}

// ----------------------------------------------------------------------------
// Stamps & rewards
// ----------------------------------------------------------------------------

export async function awardStamp(data: {
  orderId: string;
  orderNumber: string;
  customerPhone?: string;
  customerEmail?: string;
  deviceId?: string;
  customerName?: string;
}) {
  await initDb();
  const db = getDb();

  // Idempotency: one stamp per order
  const existingTx = db.loyalty_transactions.find(
    (t) => t.type === 'STAMP_EARNED' && t.orderId === data.orderId
  );
  if (existingTx) {
    throw new Error(`A stamp was already awarded for order ${data.orderNumber}`);
  }

  const rec = findOrCreateRecord({
    customerPhone: data.customerPhone,
    customerEmail: data.customerEmail,
    deviceId: data.deviceId,
    customerName: data.customerName,
  });
  if (data.customerName && !rec.customerName) rec.customerName = data.customerName;

  const before = rec.currentStamps;
  let after = before + 1;
  let rewardUnlocked = false;
  rec.totalStamps += 1;
  if (after >= STAMPS_FOR_REWARD) {
    after = 0;
    rec.rewardsEarned += 1;
    rewardUnlocked = true;
  }
  rec.currentStamps = after;
  const now = nowIso();
  rec.updatedAt = now;

  const transaction = addTransaction(rec, 'STAMP_EARNED', {
    orderId: data.orderId,
    orderNumber: data.orderNumber,
    stampsBefore: before,
    stampsAfter: after,
    stampsChange: 1,
  });

  if (rewardUnlocked) {
    addTransaction(rec, 'REWARD_UNLOCKED', {
      orderId: data.orderId,
      orderNumber: data.orderNumber,
      stampsBefore: after,
      stampsAfter: after,
      stampsChange: 0,
      notes: `${STAMPS_FOR_REWARD} stamps reached — a free reward is unlocked!`,
    });
  }

  await save('loyalty_customers', 'loyalty_transactions');

  const dto = toLoyaltyDTO(rec);
  const message = rewardUnlocked
    ? `Reward unlocked! ${dto.availableRewards} free reward${dto.availableRewards > 1 ? 's' : ''} available`
    : `Stamp ${after}/${STAMPS_FOR_REWARD} collected`;

  return {
    success: true,
    loyalty: dto,
    transaction: toTxDTO(transaction),
    rewardUnlocked,
    message,
  };
}

export async function reverseStamp(data: {
  orderId: string;
  orderNumber: string;
  customerPhone?: string;
  customerEmail?: string;
  deviceId?: string;
  cardCode?: string;
  notes?: string;
}) {
  await initDb();
  const db = getDb();
  const earnedTx = db.loyalty_transactions.find(
    (t) => t.type === 'STAMP_EARNED' && t.orderId === data.orderId
  );
  if (!earnedTx) {
    return { success: false, message: 'No stamp found for this order' };
  }
  const alreadyReversed = db.loyalty_transactions.some(
    (t) => t.type === 'STAMP_REVERSED' && t.orderId === data.orderId
  );
  if (alreadyReversed) {
    return { success: false, message: 'Stamp already reversed for this order' };
  }
  const rec = db.loyalty_customers.find((c) => c.id === earnedTx.customerLoyaltyId);
  if (!rec) {
    return { success: false, message: 'Loyalty account not found' };
  }

  const before = rec.currentStamps;
  // If this stamp completed a 10-stamp card, undo the unlocked reward as well
  if (earnedTx.stampsAfter === 0 && earnedTx.stampsBefore === STAMPS_FOR_REWARD - 1) {
    rec.rewardsEarned = Math.max(0, rec.rewardsEarned - 1);
    if (rec.rewardsRedeemed > rec.rewardsEarned) rec.rewardsRedeemed = rec.rewardsEarned;
  }
  rec.currentStamps = Math.min(STAMPS_FOR_REWARD - 1, Math.max(0, earnedTx.stampsBefore));
  rec.totalStamps = Math.max(0, rec.totalStamps - 1);
  rec.updatedAt = nowIso();

  addTransaction(rec, 'STAMP_REVERSED', {
    orderId: data.orderId,
    orderNumber: data.orderNumber,
    stampsBefore: before,
    stampsAfter: rec.currentStamps,
    stampsChange: -1,
    notes: data.notes || `Stamp reversed for order ${data.orderNumber}`,
  });

  await save('loyalty_customers', 'loyalty_transactions');
  return { success: true, message: 'Stamp reversed' };
}

export async function canAwardStamp(orderId: string) {
  await initDb();
  const exists = getDb().loyalty_transactions.some(
    (t) => t.type === 'STAMP_EARNED' && t.orderId === orderId
  );
  return { success: true, canAward: !exists };
}

export async function redeemReward(data: {
  loyaltyId: string;
  rewardItemId: string;
  rewardItemName: string;
  processedBy?: string;
  notes?: string;
}) {
  await initDb();
  const rec = getDb().loyalty_customers.find((c) => c.id === data.loyaltyId);
  if (!rec) throw new Error('Loyalty customer not found');
  const available = rec.rewardsEarned - rec.rewardsRedeemed;
  if (available <= 0) throw new Error('No available rewards to redeem');

  rec.rewardsRedeemed += 1;
  rec.updatedAt = nowIso();
  const transaction = addTransaction(rec, 'REWARD_REDEEMED', {
    stampsBefore: rec.currentStamps,
    stampsAfter: rec.currentStamps,
    stampsChange: 0,
    rewardItemId: data.rewardItemId,
    rewardItemName: data.rewardItemName,
    processedBy: data.processedBy ?? null,
    notes: data.notes ?? `Redeemed: ${data.rewardItemName}`,
  });
  await save('loyalty_customers', 'loyalty_transactions');
  return {
    success: true,
    loyalty: toLoyaltyDTO(rec),
    transaction: toTxDTO(transaction),
    message: `Reward redeemed: ${data.rewardItemName}`,
  };
}

export async function getTransactions(loyaltyId: string, limit?: number) {
  await initDb();
  const transactions = getDb()
    .loyalty_transactions.filter((t) => t.customerLoyaltyId === loyaltyId)
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, limit && limit > 0 ? limit : undefined)
    .map(toTxDTO);
  return { success: true, transactions };
}

// ----------------------------------------------------------------------------
// Physical cards
// ----------------------------------------------------------------------------

export async function lookupByCard(cardCode: string) {
  await initDb();
  const code = (cardCode || '').trim().toUpperCase();
  const rec = code
    ? getDb().loyalty_customers.find((c) => (c.cardCode || '').toUpperCase() === code)
    : undefined;
  return { success: true, found: !!rec, customer: rec ? toLoyaltyDTO(rec) : null };
}

export async function issueCard(data: {
  cardCode: string;
  customerName?: string;
  customerPhone?: string;
}) {
  await initDb();
  const code = (data.cardCode || '').trim().toUpperCase();
  if (!code) throw new Error('Card code is required');
  const db = getDb();
  if (db.loyalty_customers.some((c) => (c.cardCode || '').toUpperCase() === code)) {
    throw new Error(`Card code ${code} is already issued`);
  }

  const phone = normalizePhone(data.customerPhone);
  const existing = phone ? db.loyalty_customers.find((c) => normalizePhone(c.customerPhone) === phone) : undefined;

  if (existing) {
    // Link the card to the existing phone account
    existing.cardCode = code;
    if (data.customerName && !existing.customerName) existing.customerName = data.customerName;
    existing.updatedAt = nowIso();
    const transaction = addTransaction(existing, 'CARD_LINKED', {
      stampsBefore: existing.currentStamps,
      stampsAfter: existing.currentStamps,
      stampsChange: 0,
      notes: `Physical card ${code} linked to existing account`,
    });
    await save('loyalty_customers', 'loyalty_transactions');
    return {
      success: true,
      loyalty: toLoyaltyDTO(existing),
      transaction: toTxDTO(transaction),
      isNewAccount: false,
      linkedToExisting: true,
      message: `Card ${code} linked to existing customer`,
    };
  }

  const rec = createLoyaltyRecord({
    cardCode: code,
    customerName: data.customerName || null,
    customerPhone: data.customerPhone || null,
  });
  const transaction = addTransaction(rec, 'CARD_ISSUED', {
    stampsBefore: 0,
    stampsAfter: 0,
    stampsChange: 0,
    notes: `Physical card ${code} issued`,
  });
  await save('loyalty_customers', 'loyalty_transactions');
  return {
    success: true,
    loyalty: toLoyaltyDTO(rec),
    transaction: toTxDTO(transaction),
    isNewAccount: true,
    linkedToExisting: false,
    message: `Card ${code} issued successfully`,
  };
}

export async function linkCard(data: { cardCode: string; loyaltyId: string }) {
  await initDb();
  const code = (data.cardCode || '').trim().toUpperCase();
  if (!code) throw new Error('Card code is required');
  const db = getDb();
  const rec = db.loyalty_customers.find((c) => c.id === data.loyaltyId);
  if (!rec) throw new Error('Loyalty customer not found');
  const conflict = db.loyalty_customers.find(
    (c) => c.id !== rec.id && (c.cardCode || '').toUpperCase() === code
  );
  if (conflict) throw new Error(`Card code ${code} is already linked to another account`);
  if ((rec.cardCode || '').toUpperCase() === code) {
    throw new Error(`Card ${code} is already linked to this account`);
  }
  rec.cardCode = code;
  rec.updatedAt = nowIso();
  const transaction = addTransaction(rec, 'CARD_LINKED', {
    stampsBefore: rec.currentStamps,
    stampsAfter: rec.currentStamps,
    stampsChange: 0,
    notes: `Physical card ${code} linked`,
  });
  await save('loyalty_customers', 'loyalty_transactions');
  return {
    success: true,
    loyalty: toLoyaltyDTO(rec),
    transaction: toTxDTO(transaction),
    isNewAccount: false,
    linkedToExisting: true,
    message: `Card ${code} linked successfully`,
  };
}
