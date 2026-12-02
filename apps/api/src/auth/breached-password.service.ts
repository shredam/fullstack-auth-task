import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { AppConfigService } from '../config/app-config.service';

/**
 * Checks a password against Have I Been Pwned's Pwned Passwords with k-anonymity: only the first
 * 5 characters of the password's SHA-1 leave the server, and the match happens locally. Responses
 * are padded so their size reveals nothing either.
 *
 * Fails open: if the service is slow or down, sign-up is not blocked (a warning is logged).
 */
@Injectable()
export class BreachedPasswordService {
  private readonly logger = new Logger(BreachedPasswordService.name);

  constructor(private readonly config: AppConfigService) {}

  async isBreached(password: string): Promise<boolean> {
    if (!this.config.get('BREACHED_PASSWORD_CHECK')) return false;

    const sha1 = createHash('sha1').update(password).digest('hex').toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);
    const url = new URL(`/range/${prefix}`, this.config.get('BREACHED_PASSWORD_API_URL'));

    try {
      const res = await fetch(url, {
        headers: { 'Add-Padding': 'true', 'User-Agent': 'auth-api-breached-password-check' },
        signal: AbortSignal.timeout(this.config.get('BREACHED_PASSWORD_TIMEOUT_MS')),
      });
      if (!res.ok) throw new Error(`Unexpected status ${res.status}`);

      const body = await res.text();
      return body.split('\n').some((line) => {
        const [candidate, count] = line.trim().split(':');
        // Padding entries have a count of 0.
        return candidate === suffix && Number(count) > 0;
      });
    } catch (err) {
      this.logger.warn({ err }, 'Breached-password check unavailable, password allowed');
      return false;
    }
  }
}
