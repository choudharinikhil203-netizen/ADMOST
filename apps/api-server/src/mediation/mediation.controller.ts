import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';
import { UserRole } from '@admost/shared-types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { MediationProvider, MediationService } from './mediation.service';

export class UpsertMediationConfigDto {
  @IsString()
  adUnitId!: string;

  @IsEnum(MediationProvider)
  provider!: MediationProvider;

  @IsString()
  placementId!: string;

  @IsOptional()
  @IsString()
  appKeyOrId?: string;

  @IsOptional()
  @IsNumber()
  @Min(1)
  priority?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  ecpmFloor?: number;

  @IsOptional()
  @IsBoolean()
  isEnabled?: boolean;
}

@ApiTags('Mediation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/mediation')
export class MediationController {
  constructor(private readonly mediation: MediationService) {}

  @Get('providers')
  @Roles(UserRole.PUBLISHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List mediation adapters and credential configuration status' })
  getProviders() {
    return this.mediation.getProviderStatuses();
  }

  @Get('configs')
  @Roles(UserRole.PUBLISHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'List publisher mediation placement configurations' })
  async listConfigs(@CurrentUser('sub') publisherId: string, @Query('adUnitId') adUnitId?: string) {
    return this.mediation.listConfigs(publisherId, adUnitId);
  }

  @Post('configs')
  @Roles(UserRole.PUBLISHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Create or update a mediation placement configuration' })
  async upsertConfig(@CurrentUser('sub') publisherId: string, @Body() dto: UpsertMediationConfigDto) {
    return this.mediation.upsertConfig({
      publisherId,
      ...dto,
    });
  }

  @Delete('configs/:id')
  @Roles(UserRole.PUBLISHER, UserRole.ADMIN)
  @ApiOperation({ summary: 'Delete a mediation placement configuration' })
  async deleteConfig(@CurrentUser('sub') publisherId: string, @Param('id') id: string) {
    await this.mediation.deleteConfig(id, publisherId);
    return { deleted: true };
  }
}
