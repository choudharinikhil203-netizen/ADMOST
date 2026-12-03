import { IsEmail, IsNotEmpty, IsString, MinLength, IsIn, IsOptional } from 'class-validator';
import { UserRole } from '@admost/shared-types';

export class RegisterDto {
  @IsEmail({}, { message: 'A valid email address is required' })
  email!: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters long' })
  password!: string;

  @IsString()
  @IsNotEmpty({ message: 'Full name is required' })
  fullName!: string;

  @IsString()
  @IsOptional()
  companyName?: string;

  @IsString()
  @IsOptional()
  websiteUrl?: string;

  @IsString()
  @IsNotEmpty({ message: 'Country is required (e.g. IN, US, GB)' })
  country!: string;

  @IsIn([UserRole.ADVERTISER, UserRole.PUBLISHER, UserRole.DEVELOPER], {
    message: 'Role must be ADVERTISER, PUBLISHER, or DEVELOPER',
  })
  role!: UserRole.ADVERTISER | UserRole.PUBLISHER | UserRole.DEVELOPER;
}
