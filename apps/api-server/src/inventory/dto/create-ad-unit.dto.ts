import { IsNotEmpty, IsString, IsEnum, IsOptional, IsNumber, Min } from 'class-validator';
import { AdFormat } from '@admost/shared-types';

export class CreateAdUnitDto {
  @IsString()
  @IsNotEmpty({ message: 'Ad unit name is required' })
  name!: string;

  @IsEnum(AdFormat, { message: 'Format must be BANNER, INTERSTITIAL, REWARDED, or NATIVE' })
  format!: AdFormat;

  @IsNumber()
  @Min(0.01, { message: 'Floor CPM must be at least $0.01 USD' })
  @IsOptional()
  floorCpm?: number;

  @IsNumber()
  @Min(10)
  @IsOptional()
  refreshIntervalSeconds?: number;

  @IsNumber()
  @Min(1)
  @IsOptional()
  rewardAmount?: number;

  @IsString()
  @IsOptional()
  rewardItem?: string;
}
