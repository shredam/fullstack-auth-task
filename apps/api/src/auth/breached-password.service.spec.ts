import { createHash } from 'node:crypto';
import { AppConfigService } from '../config/app-config.service';
import { BreachedPasswordService } from './breached-password.service';

const PASSWORD = 'P@ssw0rd';
const SHA1 = createHash('sha1').update(PASSWORD).digest('hex').toUpperCase();
const PREFIX = SHA1.slice(0, 5);
const SUFFIX = SHA1.slice(5);

function serviceWith(enabled = true) {
  const values: Record<string, unknown> = {
    BREACHED_PASSWORD_CHECK: enabled,
    BREACHED_PASSWORD_API_URL: 'https://pwned.test',
    BREACHED_PASSWORD_TIMEOUT_MS: 2000,
  };
  const config = { get: (key: string) => values[key] } as unknown as AppConfigService;
  return new BreachedPasswordService(config);
}

function mockRange(body: string, status = 200) {
  return jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body, { status }));
}

describe('BreachedPasswordService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('sends only the first 5 characters of the SHA-1, with padding requested', async () => {
    const fetchMock = mockRange('');
    await serviceWith().isBreached(PASSWORD);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`https://pwned.test/range/${PREFIX}`);
    expect(String(url)).not.toContain(SUFFIX);
    expect((init?.headers as Record<string, string>)['Add-Padding']).toBe('true');
  });

  it('reports a password whose hash suffix is listed', async () => {
    mockRange(`0018A45C4D1DEF81644B54AB7F969B88D65:3\r\n${SUFFIX}:52579\r\n`);
    await expect(serviceWith().isBreached(PASSWORD)).resolves.toBe(true);
  });

  it('ignores padding entries (count 0) and other suffixes', async () => {
    mockRange(`${SUFFIX}:0\r\n0018A45C4D1DEF81644B54AB7F969B88D65:3`);
    await expect(serviceWith().isBreached(PASSWORD)).resolves.toBe(false);
  });

  it('fails open on an error status', async () => {
    mockRange('', 503);
    await expect(serviceWith().isBreached(PASSWORD)).resolves.toBe(false);
  });

  it('fails open on a network failure or timeout', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    await expect(serviceWith().isBreached(PASSWORD)).resolves.toBe(false);
  });

  it('does nothing when disabled', async () => {
    const fetchMock = mockRange('');
    await expect(serviceWith(false).isBreached(PASSWORD)).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
