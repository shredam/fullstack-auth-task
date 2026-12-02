import type { PublicUser } from '@app/shared';
import { Controller, Get, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PublicUserDto } from './dto/public-user.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiCookieAuth('access_token')
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  @ApiOkResponse({ type: PublicUserDto, description: 'The currently signed-in user' })
  @ApiUnauthorizedResponse({ description: 'Missing, invalid or expired access token' })
  async me(@CurrentUser() auth: AuthenticatedUser): Promise<PublicUser> {
    const user = await this.usersService.findById(auth.userId);
    if (!user) throw new UnauthorizedException();
    return this.usersService.toPublic(user);
  }
}
