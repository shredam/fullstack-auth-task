import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

/**
 * One document per signed-in device. Holds a hash of the current refresh token,
 * which is rotated on every refresh. Expired sessions are removed by a TTL index.
 */
@Schema({ timestamps: true, collection: 'sessions' })
export class Session {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  /** SHA-256 of the refresh token secret (high-entropy, so a fast hash is appropriate). */
  @Prop({ required: true })
  tokenHash: string;

  /**
   * Hash of the token that was rotated out most recently, and when. A request that presents it
   * shortly after rotation is a concurrent refresh (e.g. a second tab), not a stolen token.
   */
  @Prop()
  previousTokenHash?: string;

  @Prop()
  rotatedAt?: Date;

  /** Sliding expiry: pushed forward on every refresh, but never past `absoluteExpiresAt`. */
  @Prop({ required: true, expires: 0 })
  expiresAt: Date;

  /** Hard limit on the session's lifetime, however active it is. */
  @Prop()
  absoluteExpiresAt?: Date;

  @Prop()
  userAgent?: string;

  @Prop()
  ip?: string;

  createdAt: Date;
  updatedAt: Date;
}

export type SessionDocument = HydratedDocument<Session>;
export const SessionSchema = SchemaFactory.createForClass(Session);
