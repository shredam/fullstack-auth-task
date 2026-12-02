import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { MetricsService } from '../src/metrics/metrics.service';
import { createTestApp } from './utils';

describe('Metrics (e2e)', () => {
  let app: NestExpressApplication;
  let metrics: MetricsService;

  beforeAll(async () => {
    app = await createTestApp();
    metrics = app.get(MetricsService);
  });

  afterAll(async () => {
    await app.close();
  });

  const scrape = () => metrics.registry.metrics();

  it('counts requests by route template and status, never by raw URL', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/signin')
      .send({ email: 'nobody@example.com', password: 'Wrong-passw0rd!' })
      .expect(401);
    await request(app.getHttpServer()).get('/api/does-not-exist/abc123').expect(404);

    const text = await scrape();
    expect(text).toMatch(
      /http_requests_total\{method="POST",route="\/api\/auth\/signin",status="401"\} 1/,
    );
    // Unknown URLs land on Nest's catch-all route template, so they add no new label values.
    expect(text).toMatch(/http_requests_total\{method="GET",route="[^"]+",status="404"\} 1/);
    expect(text).not.toContain('abc123');
    expect(text).not.toContain('does-not-exist');
    expect(text).toMatch(/http_request_duration_seconds_bucket\{.*route="\/api\/auth\/signin"/);
  });

  it('counts requests rejected by middleware before any route (CSRF check)', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/signin')
      .set('Origin', 'https://evil.example')
      .send({ email: 'a@example.com', password: 'x' })
      .expect(403);

    expect(await scrape()).toMatch(
      /http_requests_total\{method="POST",route="unmatched",status="403"\}/,
    );
  });

  it('counts security events from the audit log', async () => {
    expect(await scrape()).toMatch(/auth_events_total\{type="signin\.failed"\} [1-9]/);
  });

  it('serves the metrics on their own port only, at GET /metrics', async () => {
    const port = await metrics.listen(0);
    const base = `http://127.0.0.1:${port}`;

    const res = await fetch(`${base}/metrics`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    const body = await res.text();
    expect(body).toContain('http_requests_total');
    // Process metrics start with the scrape endpoint.
    expect(body).toContain('process_cpu_user_seconds_total');

    expect((await fetch(`${base}/`)).status).toBe(404);
    expect((await fetch(`${base}/metrics`, { method: 'POST' })).status).toBe(404);

    // Never through the public API.
    await request(app.getHttpServer()).get('/api/metrics').expect(404);
  });
});
