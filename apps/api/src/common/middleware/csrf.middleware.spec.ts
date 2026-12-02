import { ForbiddenException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { originCheck, requireJsonBody } from './csrf.middleware';

interface FakeRequest {
  method?: string;
  headers?: Record<string, string>;
  protocol?: string;
  is?: (type: string) => string | false | null;
}

function fakeRequest({ method = 'POST', headers = {}, protocol = 'http', is }: FakeRequest) {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  return {
    method,
    protocol,
    headers: lower,
    get: (name: string) => lower[name.toLowerCase()],
    is: is ?? (() => null),
  } as unknown as Request;
}

type Middleware = (req: Request, res: Response, next: NextFunction) => void;

/** Runs the middleware and returns the error it passed to next(), if any. */
function run(middleware: Middleware, req: Request): unknown {
  const next = jest.fn();
  middleware(req, {} as Response, next);
  expect(next).toHaveBeenCalledTimes(1);
  return next.mock.calls[0][0];
}

describe('originCheck', () => {
  const check = originCheck(['http://localhost:5173']);

  it.each(['GET', 'HEAD', 'OPTIONS'])('lets safe %s requests through from anywhere', (method) => {
    const req = fakeRequest({ method, headers: { Origin: 'https://evil.example' } });
    expect(run(check, req)).toBeUndefined();
  });

  it('allows an allow-listed origin', () => {
    const req = fakeRequest({ headers: { Origin: 'http://localhost:5173' } });
    expect(run(check, req)).toBeUndefined();
  });

  it('allows the API own origin (same origin through nginx, Swagger UI)', () => {
    const req = fakeRequest({
      headers: { Origin: 'https://app.example', Host: 'app.example' },
      protocol: 'https',
    });
    expect(run(check, req)).toBeUndefined();
  });

  it.each(['https://evil.example', 'null', 'http://localhost:5173.evil.example'])(
    'blocks a POST from origin %p',
    (origin) => {
      const req = fakeRequest({ headers: { Origin: origin, Host: 'localhost:3000' } });
      expect(run(check, req)).toBeInstanceOf(ForbiddenException);
    },
  );

  it('blocks a cross-site browser request that has no Origin header', () => {
    const req = fakeRequest({ headers: { 'Sec-Fetch-Site': 'cross-site' } });
    expect(run(check, req)).toBeInstanceOf(ForbiddenException);
  });

  it('lets non-browser clients (no Origin, no Sec-Fetch-Site) through', () => {
    expect(run(check, fakeRequest({}))).toBeUndefined();
  });
});

describe('requireJsonBody', () => {
  it('accepts a JSON body', () => {
    const req = fakeRequest({ headers: { 'Content-Length': '12' }, is: () => 'application/json' });
    expect(run(requireJsonBody, req)).toBeUndefined();
  });

  it.each([
    ['a form body', { 'Content-Length': '20' }],
    ['a chunked text body', { 'Transfer-Encoding': 'chunked' }],
  ])('rejects %s with 415', (_case, headers) => {
    const req = fakeRequest({ headers, is: () => false });
    expect(run(requireJsonBody, req)).toBeInstanceOf(UnsupportedMediaTypeException);
  });

  it.each([
    ['no body at all', {}],
    ['Content-Length: 0 (a body-less fetch POST)', { 'Content-Length': '0' }],
  ])('accepts a request with %s', (_case, headers) => {
    const req = fakeRequest({ headers, is: () => false });
    expect(run(requireJsonBody, req)).toBeUndefined();
  });
});
