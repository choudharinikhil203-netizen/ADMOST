import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { ApiKeyGuard } from './guards/api-key.guard';
import { loadConfiguration } from '../config/configuration';

const config = loadConfiguration();

@Module({
  imports: [
    JwtModule.register({
      secret: config.jwt.accessSecret,
      signOptions: { expiresIn: config.jwt.accessExpiration }
    })
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, RolesGuard, ApiKeyGuard],
  exports: [AuthService, JwtAuthGuard, RolesGuard, ApiKeyGuard, JwtModule]
})
export class AuthModule {}
