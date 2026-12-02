import {
  type PublicUser,
  type SignInInput,
  signInSchema,
  type SignUpInput,
  signUpSchema,
} from '@app/shared';
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { CREDENTIALS_THROTTLER, SESSION_THROTTLER } from '../rate-limit/throttlers';
import { zodToOpenApi } from '../common/swagger/zod-openapi';
import { PublicUserDto } from '../users/dto/public-user.dto';
import { AuthCookiesService } from './auth-cookies.service';
import { AuthService, ClientMeta } from './auth.service';
import { REFRESH_TOKEN_COOKIE } from './auth.types';

@ApiTags('auth')
@ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
@UseGuards(ThrottlerGuard)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly cookies: AuthCookiesService,
  ) {}

  @Post('signup')
  @SkipThrottle({ [SESSION_THROTTLER]: true })
  @ApiBody({ schema: zodToOpenApi(signUpSchema) })
  @ApiCreatedResponse({ type: PublicUserDto, description: 'Account created, session cookies set' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiConflictResponse({ description: 'Email already registered' })
  async signUp(
    @Body(new ZodValidationPipe(signUpSchema)) body: SignUpInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicUser> {
    const { user, tokens } = await this.authService.signUp(body, this.clientMeta(req));
    this.cookies.set(res, tokens);
    return user;
  }

  @Post('signin')
  @SkipThrottle({ [SESSION_THROTTLER]: true })
  @HttpCode(HttpStatus.OK)
  @ApiBody({ schema: zodToOpenApi(signInSchema) })
  @ApiOkResponse({ type: PublicUserDto, description: 'Signed in, session cookies set' })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password' })
  async signIn(
    @Body(new ZodValidationPipe(signInSchema)) body: SignInInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicUser> {
    const { user, tokens } = await this.authService.signIn(body, this.clientMeta(req));
    this.cookies.set(res, tokens);
    return user;
  }

  @Post('refresh')
  @SkipThrottle({ [CREDENTIALS_THROTTLER]: true })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Tokens rotated, new cookies set' })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or reused refresh token' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    try {
      const tokens = await this.authService.refresh(this.refreshCookie(req), this.clientMeta(req));
      this.cookies.set(res, tokens);
    } catch (error) {
      // Only a rejected session signs the user out; a server error (e.g. a database blip) must not.
      if (error instanceof UnauthorizedException) this.cookies.clear(res);
      throw error;
    }
  }

  @Post('logout')
  @SkipThrottle({ [CREDENTIALS_THROTTLER]: true })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse({ description: 'Session revoked and cookies cleared' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.authService.logout(this.refreshCookie(req), this.clientMeta(req));
    this.cookies.clear(res);
  }

  private refreshCookie(req: Request): string | undefined {
    const value: unknown = req.cookies?.[REFRESH_TOKEN_COOKIE];
    return typeof value === 'string' ? value : undefined;
  }

  private clientMeta(req: Request): ClientMeta {
    return { userAgent: req.get('user-agent')?.slice(0, 256), ip: req.ip };
  }
}
