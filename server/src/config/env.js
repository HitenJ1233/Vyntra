import dotenv from 'dotenv';
import { z } from 'zod';

if (process.env.NODE_ENV !== 'test') {
  dotenv.config();
}

const DEV_JWT_FALLBACK = 'vyntra_default_dev_secret_jwt_key_2026';

function isPlaceholderValue(val) {
  if (!val) return true;
  const trimmed = String(val).trim();
  return (
    !trimmed ||
    trimmed.includes('YOUR_USER') ||
    trimmed.includes('YOUR_PASSWORD') ||
    trimmed.includes('YOUR_CLUSTER') ||
    trimmed.startsWith('replace_with_') ||
    trimmed === DEV_JWT_FALLBACK
  );
}

const rawSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5001),
  CLIENT_URL: z.string().trim().min(1).default('http://localhost:5173'),
  MONGODB_URI: z.string().trim().optional().default(''),
  LOCAL_MONGO_PORT: z.coerce.number().int().min(1).max(65535).default(27017),
  JWT_SECRET: z.string().trim().optional().default(''),
  GOOGLE_CLIENT_ID: z.string().trim().optional().default(''),
  REDIS_URL: z.string().trim().optional().default(''),
  R2_ACCOUNT_ID: z.string().trim().optional().default(''),
  R2_ACCESS_KEY_ID: z.string().trim().optional().default(''),
  R2_SECRET_ACCESS_KEY: z.string().trim().optional().default(''),
  R2_BUCKET: z.string().trim().optional().default(''),
  R2_ENDPOINT: z.string().trim().optional().default(''),
  R2_PUBLIC_URL: z.string().trim().optional().default(''),
  R2_SIGNING_SECRET: z.string().trim().optional().default(''),
  B2_KEY_ID: z.string().trim().optional().default(''),
  B2_APPLICATION_KEY: z.string().trim().optional().default(''),
  B2_BUCKET: z.string().trim().optional().default(''),
  B2_BUCKET_ID: z.string().trim().optional().default(''),
  B2_ENDPOINT: z.string().trim().optional().default(''),
  B2_REGION: z.string().trim().optional().default(''),
  B2_PUBLIC_URL: z.string().trim().optional().default(''),
  B2_SIGNING_SECRET: z.string().trim().optional().default(''),
  TRANSCODE_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2)
});

/**
 * Validates runtime environment variables and enforces strict production checks.
 */
export function validateEnv(rawEnv = process.env) {
  const parsed = rawSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const summary = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${summary}`);
  }

  const data = parsed.data;
  const isProd = data.NODE_ENV === 'production';

  if (isProd) {
    const errors = [];
    if (isPlaceholderValue(data.JWT_SECRET) || data.JWT_SECRET.length < 16) {
      errors.push('JWT_SECRET must be at least 16 non-placeholder characters in production');
    }
    if (isPlaceholderValue(data.MONGODB_URI)) {
      errors.push('MONGODB_URI must be configured with a non-placeholder URI in production');
    }
    if (errors.length > 0) {
      throw new Error(`Production environment validation failed: ${errors.join('; ')}`);
    }
  }

  const jwtSecret = isPlaceholderValue(data.JWT_SECRET) ? DEV_JWT_FALLBACK : data.JWT_SECRET;
  if (!isProd && isPlaceholderValue(data.JWT_SECRET) && data.NODE_ENV !== 'test') {
    console.warn('[env] Using local development fallback for JWT_SECRET. Set a strong JWT_SECRET before production.');
  }

  return {
    ...data,
    JWT_SECRET: jwtSecret,
    isProd
  };
}

export const env = validateEnv();
