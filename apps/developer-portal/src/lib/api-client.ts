import {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UserProfile,
  ApiKey,
  CreateApiKeyRequest,
  CreateApiKeyResponse,
  ApiResponse
} from '@admost/shared-types';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

class ApiClient {
  private getAccessToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('admost_dev_token');
  }

  setTokens(accessToken: string, refreshToken: string) {
    if (typeof window === 'undefined') return;
    localStorage.setItem('admost_dev_token', accessToken);
    localStorage.setItem('admost_dev_refresh', refreshToken);
  }

  clearTokens() {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('admost_dev_token');
    localStorage.removeItem('admost_dev_refresh');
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

  async createApiKey(payload: CreateApiKeyRequest): Promise<CreateApiKeyResponse> {
    const res = await this.request<CreateApiKeyResponse>('/auth/api-keys', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    return res.data!;
  }

  async listApiKeys(): Promise<ApiKey[]> {
    const res = await this.request<ApiKey[]>('/auth/api-keys');
    return res.data!;
  }

  async revokeApiKey(id: string): Promise<boolean> {
    const res = await this.request<{ success: boolean }>(`/auth/api-keys/${id}`, {
      method: 'DELETE'
    });
    return res.data?.success || false;
  }
}

export const apiClient = new ApiClient();
