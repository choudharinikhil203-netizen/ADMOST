import { IsNotEmpty, IsString, IsOptional, IsInt, Min, Max, IsArray } from 'class-validator';

export class CreateApiKeyDto {
  @IsString()
  @IsNotEmpty({ message: 'API Key name is required' })
  name!: string;

  @IsInt()
  @Min(1)
  @Max(365)
  @IsOptional()
  expiresInDays?: number;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  permissions?: string[];
}
