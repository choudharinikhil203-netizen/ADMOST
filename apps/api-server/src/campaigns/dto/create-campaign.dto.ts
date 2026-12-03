import {
  IsNotEmpty,
  IsString,
  IsEnum,
  IsNumber,
  Min,
  IsOptional,
  ValidateNested,
  IsArray,
  IsUrl,
  IsInt,
  Max
} from 'class-validator';
import { Type } from 'class-transformer';
import { AdFormat, PricingModel } from '@admost/shared-types';

export class CreativeDto {
  @IsString()
  @IsNotEmpty({ message: 'Creative title is required' })
  title!: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsNotEmpty({ message: 'Asset URL is required' })
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'Asset URL must use HTTP or HTTPS' })
  assetUrl!: string;

  @IsString()
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'Companion URL must use HTTP or HTTPS' })
  companionUrl?: string;

  @IsNumber()
  @Min(1)
  @IsOptional()
  videoDuration?: number;

  @IsString()
  @IsNotEmpty({ message: 'Call to action text is required (e.g. Install Now, Play)' })
  callToAction!: string;

  @IsString()
  @IsNotEmpty({ message: 'Landing URL is required' })
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true }, { message: 'Landing URL must use HTTP or HTTPS' })
  landingUrl!: string;

  @IsNumber()
  @IsOptional()
  width?: number;

  @IsNumber()
  @IsOptional()
  height?: number;

  @IsString()
  @IsNotEmpty({ message: 'MIME type is required (e.g. image/png, video/mp4)' })
  mimeType!: string;
}

export class TargetingDto {
  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  countries?: string[];

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  devices?: ('MOBILE' | 'TABLET' | 'DESKTOP')[];

  @IsOptional()
  osVersions?: {
    minAndroidApi?: number;
    maxAndroidApi?: number;
  };

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  categories?: string[];
}

export class FrequencyCapDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  impressions!: number;

  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(31536000)
  windowSeconds!: number;
}

export class CreateCampaignDto {
  @IsString()
  @IsNotEmpty({ message: 'Campaign name is required' })
  name!: string;

  @IsEnum(AdFormat, { message: 'Format must be BANNER, INTERSTITIAL, REWARDED, or NATIVE' })
  format!: AdFormat;

  @IsEnum(PricingModel, { message: 'Pricing model must be CPM, CPC, or CPV' })
  pricingModel!: PricingModel;

  @IsNumber()
  @Min(0.01, { message: 'Bid amount must be at least $0.01' })
  bidAmount!: number;

  @IsNumber()
  @Min(5.00, { message: 'Daily budget must be at least $5.00 USD' })
  dailyBudget!: number;

  @IsNumber()
  @Min(10.00, { message: 'Total budget must be at least $10.00 USD' })
  totalBudget!: number;

  @IsEnum(['EVEN', 'ASAP'] as const)
  @IsOptional()
  pacing?: 'EVEN' | 'ASAP';

  @ValidateNested()
  @Type(() => TargetingDto)
  @IsOptional()
  targeting?: TargetingDto;

  @ValidateNested()
  @Type(() => FrequencyCapDto)
  @IsOptional()
  frequencyCap?: FrequencyCapDto;

  @ValidateNested()
  @Type(() => CreativeDto)
  @IsNotEmpty({ message: 'Creative details are required' })
  creative!: CreativeDto;

  @IsString()
  @IsOptional()
  startDate?: string;

  @IsString()
  @IsOptional()
  endDate?: string;
}
