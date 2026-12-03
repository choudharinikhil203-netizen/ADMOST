import { IsNotEmpty, IsString, IsOptional, IsBoolean, ValidateNested, IsEnum } from 'class-validator';
import { Type } from 'class-transformer';
import { AdFormat } from '@admost/shared-types';

export class DeviceContextDto {
  @IsString()
  @IsOptional()
  ip?: string;

  @IsString()
  @IsOptional()
  userAgent?: string;

  @IsString()
  @IsOptional()
  deviceType?: 'MOBILE' | 'TABLET' | 'DESKTOP';

  @IsString()
  @IsOptional()
  deviceMake?: string;

  @IsString()
  @IsOptional()
  deviceModel?: string;

  @IsString()
  @IsOptional()
  osName?: string;

  @IsString()
  @IsOptional()
  osVersion?: string;

  @IsOptional()
  androidSdkLevel?: number;

  @IsString()
  @IsOptional()
  country?: string; // Resolved ISO 2-letter country code
}

export class PrivacyConsentDto {
  @IsString()
  @IsOptional()
  gdprConsentString?: string;

  @IsBoolean()
  @IsOptional()
  gdprApplies?: boolean;

  @IsBoolean()
  @IsOptional()
  dpdpConsent?: boolean; // India DPDP consent

  @IsString()
  @IsOptional()
  usPrivacy?: string;

  @IsBoolean()
  @IsOptional()
  coppaChildDirected?: boolean; // Under COPPA / DPDP: true = strictly non-personalized
}

export class AdRequestDto {
  @IsString()
  @IsNotEmpty({ message: 'adUnitId is required' })
  adUnitId!: string;

  @IsString()
  @IsNotEmpty({ message: 'appId is required' })
  appId!: string;

  @IsString()
  @IsOptional()
  sdkVersion?: string;

  @IsEnum(AdFormat)
  @IsOptional()
  format?: AdFormat;

  @ValidateNested()
  @Type(() => DeviceContextDto)
  @IsOptional()
  device?: DeviceContextDto;

  @ValidateNested()
  @Type(() => PrivacyConsentDto)
  @IsOptional()
  consent?: PrivacyConsentDto;

  @IsBoolean()
  @IsOptional()
  testMode?: boolean;
}
