import { Model, Types } from 'mongoose';
import { AppConfigService } from '../config/app-config.service';
import { MetricsService } from '../metrics/metrics.service';
import { AuditEvent } from './audit-event.schema';
import { AuditService } from './audit.service';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('AuditService', () => {
  const model = { create: jest.fn() };
  const config = { get: jest.fn(() => 90) };
  const metrics = { recordAuthEvent: jest.fn() };
  const service = new AuditService(
    model as unknown as Model<AuditEvent>,
    config as unknown as AppConfigService,
    metrics as unknown as MetricsService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('stores the event with ObjectIds and an expiry from the retention setting', async () => {
    const userId = new Types.ObjectId().toString();
    const before = Date.now();

    await service.record({ type: 'signin.succeeded', userId, ip: '203.0.113.7' });

    const stored = model.create.mock.calls[0][0];
    expect(stored).toMatchObject({ type: 'signin.succeeded', ip: '203.0.113.7' });
    expect(stored.userId).toBeInstanceOf(Types.ObjectId);
    expect(stored.userId.toString()).toBe(userId);
    expect(stored.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 90 * DAY_MS);
    expect(config.get).toHaveBeenCalledWith('AUDIT_LOG_RETENTION_DAYS');
  });

  it('counts every event in the auth_events_total metric', async () => {
    await service.record({ type: 'signin.locked', email: 'a@example.com' });
    expect(metrics.recordAuthEvent).toHaveBeenCalledWith('signin.locked');
  });

  it('never throws, so a failed audit write cannot fail a sign-in', async () => {
    model.create.mockRejectedValue(new Error('db down'));
    await expect(
      service.record({ type: 'signin.failed', email: 'a@example.com' }),
    ).resolves.toBeUndefined();
  });
});
