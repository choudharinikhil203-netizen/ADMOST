import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@admost/shared-types';
import { ROLES_KEY, IS_PUBLIC_KEY } from '../../common/constants';

export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
