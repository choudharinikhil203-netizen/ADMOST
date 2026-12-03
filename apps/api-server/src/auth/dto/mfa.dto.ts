import { IsNotEmpty, IsString, Length, IsOptional } from 'class-validator';

export class MfaVerifyDto {
  @IsString()
  @IsNotEmpty({ message: 'TOTP token is required' })
  @Length(6, 8, { message: 'TOTP token must be 6 digits (or 8-character backup code)' })
  token!: string;

  @IsString()
  @IsOptional()
  secret?: string;
}

export class MfaChallengeDto {
  @IsString()
  @IsNotEmpty({ message: 'MFA session token is required' })
  mfaSessionToken!: string;

  @IsString()
  @IsNotEmpty({ message: 'TOTP token is required' })
  totpCode!: string;
}
