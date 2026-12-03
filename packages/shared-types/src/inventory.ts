import { AdFormat } from './campaign';

export enum AppPlatform {
  ANDROID = 'ANDROID',
  IOS = 'IOS',
  WEB = 'WEB'
}

export enum AppStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  SUSPENDED = 'SUSPENDED'
}

export interface AppEntity {
  id: string;
  publisherId: string;
  name: string;
  bundleId: string; // Android package name e.g. "com.example.game" or domain for web
  platform: AppPlatform;
  storeUrl?: string; // Optional: supports unpublished sideloaded APKs
  isSideloaded: boolean; // True if unpublished/direct APK
  testModeEnabled: boolean; // Enables test ads without production counting
  status: AppStatus;
  rejectionReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdUnitEntity {
  id: string;
  appId: string;
  publisherId: string;
  name: string;
  format: AdFormat;
  floorCpm: number; // In USD, e.g. 0.20
  floorCpc?: number; // In USD, e.g. 0.05 — CPC floor price
  refreshIntervalSeconds?: number; // Banner auto-refresh interval e.g. 30s
  rewardAmount?: number; // For rewarded video e.g. 100 coins
  rewardItem?: string; // For rewarded video e.g. "Gems"
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAppRequest {
  name: string;
  bundleId: string;
  platform: AppPlatform;
  storeUrl?: string;
  isSideloaded?: boolean;
}

export interface CreateAdUnitRequest {
  appId: string;
  name: string;
  format: AdFormat;
  floorCpm?: number;
  floorCpc?: number;
  refreshIntervalSeconds?: number;
  rewardAmount?: number;
  rewardItem?: string;
}
