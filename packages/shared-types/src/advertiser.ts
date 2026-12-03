// Advertiser profile types (Phase 2)

export interface AdvertiserProfile {
  id: string;
  userId: string;
  companyName: string;
  companyWebsite: string;
  businessType: BusinessType;
  taxId?: string;
  billingAddress: BillingAddress;
  contactEmail: string;
  contactPhone?: string;
  verificationStatus: AdvertiserVerificationStatus;
  verificationDocuments?: VerificationDocument[];
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export enum BusinessType {
  INDIVIDUAL = 'INDIVIDUAL',
  STARTUP = 'STARTUP',
  SMB = 'SMB',
  ENTERPRISE = 'ENTERPRISE',
  AGENCY = 'AGENCY',
}

export enum AdvertiserVerificationStatus {
  UNVERIFIED = 'UNVERIFIED',
  PENDING = 'PENDING',
  VERIFIED = 'VERIFIED',
  REJECTED = 'REJECTED',
  SUSPENDED = 'SUSPENDED',
}

export interface BillingAddress {
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
}

export interface VerificationDocument {
  type: DocumentType;
  url: string;
  uploadedAt: string;
}

export enum DocumentType {
  GOVERNMENT_ID = 'GOVERNMENT_ID',
  BUSINESS_REGISTRATION = 'BUSINESS_REGISTRATION',
  TAX_CERTIFICATE = 'TAX_CERTIFICATE',
  WEBSITE_OWNERSHIP = 'WEBSITE_OWNERSHIP',
  APK_FILE = 'APK_FILE',
  OTHER = 'OTHER',
}

export interface CreateAdvertiserProfileRequest {
  companyName: string;
  companyWebsite: string;
  businessType: BusinessType;
  taxId?: string;
  billingAddress: BillingAddress;
  contactEmail: string;
  contactPhone?: string;
}

export interface UpdateAdvertiserProfileRequest {
  companyName?: string;
  companyWebsite?: string;
  businessType?: BusinessType;
  taxId?: string;
  billingAddress?: Partial<BillingAddress>;
  contactEmail?: string;
  contactPhone?: string;
}

export interface AdvertiserStats {
  totalCampaigns: number;
  activeCampaigns: number;
  totalSpend: number;
  lifetimeImpressions: number;
  lifetimeClicks: number;
  averageCtr: number;
}
