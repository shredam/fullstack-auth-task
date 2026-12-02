import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Types } from 'mongoose';

export const AUDIT_EVENT_TYPES = [
  'user.signed_up',
  'signin.succeeded',
  'signin.failed',
  'signin.locked',
  'session.logged_out',
  'session.reuse_detected',
] as const;

export type AuditEventType = (typeof AUDIT_EVENT_TYPES)[number];

/**
 * Append-only record of security-relevant events, kept apart from application logs so it can be
 * queried ("all failed sign-ins for this account last week") and retained on its own schedule.
 * Never contains passwords or tokens. Removed by the TTL index on `expiresAt`.
 */
@Schema({
  collection: 'audit_events',
  versionKey: false,
  timestamps: { createdAt: true, updatedAt: false },
})
export class AuditEvent {
  @Prop({ type: String, required: true, enum: AUDIT_EVENT_TYPES, index: true })
  type: AuditEventType;

  @Prop({ type: Types.ObjectId, index: true })
  userId?: Types.ObjectId;

  @Prop({ type: Types.ObjectId })
  sessionId?: Types.ObjectId;

  /** The email that was tried, for sign-ins that did not resolve to an account. */
  @Prop({ index: true })
  email?: string;

  @Prop()
  ip?: string;

  @Prop()
  userAgent?: string;

  @Prop({ required: true, expires: 0 })
  expiresAt: Date;

  createdAt: Date;
}

export const AuditEventSchema = SchemaFactory.createForClass(AuditEvent);
