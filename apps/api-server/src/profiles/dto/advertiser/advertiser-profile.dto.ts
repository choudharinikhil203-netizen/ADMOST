import {
  IsString, IsEnum, IsOptional, IsEmail, IsNotEmpty,
  IsObject, ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BusinessType } from '@admost/shared-types';

export class BillingAddressDto {
  @ApiProperty() @IsString() @IsNotEmpty() line1!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() line2?: string;
  @ApiProperty() @IsString() @IsNotEmpty() city!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() state?: string;
  @ApiProperty() @IsString() @IsNotEmpty() postalCode!: string;
  @ApiProperty() @IsString() @IsNotEmpty() country!: string;
}

export class CreateAdvertiserProfileDto {
  @ApiProperty({ description: 'Company or individual name' })
  @IsString() @IsNotEmpty() companyName!: string;

  @ApiProperty({ description: 'Business website URL' })
  @IsString() @IsNotEmpty() companyWebsite!: string;

  @ApiProperty({ enum: BusinessType })
  @IsEnum(BusinessType) businessType!: BusinessType;

  @ApiPropertyOptional({ description: 'Tax / GST / VAT number' })
  @IsOptional() @IsString() taxId?: string;

  @ApiProperty({ type: BillingAddressDto })
  @IsObject() @ValidateNested() @Type(() => BillingAddressDto)
  billingAddress!: BillingAddressDto;

  @ApiProperty({ description: 'Billing / contact email' })
  @IsEmail() contactEmail!: string;

  @ApiPropertyOptional() @IsOptional() @IsString() contactPhone?: string;
}

export class UpdateAdvertiserProfileDto {
  @ApiPropertyOptional() @IsOptional() @IsString() companyName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() companyWebsite?: string;
  @ApiPropertyOptional({ enum: BusinessType }) @IsOptional() @IsEnum(BusinessType) businessType?: BusinessType;
  @ApiPropertyOptional() @IsOptional() @IsString() taxId?: string;
  @ApiPropertyOptional({ type: BillingAddressDto })
  @IsOptional() @IsObject() @ValidateNested() @Type(() => BillingAddressDto)
  billingAddress?: BillingAddressDto;
  @ApiPropertyOptional() @IsOptional() @IsEmail() contactEmail?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() contactPhone?: string;
}
