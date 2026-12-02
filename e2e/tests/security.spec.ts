import { expect, test } from '@playwright/test';
import { PASSWORD, signUp, uniqueEmail } from './helpers';

test.describe('security', () => {
  test('session cookies are httpOnly, SameSite=Lax and scoped', async ({ page, context }) => {
    await signUp(page);
    const cookies = await context.cookies();
    const access = cookies.find((c) => c.name === 'access_token');
    const refresh = cookies.find((c) => c.name === 'refresh_token');

    expect(access).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(refresh).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/api/auth' });
    // Not readable from JavaScript.
    expect(await page.evaluate(() => document.cookie)).toBe('');
  });

  test('pages are served with security headers', async ({ request }) => {
    for (const path of ['/', '/signin']) {
      const res = await request.get(path);
      const headers = res.headers();
      expect(headers['content-security-policy']).toContain("default-src 'self'");
      expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(headers['x-frame-options']).toBe('DENY');
      expect(headers['x-content-type-options']).toBe('nosniff');
      expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
      expect(headers['server']).toBe('nginx');
    }
  });

  test('a sign-in form posted from another site does not sign the browser in (login CSRF)', async ({
    page,
    context,
    baseURL,
  }) => {
    // The attacker's account.
    const attacker = await context.browser()!.newContext();
    const attackerPage = await attacker.newPage();
    const { email } = await signUp(attackerPage, uniqueEmail('attacker'));
    await attacker.close();

    // A page on another origin that auto-submits a hidden form to the app.
    await page.route('https://evil.example/', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<form id="f" method="POST" action="${baseURL}/api/auth/signin">
                 <input name="email" value="${email}"><input name="password" value="${PASSWORD}">
               </form><script>document.getElementById('f').submit()</script>`,
      }),
    );

    const response = page.waitForResponse((res) => res.url().endsWith('/api/auth/signin'));
    await page.goto('https://evil.example/');
    expect([403, 415]).toContain((await response).status());

    expect(await context.cookies()).toHaveLength(0);
  });

  test('fetch from another origin cannot read API responses or use the session', async ({
    page,
    baseURL,
  }) => {
    await signUp(page);
    await page.route('https://evil.example/', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p>evil</p>' }),
    );
    await page.goto('https://evil.example/');

    const outcome = await page.evaluate(async (apiBase) => {
      try {
        const res = await fetch(`${apiBase}/api/users/me`, { credentials: 'include' });
        return `read ${res.status}`;
      } catch {
        return 'blocked';
      }
    }, baseURL);
    expect(outcome).toBe('blocked');
  });
});
