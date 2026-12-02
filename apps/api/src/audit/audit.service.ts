import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AppConfigService } from '../config/app-config.service';
import { AuditEvent, AuditEventType } from './audit-event.schema';

export interface AuditEntry {
  type: AuditEventType;
  userId?: string;
  sessionId?: string;
  email?: string;
  ip?: string;
  userAgent?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @InjectModel(AuditEvent.name) private readonly model: Model<AuditEvent>,
    private readonly config: AppConfigService,
  ) {}

  /**
   * Records an event. Never throws: losing an audit entry must not fail a sign-in. A failure to
   * write is logged as an error so it can be alerted on.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.model.create({
        ...entry,
        userId: entry.userId ? new Types.ObjectId(entry.userId) : undefined,
        sessionId: entry.sessionId ? new Types.ObjectId(entry.sessionId) : undefined,
        expiresAt: new Date(Date.now() + this.config.get('AUDIT_LOG_RETENTION_DAYS') * DAY_MS),
      });
    } catch (err) {
      this.logger.error({ err, type: entry.type }, 'Failed to write audit event');
    }
  }
}
