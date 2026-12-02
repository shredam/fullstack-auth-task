import { expect, test } from '@playwright/test';

test.describe('operations', () => {
  test('liveness and readiness probes answer through nginx', async ({ request }) => {
    const live = await request.get('/api/health/live');
    expect(live.status()).toBe(200);

    const ready = await request.get('/api/health/ready');
    expect(ready.status()).toBe(200);
    expect((await ready.json()).info.mongodb.status).toBe('up');
  });

  test('nginx has its own healthcheck endpoint', async ({ request }) => {
    const res = await request.get('/nginx-health');
    expect(res.status()).toBe(200);
    expect(await res.text()).toBe('ok\n');
  });

  test('a client request id is echoed back for log correlation', async ({ request }) => {
    const res = await request.get('/api/health/live', {
      headers: { 'X-Request-Id': 'pw-trace-1' },
    });
    expect(res.headers()['x-request-id']).toBe('pw-trace-1');
  });
});
