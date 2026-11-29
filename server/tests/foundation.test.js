import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';

import { validateEnv } from '../src/config/env.js';
import { getRedisClient, isRedisReady, closeRedis } from '../src/config/redis.js';
import { AppError, notFound, errorHandler } from '../src/middleware/errors.js';
import { validate } from '../src/middleware/validate.js';

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

test('validateEnv uses dev defaults safely and fails in production when secrets are missing', () => {
  const devEnv = validateEnv({ NODE_ENV: 'development', PORT: '5001' });
  assert.equal(devEnv.PORT, 5001);
  assert.equal(devEnv.NODE_ENV, 'development');
  assert.ok(devEnv.JWT_SECRET.length >= 16);
  assert.equal(devEnv.isProd, false);

  assert.throws(
    () => validateEnv({ NODE_ENV: 'production', PORT: '5001' }),
    /JWT_SECRET|MONGODB_URI/
  );

  assert.throws(
    () =>
      validateEnv({
        NODE_ENV: 'production',
        PORT: '5001',
        JWT_SECRET: 'replace_with_a_long_random_secret',
        MONGODB_URI: 'mongodb://localhost:27017/vyntra'
      }),
    /JWT_SECRET/
  );

  const prodEnv = validateEnv({
    NODE_ENV: 'production',
    PORT: '8080',
    JWT_SECRET: 'super_long_production_jwt_secret_key_2026_verified',
    MONGODB_URI: 'mongodb+srv://user:pass@cluster.example.net/vyntra',
    CLIENT_URL: 'https://vyntra.example.com'
  });
  assert.equal(prodEnv.PORT, 8080);
  assert.equal(prodEnv.isProd, true);
});

test('redis helper stays inactive when REDIS_URL is not configured', async () => {
  delete process.env.REDIS_URL;
  assert.equal(getRedisClient(), null);
  assert.equal(isRedisReady(), false);
  await closeRedis();
});

test('errorHandler returns standardized JSON error envelope while preserving top-level message', () => {
  const req = { method: 'GET', originalUrl: '/api/missing' };
  const res404 = mockRes();
  notFound(req, res404);
  assert.equal(res404.statusCode, 404);
  assert.equal(res404.body.error.code, 'NOT_FOUND');
  assert.match(res404.body.message, /Route not found/);
  assert.ok(res404.body.timestamp);

  const resApp = mockRes();
  errorHandler(new AppError(403, 'FORBIDDEN', 'Only channel owners can edit.'), {}, resApp, () => {});
  assert.equal(resApp.statusCode, 403);
  assert.equal(resApp.body.message, 'Only channel owners can edit.');
  assert.equal(resApp.body.error.code, 'FORBIDDEN');

  const resDup = mockRes();
  const dupErr = new Error('dup');
  dupErr.code = 11000;
  errorHandler(dupErr, {}, resDup, () => {});
  assert.equal(resDup.statusCode, 409);
  assert.equal(resDup.body.error.code, 'CONFLICT');
});

test('validate middleware parses valid body and returns VALIDATION_ERROR details on invalid input', () => {
  const schema = z.object({
    name: z.string().trim().min(2),
    age: z.number().int().positive()
  });

  const mw = validate({ body: schema });
  const reqOk = { body: { name: '  Ishan  ', age: 21 } };
  let nextErr = null;
  mw(reqOk, mockRes(), err => {
    nextErr = err || null;
  });
  assert.equal(nextErr, null);
  assert.equal(reqOk.body.name, 'Ishan');

  const reqBad = { body: { name: 'A', age: -5 } };
  let capturedErr = null;
  mw(reqBad, mockRes(), err => {
    capturedErr = err;
  });
  assert.ok(capturedErr);
  assert.equal(capturedErr.status, 400);
  assert.equal(capturedErr.code, 'VALIDATION_ERROR');
  assert.ok(Array.isArray(capturedErr.details) && capturedErr.details.length >= 2);
});
