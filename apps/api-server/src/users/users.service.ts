import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { UserRole, VerificationStatus, UserProfile } from '@admost/shared-types';

@Injectable()
export class UsersService {
  constructor(private db: DatabaseService) {}

  async listUsers(role?: UserRole, verificationStatus?: VerificationStatus): Promise<UserProfile[]> {
    const records = await this.db.listUsers(role, verificationStatus);
    return records.map(u => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      companyName: u.companyName,
      websiteUrl: u.websiteUrl,
      country: u.country,
      role: u.role,
      verificationStatus: u.verificationStatus,
      mfaEnabled: u.mfaEnabled,
      isActive: u.isActive,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt
    }));
  }

  async getUserById(id: string): Promise<UserProfile> {
    const user = await this.db.findUserById(id);
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      companyName: user.companyName,
      websiteUrl: user.websiteUrl,
      country: user.country,
      role: user.role,
      verificationStatus: user.verificationStatus,
      mfaEnabled: user.mfaEnabled,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    };
  }

  async updateVerificationStatus(
    id: string,
    status: VerificationStatus,
    adminId: string,
    rejectionReason?: string
  ): Promise<UserProfile> {
    const user = await this.db.findUserById(id);
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    const updated = await this.db.updateUser(id, {
      verificationStatus: status
    });

    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'USER_VERIFICATION_UPDATED',
      resourceType: 'USER',
      resourceId: id,
      changes: { oldStatus: user.verificationStatus, newStatus: status, rejectionReason }
    });

    return this.getUserById(id);
  }

  async suspendUser(id: string, adminId: string, reason: string): Promise<UserProfile> {
    const user = await this.db.findUserById(id);
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }

    await this.db.updateUser(id, {
      isActive: false,
      verificationStatus: VerificationStatus.SUSPENDED
    });

    await this.db.logAuditEvent({
      actorId: adminId,
      action: 'USER_SUSPENDED',
      resourceType: 'USER',
      resourceId: id,
      changes: { reason }
    });

    return this.getUserById(id);
  }
}
