import {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UserProfile,
  ApiResponse,
  AppEntity,
  AdUnitEntity,
  CreateAppRequest,
  CreateAdUnitRequest,
  WebsiteRegistrationRequest
} from '@admost/shared-types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

class ApiClient {
  private getAccessToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('admost_pub_token');
  }

  setTokens(accessToken: string, refreshToken: string) {
    if (typeof window === 'undefined') return;
    localStorage.setItem('admost_pub_token', accessToken);
    localStorage.setItem('admost_pub_refresh', refreshToken);
  }

  clearTokens() {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('admost_pub_token');
    localStorage.removeItem('admost_pub_refresh');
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

  async register(payload: RegisterRequest): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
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

  async getApps(): Promise<AppEntity[]> {
    const res = await this.request<AppEntity[]>('/publisher/apps');
    return res.data || [];
  }

  async getAdUnits(appId: string): Promise<AdUnitEntity[]> {
    const res = await this.request<AdUnitEntity[]>(`/publisher/apps/${appId}/ad-units`);
    return res.data || [];
  }

  async createApp(payload: CreateAppRequest): Promise<AppEntity> {
    const res = await this.request<AppEntity>('/publisher/apps', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data!;
  }

  async createAdUnit(appId: string, payload: Omit<CreateAdUnitRequest, 'appId'>): Promise<AdUnitEntity> {
    const res = await this.request<AdUnitEntity>(`/publisher/apps/${appId}/ad-units`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data!;
  }

  async getAnalytics(): Promise<{
    totalImpressions: number;
    totalClicks: number;
    ctr: number;
    eCpm: number;
    estimatedEarnings: number;
    finalizedBalance: number;
    lifetimeEarnings: number;
  }> {
    const res = await this.request<{
      totalImpressions: number; totalClicks: number; ctr: number; eCpm: number;
      estimatedEarnings: number; finalizedBalance: number; lifetimeEarnings: number;
    }>('/publisher/analytics');
    return res.data!;
  }

  async getWebsites(): Promise<Array<{
    id: string; publisherId: string; appId?: string; domain: string; name: string;
    ownershipVerificationMethod: string; challengeToken: string; challengeVerified: boolean;
    categoryTags?: string[]; status: string; createdAt: string;
  }>> {
    const res = await this.request<Array<{
      id: string; publisherId: string; appId?: string; domain: string; name: string;
      ownershipVerificationMethod: string; challengeToken: string; challengeVerified: boolean;
      categoryTags?: string[]; status: string; createdAt: string;
    }>>('/publisher/websites');
    return res.data || [];
  }

  async registerWebsite(payload: WebsiteRegistrationRequest): Promise<{
    id: string; domain: string; name: string; challengeToken: string;
    verificationChallenge: { method: string; record?: { type: string; host: string; value: string }; instructions: string };
  }> {
    const res = await this.request<{
      id: string; domain: string; name: string; challengeToken: string;
      verificationChallenge: { method: string; record?: { type: string; host: string; value: string }; instructions: string };
    }>('/publisher/websites', { method: 'POST', body: JSON.stringify(payload) });
    return res.data!;
  }

  async verifyWebsite(id: string): Promise<{ id: string; challengeVerified: boolean; status: string }> {
    const res = await this.request<{ id: string; challengeVerified: boolean; status: string }>(`/publisher/websites/${id}/verify`, { method: 'POST' });
    return res.data!;
  }
}

export const apiClient = new ApiClient();
