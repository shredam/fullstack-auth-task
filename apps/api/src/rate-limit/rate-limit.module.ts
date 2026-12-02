import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { MongoThrottlerStorage } from './mongo-throttler.storage';
import { RateLimit, RateLimitSchema } from './rate-limit.schema';

@Module({
  imports: [MongooseModule.forFeature([{ name: RateLimit.name, schema: RateLimitSchema }])],
  providers: [MongoThrottlerStorage],
  exports: [MongoThrottlerStorage, MongooseModule],
})
export class RateLimitModule {}
