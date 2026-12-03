import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse as SwaggerResponse, ApiBearerAuth } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { MfaVerifyDto, MfaChallengeDto } from './dto/mfa.dto';
import { CreateApiKeyDto } from './dto/api-key.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';

@ApiTags('Authentication')
@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register a new Advertiser, Publisher or Developer account' })
  @SwaggerResponse({ status: 201, description: 'User successfully registered' })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate user with email and password' })
  @SwaggerResponse({ status: 200, description: 'User authenticated or MFA challenge required' })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Public()
  @Post('mfa/challenge')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Complete MFA challenge with TOTP code' })
  async completeMfaChallenge(@Body() dto: MfaChallengeDto) {
    return this.authService.completeMfaChallenge(dto.mfaSessionToken, dto.totpCode);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'Get current authenticated user profile' })
  async getCurrentUser(@CurrentUser('sub') userId: string) {
    return this.authService.getCurrentUser(userId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('mfa/setup')
  @ApiOperation({ summary: 'Generate TOTP secret and QR code for MFA setup' })
  async setupMfa(@CurrentUser('sub') userId: string) {
    return this.authService.setupMfa(userId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('mfa/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify and activate MFA' })
  async verifyMfa(
    @CurrentUser('sub') userId: string,
    @Body() dto: MfaVerifyDto
  ) {
    const success = await this.authService.verifyAndActivateMfa(userId, dto.token, dto.secret);
    return { success, message: 'Multi-factor authentication successfully enabled' };
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('api-keys')
  @ApiOperation({ summary: 'Generate a new API key' })
  async createApiKey(
    @CurrentUser('sub') userId: string,
    @Body() dto: CreateApiKeyDto
  ) {
    return this.authService.createApiKey(userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get('api-keys')
  @ApiOperation({ summary: 'List user API keys' })
  async listApiKeys(@CurrentUser('sub') userId: string) {
    return this.authService.listApiKeys(userId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Delete('api-keys/:id')
  @ApiOperation({ summary: 'Revoke an API key' })
  async revokeApiKey(
    @CurrentUser('sub') userId: string,
    @Param('id') keyId: string
  ) {
    const revoked = await this.authService.revokeApiKey(userId, keyId);
    return { success: revoked, message: revoked ? 'API Key revoked' : 'API Key not found' };
  }
}
