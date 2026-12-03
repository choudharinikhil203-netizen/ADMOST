import {
  AuthResponse,
  LoginRequest,
  UserProfile,
  ApiResponse,
  AppEntity,
  AppStatus,
  Campaign,
  CampaignStatus,
  AdvertiserProfile,
  PublisherProfile
} from '@admost/shared-types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

class ApiClient {
  private getAccessToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('admost_adm_token');
  }

  setTokens(accessToken: string, refreshToken: string) {
    if (typeof window === 'undefined') return;
    localStorage.setItem('admost_adm_token', accessToken);
    localStorage.setItem('admost_adm_refresh', refreshToken);
  }

  clearTokens() {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('admost_adm_token');
    localStorage.removeItem('admost_adm_refresh');
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<ApiResponse<T>> {
    const token = this.getAccessToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers as Record<string, string> || {})
    };

    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.message || 'API request failed');
    }
    return data;
  }

  async login(payload: LoginRequest): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    if (res.data?.tokens.accessToken) {
      this.setTokens(res.data.tokens.accessToken, res.data.tokens.refreshToken);
    }
    return res.data!;
  }

  async completeMfa(mfaSessionToken: string, totpCode: string): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>('/auth/mfa/challenge', {
      method: 'POST',
      body: JSON.stringify({ mfaSessionToken, totpCode })
    });
    if (res.data?.tokens.accessToken) {
      this.setTokens(res.data.tokens.accessToken, res.data.tokens.refreshToken);
    }
    return res.data!;
  }

  async getProfile(): Promise<UserProfile> {
    const res = await this.request<UserProfile>('/auth/me');
    return res.data!;
  }

  async getOverview(): Promise<{
    totalApps: number;
    activeCampaigns: number;
    platformRevenue: number;
    lifetimePlatformRevenue: number;
    ledgerIntegrity: boolean;
    totalAuditedEntries: number;
  }> {
    const res = await this.request<{
      totalApps: number; activeCampaigns: number; platformRevenue: number;
      lifetimePlatformRevenue: number; ledgerIntegrity: boolean; totalAuditedEntries: number;
    }>('/admin/analytics/overview');
    return res.data!;
  }

  async getApps(status?: AppStatus): Promise<AppEntity[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await this.request<AppEntity[]>(`/admin/apps${query}`);
    return res.data || [];
  }

  async getCampaigns(status?: CampaignStatus): Promise<Campaign[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await this.request<Campaign[]>(`/admin/campaigns${query}`);
    return res.data || [];
  }

  async approveApp(id: string): Promise<AppEntity> {
    const res = await this.request<AppEntity>(`/admin/apps/${id}/approve`, { method: 'PATCH' });
    return res.data!;
  }

  async rejectApp(id: string, reason: string): Promise<AppEntity> {
    const res = await this.request<AppEntity>(`/admin/apps/${id}/reject`, {
      method: 'PATCH', body: JSON.stringify({ reason })
    });
    return res.data!;
  }

  async approveCampaign(id: string): Promise<Campaign> {
    const res = await this.request<Campaign>(`/admin/campaigns/${id}/approve`, { method: 'PATCH' });
    return res.data!;
  }

  async rejectCampaign(id: string, reason: string): Promise<Campaign> {
    const res = await this.request<Campaign>(`/admin/campaigns/${id}/reject`, {
      method: 'PATCH', body: JSON.stringify({ reason })
    });
    return res.data!;
  }

  async getFraudAlerts(): Promise<Array<{
    id: string; rule?: string; riskLevel?: string; actionTaken?: string; createdAt?: string;
    publisherId?: string; appId?: string; adUnitId?: string; details?: Record<string, unknown>;
  }>> {
    const res = await this.request<Array<{
      id: string; rule?: string; riskLevel?: string; actionTaken?: string; createdAt?: string;
      publisherId?: string; appId?: string; adUnitId?: string; details?: Record<string, unknown>;
    }>>('/admin/fraud/alerts');
    return res.data || [];
  }

  async getAuditLogs(limit = 100): Promise<Array<{
    id: string; actorId?: string; actorEmail?: string; action: string; resourceType: string;
    resourceId: string; createdAt: string; changes?: Record<string, unknown>;
  }>> {
    const res = await this.request<Array<{
      id: string; actorId?: string; actorEmail?: string; action: string; resourceType: string;
      resourceId: string; createdAt: string; changes?: Record<string, unknown>;
    }>>(`/admin/audit-logs?limit=${encodeURIComponent(String(limit))}`);
    return res.data || [];
  }

  async getAdvertiserProfiles(status?: string): Promise<AdvertiserProfile[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await this.request<AdvertiserProfile[]>(`/admin/advertiser-profiles${query}`);
    return res.data || [];
  }

  async reviewAdvertiserProfile(id: string, action: 'APPROVE' | 'REJECT' | 'SUSPEND', reason?: string): Promise<AdvertiserProfile> {
    const res = await this.request<AdvertiserProfile>(`/admin/advertiser-profiles/${id}/review`, {
      method: 'PATCH', body: JSON.stringify({ action, reason })
    });
    return res.data!;
  }

  async getPublisherProfiles(status?: string): Promise<PublisherProfile[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await this.request<PublisherProfile[]>(`/admin/publisher-profiles${query}`);
    return res.data || [];
  }

  async reviewPublisherProfile(id: string, action: 'APPROVE' | 'REJECT' | 'SUSPEND', reason?: string): Promise<PublisherProfile> {
    const res = await this.request<PublisherProfile>(`/admin/publisher-profiles/${id}/review`, {
      method: 'PATCH', body: JSON.stringify({ action, reason })
    });
    return res.data!;
  }

  async getWebsites(status?: string): Promise<Array<{
    id: string; publisherId: string; domain: string; name: string;
    ownershipVerificationMethod: string; challengeVerified: boolean; status: string;
    categoryTags?: string[]; createdAt: string;
  }>> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const res = await this.request<Array<{
      id: string; publisherId: string; domain: string; name: string;
      ownershipVerificationMethod: string; challengeVerified: boolean; status: string;
      categoryTags?: string[]; createdAt: string;
    }>>(`/admin/websites${query}`);
    return res.data || [];
  }
}

export const apiClient = new ApiClient();
