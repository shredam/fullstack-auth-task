import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

/**
 * One counter per rate-limit key (throttler + route + client, or one account's failed sign-ins).
 * Stored in MongoDB so every API instance shares the same counters and a restart does not reset
 * them. Documents remove themselves through the TTL index on `purgeAt`.
 */
@Schema({ collection: 'rate_limits', versionKey: false })
export class RateLimit {
  @Prop({ type: String, required: true })
  _id: string;

  /** Hits in the current window. */
  @Prop({ required: true })
  hits: number;

  /** End of the current window. */
  @Prop({ required: true })
  expiresAt: Date;

  /** Set while the key is blocked for exceeding its limit. */
  @Prop()
  blockedUntil?: Date;

  /** The later of `expiresAt` and `blockedUntil`: when the document is no longer needed. */
  @Prop({ required: true, expires: 0 })
  purgeAt: Date;
}

export const RateLimitSchema = SchemaFactory.createForClass(RateLimit);
