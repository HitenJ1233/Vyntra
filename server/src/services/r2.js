import fs from 'node:fs';
import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import {
  S3Client,
  CreateMultipartUploadCommand,
  UploadPartCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
  GetObjectCommand,
  PutObjectCommand,
  ListObjectsV2Command,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  HeadBucketCommand
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';

let cachedClient = null;
let cachedClientKey = '';

function normalizeEndpoint(rawEndpoint) {
  const trimmed = String(rawEndpoint || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function inferB2Region(endpoint) {
  const match = String(endpoint || '').match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i);
  return match ? match[1] : '';
}

/**
 * Resolves the active S3-compatible object storage configuration.
 * Prefers Backblaze B2 (`B2_*`) when configured and falls back to Cloudflare R2 (`R2_*`).
 */
export function resolveStorageConfig(config = env) {
  const hasB2Fields = Boolean(
    config.B2_ENDPOINT ||
    config.B2_BUCKET ||
    config.B2_KEY_ID ||
    config.B2_APPLICATION_KEY
  );

  if (hasB2Fields) {
    const endpoint = normalizeEndpoint(config.B2_ENDPOINT);
    const region = String(config.B2_REGION || '').trim() || inferB2Region(endpoint) || 'us-west-004';
    return {
      provider: 'b2',
      endpoint,
      region,
      bucket: String(config.B2_BUCKET || '').trim(),
      accessKeyId: String(config.B2_KEY_ID || '').trim(),
      secretAccessKey: String(config.B2_APPLICATION_KEY || '').trim()
    };
  }

  const endpoint = config.R2_ENDPOINT
    ? normalizeEndpoint(config.R2_ENDPOINT)
    : config.R2_ACCOUNT_ID
      ? `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
      : '';

  return {
    provider: 'r2',
    endpoint,
    region: inferB2Region(endpoint) || 'auto',
    bucket: String(config.R2_BUCKET || '').trim(),
    accessKeyId: String(config.R2_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: String(config.R2_SECRET_ACCESS_KEY || '').trim()
  };
}

/**
 * Resolves the S3-compatible endpoint from env config (Backblaze B2 or Cloudflare R2).
 */
export function resolveR2Endpoint(config = env) {
  return resolveStorageConfig(config).endpoint;
}

/**
 * Returns true when S3-compatible object storage (Backblaze B2 or Cloudflare R2) is configured.
 */
export function isR2Configured(config = env) {
  const resolved = resolveStorageConfig(config);
  return Boolean(
    resolved.endpoint &&
    resolved.accessKeyId &&
    resolved.secretAccessKey &&
    resolved.bucket
  );
}

/**
 * Returns a singleton S3Client configured for Backblaze B2 or Cloudflare R2.
 */
export function getR2Client(config = env) {
  if (!isR2Configured(config)) {
    throw new Error(
      'Object storage is not configured. Set Backblaze B2 (B2_ENDPOINT, B2_BUCKET, B2_KEY_ID, B2_APPLICATION_KEY) or Cloudflare R2 credentials.'
    );
  }
  const resolved = resolveStorageConfig(config);
  const clientKey = `${resolved.provider}|${resolved.endpoint}|${resolved.region}|${resolved.accessKeyId}`;
  if (cachedClient && cachedClientKey === clientKey) {
    return cachedClient;
  }
  cachedClientKey = clientKey;
  cachedClient = new S3Client({
    region: resolved.region,
    endpoint: resolved.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: resolved.accessKeyId,
      secretAccessKey: resolved.secretAccessKey
    }
  });
  return cachedClient;
}

function getActiveBucket(config = env) {
  return resolveStorageConfig(config).bucket;
}

export async function checkStorageHealth(config = env) {
  if (!isR2Configured(config)) {
    return { provider: 'local', configured: false, status: 'local_fallback' };
  }
  const resolved = resolveStorageConfig(config);
  try {
    const client = getR2Client(config);
    await client.send(new HeadBucketCommand({ Bucket: resolved.bucket }));
    return {
      provider: resolved.provider,
      configured: true,
      bucket: resolved.bucket,
      region: resolved.region,
      status: 'connected'
    };
  } catch (err) {
    return {
      provider: resolved.provider,
      configured: true,
      bucket: resolved.bucket,
      region: resolved.region,
      status: 'error',
      error: err.message
    };
  }
}

export async function createMultipartUpload({ key, contentType }) {
  const client = getR2Client();
  const res = await client.send(new CreateMultipartUploadCommand({
    Bucket: getActiveBucket(),
    Key: key,
    ContentType: contentType
  }));
  return { uploadId: res.UploadId, key: res.Key || key };
}

export async function signUploadPart({ key, uploadId, partNumber, expiresIn = 900 }) {
  const client = getR2Client();
  const cmd = new UploadPartCommand({
    Bucket: getActiveBucket(),
    Key: key,
    UploadId: uploadId,
    PartNumber: partNumber
  });
  return getSignedUrl(client, cmd, { expiresIn });
}

export async function completeMultipartUpload({ key, uploadId, parts }) {
  const client = getR2Client();
  const sorted = [...parts]
    .sort((a, b) => a.partNumber - b.partNumber)
    .map(p => ({ PartNumber: p.partNumber, ETag: p.etag }));

  return client.send(new CompleteMultipartUploadCommand({
    Bucket: getActiveBucket(),
    Key: key,
    UploadId: uploadId,
    MultipartUpload: { Parts: sorted }
  }));
}

export async function abortMultipartUpload({ key, uploadId }) {
  const client = getR2Client();
  return client.send(new AbortMultipartUploadCommand({
    Bucket: getActiveBucket(),
    Key: key,
    UploadId: uploadId
  }));
}

export async function uploadFileToR2({ key, filePath, contentType, cacheControl }) {
  const client = getR2Client();
  const stream = fs.createReadStream(filePath);
  return client.send(new PutObjectCommand({
    Bucket: getActiveBucket(),
    Key: key,
    Body: stream,
    ContentType: contentType,
    ...(cacheControl ? { CacheControl: cacheControl } : {})
  }));
}

export async function uploadBufferToR2({ key, buffer, contentType, cacheControl }) {
  const client = getR2Client();
  return client.send(new PutObjectCommand({
    Bucket: getActiveBucket(),
    Key: key,
    Body: buffer,
    ContentLength: buffer.length,
    ContentType: contentType,
    ...(cacheControl ? { CacheControl: cacheControl } : {})
  }));
}

export async function deleteR2Object({ key }) {
  const client = getR2Client();
  return client.send(new DeleteObjectCommand({
    Bucket: getActiveBucket(),
    Key: key
  }));
}

export async function downloadR2ToFile({ key, destinationPath }) {
  const client = getR2Client();
  const res = await client.send(new GetObjectCommand({
    Bucket: getActiveBucket(),
    Key: key
  }));
  await pipeline(res.Body, createWriteStream(destinationPath));
  return destinationPath;
}

export async function getR2Object({ key }) {
  const client = getR2Client();
  return client.send(new GetObjectCommand({
    Bucket: getActiveBucket(),
    Key: key
  }));
}

export async function signR2ReadUrl({ key, expiresIn = 3600 }) {
  const client = getR2Client();
  return getSignedUrl(client, new GetObjectCommand({
    Bucket: getActiveBucket(),
    Key: key
  }), { expiresIn });
}

export async function deleteR2Prefix({ prefix }) {
  const client = getR2Client();
  let continuationToken;
  do {
    const listed = await client.send(new ListObjectsV2Command({
      Bucket: getActiveBucket(),
      Prefix: prefix,
      ContinuationToken: continuationToken
    }));
    const objects = (listed.Contents || []).map(item => ({ Key: item.Key }));
    if (objects.length > 0) {
      await client.send(new DeleteObjectsCommand({
        Bucket: getActiveBucket(),
        Delete: { Objects: objects, Quiet: true }
      }));
    }
    continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (continuationToken);
}
