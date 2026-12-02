import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AppConfigService } from '../config/app-config.service';
import { MongoThrottlerStorage } from '../rate-limit/mongo-throttler.storage';

/**
 * Per-account protection against password guessing spread over many IPs, which the per-IP rate
 * limit cannot see. After SIGNIN_LOCKOUT_MAX_FAILURES failed sign-ins for one email (from any IP)
 * within SIGNIN_LOCKOUT_MINUTES, sign-in for that email is refused for SIGNIN_LOCKOUT_MINUTES.
 *
 * Unknown emails are counted exactly like real ones, so a lockout reveals nothing about which
 * accounts exist. Only failures count, and a successful sign-in clears the counter.
 */
@Injectable()
export class SigninLockoutService {
  constructor(
    private readonly storage: MongoThrottlerStorage,
    private readonly config: AppConfigService,
  ) {}

  /** Seconds until the account can try again, or 0 when it is not locked. */
  lockedFor(email: string): Promise<number> {
    return this.storage.blockedFor(this.key(email));
  }

  async recordFailure(email: string): Promise<void> {
    const windowMs = this.config.get('SIGNIN_LOCKOUT_MINUTES') * 60_000;
    // The storage blocks once hits exceed the limit, so `max - 1` locks on the max-th failure.
    await this.storage.increment(
      this.key(email),
      windowMs,
      this.config.get('SIGNIN_LOCKOUT_MAX_FAILURES') - 1,
      windowMs,
    );
  }

  clear(email: string): Promise<void> {
    return this.storage.reset(this.key(email));
  }

  /** Hashed, so the rate-limit collection holds no email addresses. */
  private key(email: string): string {
    return `signin-failures:${createHash('sha256').update(email).digest('hex')}`;
  }
}
