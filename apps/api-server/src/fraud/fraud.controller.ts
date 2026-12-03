import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  NotFoundException,
  Param,
  Patch,
  Query
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { FraudService } from './fraud.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { UserRole } from '@admost/shared-types';
import { PrivacyRequestDto } from './dto/privacy-request.dto';

@ApiTags('Fraud Protection & Privacy')
@Controller('api/v1')
export class FraudController {
  constructor(private readonly fraudService: FraudService) {}

  @Get('admin/fraud/alerts')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List real-time fraud alerts and traffic quality anomalies (Admin only)' })
  async getFraudAlerts() {
    return this.fraudService.listFraudAlerts();
  }

  @Public()
  @Post('privacy/erasure-request')
  @ApiOperation({ summary: 'Submit user data erasure request (India DPDP Act / GDPR)' })
  async submitErasureRequest(
    @Body() dto: PrivacyRequestDto
  ) {
    const request = await this.fraudService.createPrivacyRequest(dto.email, dto.reason);
    return {
      success: true,
      message: 'Data erasure request logged and queued for compliance processing within statutory timeframe (30 days).',
      referenceId: request.id,
      status: request.status,
    };
  }

  @Get('privacy/export')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Export the authenticated account data' })
  async exportUserData(@CurrentUser('sub') userId: string) {
    const data = await this.fraudService.exportUserData(userId);
    if (!data) throw new NotFoundException('User account not found');
    return data;
  }

  @Get('admin/privacy/erasure-requests')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List data erasure requests (Admin only)' })
  async listPrivacyRequests(@Query('status') status?: 'PENDING' | 'COMPLETED' | 'REJECTED') {
    return this.fraudService.listPrivacyRequests(status);
  }

  @Patch('admin/privacy/erasure-requests/:id/complete')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Anonymize account data and complete an erasure request (Admin only)' })
  async completePrivacyRequest(@Param('id') id: string, @CurrentUser('sub') adminId: string) {
    const request = await this.fraudService.completePrivacyRequest(id, adminId);
    if (!request) throw new NotFoundException('Privacy request not found');
    return request;
  }
}
