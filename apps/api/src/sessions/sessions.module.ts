import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Session, SessionSchema } from './session.schema';

/**
 * Registers the Session model. Shared by AuthModule (issues and rotates sessions) and by every
 * module whose controllers use JwtAuthGuard (which checks that the session still exists).
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: Session.name, schema: SessionSchema }])],
  exports: [MongooseModule],
})
export class SessionsModule {}
