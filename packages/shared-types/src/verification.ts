// Verification workflow types (Phase 2)

export enum VerificationWorkflowStatus {
  SUBMITTED = 'SUBMITTED',
  UNDER_REVIEW = 'UNDER_REVIEW',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  SUSPENDED = 'SUSPENDED',
}

export interface VerificationWorkflowEvent {
  id: string;
  entityId: string;
  entityType: 'ADVERTISER' | 'PUBLISHER' | 'APP' | 'WEBSITE';
  status: VerificationWorkflowStatus;
  adminId?: string;
  adminEmail?: string;
  reason?: string;
  metadata?: Record<string, any>;
  createdAt: string;
}

export interface AdminVerificationAction {
  action: 'APPROVE' | 'REJECT' | 'SUSPEND' | 'REQUEST_INFO';
  reason?: string;
  metadata?: Record<string, any>;
}
