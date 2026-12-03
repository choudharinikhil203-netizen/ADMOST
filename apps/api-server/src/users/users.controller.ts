import {
  Controller,
  Get,
  Patch,
  Param,
  Body,
  Query,
  UseGuards
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UsersService } from './users.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { UserRole, VerificationStatus } from '@admost/shared-types';

@ApiTags('Users & Administration')
@Controller('api/v1/users')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'List all users (Admin only)' })
  async listUsers(
    @Query('role') role?: UserRole,
    @Query('status') status?: VerificationStatus
  ) {
    return this.usersService.listUsers(role, status);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get user details by ID' })
  async getUser(@Param('id') id: string) {
    return this.usersService.getUserById(id);
  }

  @Patch(':id/verification')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Approve, reject, or verify user account (Admin only)' })
  async updateVerification(
    @Param('id') id: string,
    @CurrentUser('sub') adminId: string,
    @Body('status') status: VerificationStatus,
    @Body('rejectionReason') rejectionReason?: string
  ) {
    return this.usersService.updateVerificationStatus(id, status, adminId, rejectionReason);
  }

  @Patch(':id/suspend')
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: 'Suspend user account for fraud or policy violation (Admin only)' })
  async suspendUser(
    @Param('id') id: string,
    @CurrentUser('sub') adminId: string,
    @Body('reason') reason: string
  ) {
    return this.usersService.suspendUser(id, adminId, reason);
  }
}
