export enum TransactionType {
  DEPOSIT = 'DEPOSIT',                             // Advertiser funds account
  ADVERTISER_SPEND = 'ADVERTISER_SPEND',           // Campaign delivery cost
  PUBLISHER_EARNING = 'PUBLISHER_EARNING',         // Publisher share of delivery
  PLATFORM_COMMISSION = 'PLATFORM_COMMISSION',     // ADMOST platform fee
  PAYOUT_REQUEST = 'PAYOUT_REQUEST',               // Publisher requests withdrawal
  PAYOUT_COMPLETED = 'PAYOUT_COMPLETED',           // Payout settled to bank/wallet
  PAYOUT_FAILED = 'PAYOUT_FAILED',                 // Payout failed/refunded to balance
  REFUND = 'REFUND',                               // Advertiser budget refund
  INVALID_TRAFFIC_ADJUSTMENT = 'INVALID_TRAFFIC_ADJUSTMENT' // Fraud clawback
}

export enum LedgerAccountType {
  ADVERTISER = 'ADVERTISER',
  PUBLISHER = 'PUBLISHER',
  PLATFORM_REVENUE = 'PLATFORM_REVENUE',
  ESCROW_SETTLEMENT = 'ESCROW_SETTLEMENT',
  PAYMENT_PROCESSOR_FEES = 'PAYMENT_PROCESSOR_FEES'
}

export enum EntryType {
  DEBIT = 'DEBIT',
  CREDIT = 'CREDIT'
}

export interface LedgerEntry {
  id: string;
  transactionId: string;
  accountId: string;               // UUID of User or Platform Account
  accountType: LedgerAccountType;
  entryType: EntryType;
  amount: number;                  // Positive amount in USD
  currency: string;                // 'USD', 'INR', 'EUR', 'GBP'
  balanceAfter: number;
  referenceId: string;             // e.g. eventId, depositId, payoutId
  referenceType: string;           // 'IMPRESSION', 'CLICK', 'CONVERSION', 'DEPOSIT', 'PAYOUT'
  description: string;
  previousHash: string;            // SHA-256 hash of previous ledger entry in chain
  entryHash: string;               // SHA-256 hash of this entry + previousHash
  createdAt: string;
}

export interface FinancialAccount {
  id: string;
  userId?: string;                 // Null for platform accounts
  accountType: LedgerAccountType;
  currency: string;
  availableBalance: number;
  pendingBalance: number;
  lifetimeEarnings: number;
  lifetimeSpend: number;
  updatedAt: string;
}

export enum PayoutStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED'
}

export interface PayoutRequest {
  id: string;
  publisherId: string;
  amount: number;
  currency: string;
  method: 'BANK_TRANSFER' | 'PAYPAL' | 'WIRE' | 'UPI';
  details: Record<string, string>;
  status: PayoutStatus;
  rejectionReason?: string;
  transactionRef?: string;
  requestedAt: string;
  processedAt?: string;
}
