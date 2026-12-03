import { IsString, IsEnum, IsBoolean, IsOptional, IsNotEmpty } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AppPlatform } from '@admost/shared-types';

export class CreateAppDto {
  @ApiProperty({ description: 'App display name' })
  @IsString()
  @IsNotEmpty({ message: 'App name is required' })
  name!: string;

  @ApiProperty({ description: 'Bundle identifier, e.g., com.example.app or domain for website' })
  @IsString()
  @IsNotEmpty({ message: 'Bundle ID / domain is required' })
  bundleId!: string;

  @ApiProperty({ enum: AppPlatform, default: AppPlatform.ANDROID })
  @IsEnum(AppPlatform, { message: 'Platform must be ANDROID, IOS, or WEB' })
  platform!: AppPlatform;

  @ApiPropertyOptional({ description: 'Play Store / App Store URL (optional for sideloaded APKs)' })
  @IsOptional()
  @IsString()
  storeUrl?: string;

  @ApiPropertyOptional({ description: 'Is this a sideloaded APK (not on Play Store)?', default: false })
  @IsOptional()
  @IsBoolean()
  isSideloaded?: boolean;

  @ApiPropertyOptional({ description: 'Enable test mode (safe for development)', default: true })
  @IsOptional()
  @IsBoolean()
  testModeEnabled?: boolean;
}
