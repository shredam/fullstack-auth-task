import type { PublicUser } from '@app/shared';
import { ApiProperty } from '@nestjs/swagger';

/** Swagger representation of the PublicUser type from @app/shared. */
export class PublicUserDto implements PublicUser {
  @ApiProperty({ example: '665f1c2e9b1e8a3d4c5b6a79' })
  id: string;

  @ApiProperty({ example: 'jane@example.com' })
  email: string;

  @ApiProperty({ example: 'Jane Doe' })
  name: string;

  @ApiProperty({ example: '2026-12-02T10:00:00.000Z' })
  createdAt: string;
}
