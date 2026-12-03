// Publisher profile types (Phase 2)

export interface PublisherProfile {
  id: string;
  userId: string;
  companyName?: string;
  website?: string;
  publisherType: PublisherType;
  payoutMethod?: PayoutMethodType;
  payoutDetails?: Record<string, string>;
  taxId?: string;
  contactEmail: string;
  verificationStatus: PublisherVerificationStatus;
  verificationDocuments?: import('./advertiser').VerificationDocument[];
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export enum PublisherType {
  INDIVIDUAL = 'INDIVIDUAL',
  STARTUP = 'STARTUP',
  SMB = 'SMB',
  ENTERPRISE = 'ENTERPRISE',
}

export enum PublisherVerificationStatus {
  UNVERIFIED = 'UNVERIFIED',
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED',
  SUSPENDED = 'SUSPENDED',
}

export enum PayoutMethodType {
  BANK_TRANSFER = 'BANK_TRANSFER',
  PAYPAL = 'PAYPAL',
  UPI = 'UPI',
  CRYPTO = 'CRYPTO',
}

export interface CreatePublisherProfileRequest {
  companyName?: string;
  website?: string;
  publisherType: PublisherType;
  payoutMethod?: PayoutMethodType;
  payoutDetails?: Record<string, string>;
  taxId?: string;
  contactEmail: string;
}

export interface UpdatePublisherProfileRequest {
  companyName?: string;
  website?: string;
  publisherType?: PublisherType;
  payoutMethod?: PayoutMethodType;
  payoutDetails?: Record<string, string>;
  taxId?: string;
  contactEmail?: string;
}

export interface PublisherStats {
  totalApps: number;
  approvedApps: number;
  totalAdUnits: number;
  totalRevenue: number;
  lifetimeImpressions: number;
  lifetimeClicks: number;
  fillRate: number;
}

export interface WebsiteRegistrationRequest {
  domain: string;
  name: string;
  ownershipVerificationMethod: OwnershipVerificationMethod;
  categoryTags?: string[];
}

export enum OwnershipVerificationMethod {
  DNS_TXT = 'DNS_TXT',
  META_TAG = 'META_TAG',
  FILE_UPLOAD = 'FILE_UPLOAD',
}

export interface WebsiteVerificationChallenge {
  method: OwnershipVerificationMethod;
  challengeToken: string;
  instructions: string;
  expiresAt: string;
}
