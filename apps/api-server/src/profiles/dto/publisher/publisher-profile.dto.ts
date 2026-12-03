import {
  IsString, IsEnum, IsOptional, IsEmail, IsNotEmpty, IsObject,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PublisherType, PayoutMethodType, OwnershipVerificationMethod } from '@admost/shared-types';

export class CreatePublisherProfileDto {
  @ApiPropertyOptional({ description: 'Company or individual name' })
  @IsOptional() @IsString() companyName?: string;

  @ApiPropertyOptional({ description: 'Main website or portfolio URL' })
  @IsOptional() @IsString() website?: string;

  @ApiProperty({ enum: PublisherType })
  @IsEnum(PublisherType) publisherType!: PublisherType;

  @ApiPropertyOptional({ enum: PayoutMethodType })
  @IsOptional() @IsEnum(PayoutMethodType) payoutMethod?: PayoutMethodType;

  @ApiPropertyOptional({ description: 'Payout method details (e.g., bank account, PayPal email)' })
  @IsOptional() @IsObject() payoutDetails?: Record<string, string>;

  @ApiPropertyOptional({ description: 'Tax / GST / PAN number' })
  @IsOptional() @IsString() taxId?: string;

  @ApiProperty({ description: 'Contact email' })
  @IsEmail() contactEmail!: string;
}

export class UpdatePublisherProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() companyName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() website?: string;
  @ApiPropertyOptional({ enum: PublisherType }) @IsOptional() @IsEnum(PublisherType) publisherType?: PublisherType;
  @ApiPropertyOptional({ enum: PayoutMethodType }) @IsOptional() @IsEnum(PayoutMethodType) payoutMethod?: PayoutMethodType;
  @ApiPropertyOptional() @IsOptional() @IsObject() payoutDetails?: Record<string, string>;
  @ApiPropertyOptional() @IsOptional() @IsString() taxId?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() contactEmail?: string;
}

export class RegisterWebsiteDto {
  @ApiProperty({ description: 'Website domain e.g. example.com' })
  @IsString() @IsNotEmpty() domain!: string;

  @ApiProperty({ description: 'Display name for the website / property' })
  @IsString() @IsNotEmpty() name!: string;

  @ApiProperty({ enum: OwnershipVerificationMethod, default: OwnershipVerificationMethod.DNS_TXT })
  @IsEnum(OwnershipVerificationMethod)
  ownershipVerificationMethod!: OwnershipVerificationMethod;

  @ApiPropertyOptional({ description: 'Category tags for the site (e.g., GAMING, FINANCE)' })
  @IsOptional() categoryTags?: string[];
}
