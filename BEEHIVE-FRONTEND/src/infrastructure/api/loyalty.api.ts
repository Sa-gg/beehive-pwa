import { callLocal } from './localCall';
import * as loyaltyService from '../../local/services/loyalty.service';

// Types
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
  transactions?: LoyaltyTransactionDTO[];
}

export interface LoyaltyTransactionDTO {
  id: string;
  customerLoyaltyId: string;
  type: 'STAMP_EARNED' | 'STAMP_REVERSED' | 'REWARD_UNLOCKED' | 'REWARD_REDEEMED' | 'CARD_ISSUED' | 'CARD_LINKED';
  orderId?: string | null;
  orderNumber?: string | null;
  stampsBefore: number;
  stampsAfter: number;
  stampsChange: number;
  rewardItemId?: string | null;
  rewardItemName?: string | null;
  notes?: string | null;
  processedBy?: string | null;
  createdAt: string;
}

export interface LoyaltyLookupDTO {
  customerPhone?: string;
  customerEmail?: string;
  deviceId?: string;
  cardCode?: string;
}

export interface AwardStampDTO {
  orderId: string;
  orderNumber: string;
  customerPhone?: string;
  customerEmail?: string;
  deviceId?: string;
  customerName?: string;
}

export interface RedeemRewardDTO {
  loyaltyId: string;
  rewardItemId: string;
  rewardItemName: string;
  processedBy?: string;
  notes?: string;
}

export interface LoyaltyStatusResponse {
  success: boolean;
  found: boolean;
  currentStamps?: number;
  stampsToNextReward?: number;
  availableRewards?: number;
  totalStamps?: number;
}

export interface AwardStampResponse {
  success: boolean;
  loyalty: CustomerLoyaltyDTO;
  transaction: LoyaltyTransactionDTO;
  rewardUnlocked: boolean;
  message: string;
}

export interface RedeemRewardResponse {
  success: boolean;
  loyalty: CustomerLoyaltyDTO;
  transaction: LoyaltyTransactionDTO;
  message: string;
}

// Physical card types
export interface IssueCardDTO {
  cardCode: string;
  customerName?: string;
  customerPhone?: string;
}

export interface LinkCardDTO {
  cardCode: string;
  loyaltyId: string;
}

export interface IssueCardResponse {
  success: boolean;
  loyalty: CustomerLoyaltyDTO;
  transaction: LoyaltyTransactionDTO;
  isNewAccount: boolean;
  linkedToExisting: boolean;
  message: string;
}

// Constants
export const STAMPS_FOR_REWARD = loyaltyService.STAMPS_FOR_REWARD;

export const loyaltyApi = {
  // Look up customer by phone, email, or deviceId
  lookup: async (
    params: LoyaltyLookupDTO
  ): Promise<{ success: boolean; found: boolean; customer: CustomerLoyaltyDTO | null }> => {
    return callLocal(async () =>
      (await loyaltyService.lookup(params)) as unknown as {
        success: boolean;
        found: boolean;
        customer: CustomerLoyaltyDTO | null;
      }
    );
  },

  // Get loyalty status (simpler response)
  getStatus: async (params: LoyaltyLookupDTO): Promise<LoyaltyStatusResponse> => {
    return callLocal(async () =>
      (await loyaltyService.getStatus(params)) as unknown as LoyaltyStatusResponse
    );
  },

  // Find or create customer loyalty record
  findOrCreate: async (
    params: LoyaltyLookupDTO & { customerName?: string }
  ): Promise<{ success: boolean; customer: CustomerLoyaltyDTO }> => {
    return callLocal(async () =>
      (await loyaltyService.findOrCreate(params)) as unknown as {
        success: boolean;
        customer: CustomerLoyaltyDTO;
      }
    );
  },

  // Get customer by ID
  getById: async (id: string): Promise<{ success: boolean; customer: CustomerLoyaltyDTO }> => {
    return callLocal(async () =>
      (await loyaltyService.getById(id)) as unknown as {
        success: boolean;
        customer: CustomerLoyaltyDTO;
      }
    );
  },

  // Get all loyalty customers
  getAll: async (): Promise<{ success: boolean; customers: CustomerLoyaltyDTO[] }> => {
    return callLocal(async () =>
      (await loyaltyService.getAll()) as unknown as {
        success: boolean;
        customers: CustomerLoyaltyDTO[];
      }
    );
  },

  // Award stamp (called automatically when order is paid)
  awardStamp: async (data: AwardStampDTO): Promise<AwardStampResponse> => {
    return callLocal(async () =>
      (await loyaltyService.awardStamp(data)) as unknown as AwardStampResponse
    );
  },

  // Reverse stamp (called when order is voided)
  reverseStamp: async (
    data: { orderId: string; orderNumber: string } & LoyaltyLookupDTO & { notes?: string }
  ): Promise<{ success: boolean; message: string }> => {
    return callLocal(() => loyaltyService.reverseStamp(data));
  },

  // Check if stamp can be awarded
  canAwardStamp: async (orderId: string): Promise<{ success: boolean; canAward: boolean }> => {
    return callLocal(() => loyaltyService.canAwardStamp(orderId));
  },

  // Redeem a reward
  redeemReward: async (data: RedeemRewardDTO): Promise<RedeemRewardResponse> => {
    return callLocal(async () =>
      (await loyaltyService.redeemReward(data)) as unknown as RedeemRewardResponse
    );
  },

  // Get transaction history
  getTransactions: async (
    loyaltyId: string,
    limit?: number
  ): Promise<{ success: boolean; transactions: LoyaltyTransactionDTO[] }> => {
    return callLocal(async () =>
      (await loyaltyService.getTransactions(loyaltyId, limit)) as unknown as {
        success: boolean;
        transactions: LoyaltyTransactionDTO[];
      }
    );
  },

  // Look up by physical card code
  lookupByCard: async (
    cardCode: string
  ): Promise<{ success: boolean; found: boolean; customer: CustomerLoyaltyDTO | null }> => {
    return callLocal(async () =>
      (await loyaltyService.lookupByCard(cardCode)) as unknown as {
        success: boolean;
        found: boolean;
        customer: CustomerLoyaltyDTO | null;
      }
    );
  },

  // Issue new physical loyalty card
  issueCard: async (data: IssueCardDTO): Promise<IssueCardResponse> => {
    return callLocal(async () =>
      (await loyaltyService.issueCard(data)) as unknown as IssueCardResponse
    );
  },

  // Link physical card to existing account
  linkCard: async (data: LinkCardDTO): Promise<IssueCardResponse> => {
    return callLocal(async () =>
      (await loyaltyService.linkCard(data)) as unknown as IssueCardResponse
    );
  }
};
