import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import { collectDefaultMetrics, Counter, Histogram, Registry } from '@prometheus-io/client';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** Label for requests that matched no route, so unknown URLs cannot explode label cardinality. */
const UNMATCHED_ROUTE = 'unmatched';

/**
 * Prometheus metrics: HTTP traffic (by route template, never the raw URL), security events
 * (mirrors the audit log) and, once the scrape endpoint is started, Node.js process metrics.
 *
 * Scraped from a separate port (see `listen`), never through the public API.
 */
@Injectable()
export class MetricsService implements OnApplicationShutdown {
  readonly registry = new Registry();
  private server?: Server;

  private readonly httpRequests = new Counter({
    name: 'http_requests_total',
    help: 'HTTP requests handled by the API',
    labelNames: ['method', 'route', 'status'] as const,
    registers: [this.registry],
  });

  private readonly httpDuration = new Histogram({
    name: 'http_request_duration_seconds',
    help: 'Time to handle an HTTP request, in seconds',
    labelNames: ['method', 'route', 'status'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    registers: [this.registry],
  });

  private readonly authEvents = new Counter({
    name: 'auth_events_total',
    help: 'Security events (sign-ins, failures, lockouts, token reuse...) by type',
    labelNames: ['type'] as const,
    registers: [this.registry],
  });

  /** Express middleware timing every request. Register it first so rejected requests count too. */
  httpMiddleware(): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
      const stopTimer = this.httpDuration.startTimer();
      res.once('finish', () => {
        const labels = { method: req.method, route: routeOf(req), status: String(res.statusCode) };
        this.httpRequests.inc(labels);
        stopTimer(labels);
      });
      next();
    };
  }

  recordAuthEvent(type: string): void {
    this.authEvents.inc({ type });
  }

  /**
   * Serves GET /metrics on its own port and starts collecting process metrics (CPU, memory,
   * event loop lag, GC). Only main.ts calls this, so test apps open no port and no timers.
   * Resolves with the bound port (useful with port 0).
   */
  async listen(port: number): Promise<number> {
    collectDefaultMetrics({ register: this.registry });

    const server = createServer((req, res) => {
      if (req.method !== 'GET' || req.url?.split('?')[0] !== '/metrics') {
        res.writeHead(404).end();
        return;
      }
      this.registry.metrics().then(
        (body) => res.writeHead(200, { 'Content-Type': this.registry.contentType }).end(body),
        () => res.writeHead(500).end(),
      );
    });
    this.server = server;

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, () => resolve());
    });
    return (server.address() as AddressInfo).port;
  }

  async onApplicationShutdown(): Promise<void> {
    const server = this.server;
    if (!server) return;
    this.server = undefined;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** The matched route template (e.g. "/api/auth/signin"), or "unmatched". */
function routeOf(req: Request): string {
  const path: unknown = (req.route as { path?: unknown } | undefined)?.path;
  return typeof path === 'string' ? `${req.baseUrl}${path}` : UNMATCHED_ROUTE;
}
