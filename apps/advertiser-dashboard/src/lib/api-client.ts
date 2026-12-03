import {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UserProfile,
  ApiResponse,
  Campaign,
  CampaignStatus,
  CreateCampaignRequest
} from '@admost/shared-types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

class ApiClient {
  private getAccessToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('admost_adv_token');
  }

  setTokens(accessToken: string, refreshToken: string) {
    if (typeof window === 'undefined') return;
    localStorage.setItem('admost_adv_token', accessToken);
    localStorage.setItem('admost_adv_refresh', refreshToken);
  }

  clearTokens() {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('admost_adv_token');
    localStorage.removeItem('admost_adv_refresh');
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

  async getCampaigns(): Promise<Campaign[]> {
    const res = await this.request<Campaign[]>('/advertiser/campaigns');
    return res.data || [];
  }

  async getAnalytics(): Promise<{
    campaignsCount: number;
    impressions: number;
    clicks: number;
    ctr: number;
    totalSpend: number;
    availableBalance: number;
  }> {
    const res = await this.request<{
      campaignsCount: number; impressions: number; clicks: number; ctr: number;
      totalSpend: number; availableBalance: number;
    }>('/advertiser/analytics');
    return res.data!;
  }

  async createCampaign(payload: CreateCampaignRequest): Promise<Campaign> {
    const res = await this.request<Campaign>('/advertiser/campaigns', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data!;
  }

  async uploadCreative(file: File): Promise<{ assetUrl: string; mimeType: string; sizeBytes: number }> {
    const token = this.getAccessToken();
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch(`${API_BASE_URL}/creatives/assets`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || 'Creative upload failed');
    return result.data;
  }

  async setCampaignStatus(id: string, status: CampaignStatus): Promise<Campaign> {
    const res = await this.request<Campaign>(`/advertiser/campaigns/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
    return res.data!;
  }
}

export const apiClient = new ApiClient();
