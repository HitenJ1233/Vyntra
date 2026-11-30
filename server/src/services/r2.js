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
  DeleteObjectsCommand
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';

let cachedClient = null;
let cachedEndpoint = '';

/**
 * Resolves the Cloudflare R2 S3-compatible endpoint from env config.
 */
export function resolveR2Endpoint(config = env) {
  if (config.R2_ENDPOINT) return config.R2_ENDPOINT.replace(/\/+$/, '');
  if (config.R2_ACCOUNT_ID) return `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  return '';
}

/**
 * Returns true when Cloudflare R2 credentials and bucket are configured.
 */
export function isR2Configured(config = env) {
  return Boolean(
    resolveR2Endpoint(config) &&
    config.R2_ACCESS_KEY_ID &&
    config.R2_SECRET_ACCESS_KEY &&
    config.R2_BUCKET
  );
}

/**
 * Returns a singleton S3Client configured for Cloudflare R2.
 */
export function getR2Client(config = env) {
  if (!isR2Configured(config)) {
    throw new Error('Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET.');
  }
  const endpoint = resolveR2Endpoint(config);
  if (cachedClient && cachedEndpoint === endpoint) {
    return cachedClient;
  }
  cachedEndpoint = endpoint;
  cachedClient = new S3Client({
    region: 'auto',
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.R2_ACCESS_KEY_ID,
      secretAccessKey: config.R2_SECRET_ACCESS_KEY
    }
  });
  return cachedClient;
}

export async function createMultipartUpload({ key, contentType }) {
  const client = getR2Client();
  const res = await client.send(new CreateMultipartUploadCommand({
    Bucket: env.R2_BUCKET,
    Key: key,
    ContentType: contentType
  }));
  return { uploadId: res.UploadId, key: res.Key || key };
}

export async function signUploadPart({ key, uploadId, partNumber, expiresIn = 900 }) {
  const client = getR2Client();
  const cmd = new UploadPartCommand({
    Bucket: env.R2_BUCKET,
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
    Bucket: env.R2_BUCKET,
    Key: key,
    UploadId: uploadId,
    MultipartUpload: { Parts: sorted }
  }));
}

export async function abortMultipartUpload({ key, uploadId }) {
  const client = getR2Client();
  return client.send(new AbortMultipartUploadCommand({
    Bucket: env.R2_BUCKET,
    Key: key,
    UploadId: uploadId
  }));
}

export async function uploadFileToR2({ key, filePath, contentType, cacheControl }) {
  const client = getR2Client();
  const stream = fs.createReadStream(filePath);
  return client.send(new PutObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: key,
    Body: stream,
    ContentType: contentType,
    ...(cacheControl ? { CacheControl: cacheControl } : {})
  }));
}

export async function downloadR2ToFile({ key, destinationPath }) {
  const client = getR2Client();
  const res = await client.send(new GetObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: key
  }));
  await pipeline(res.Body, createWriteStream(destinationPath));
  return destinationPath;
}

export async function getR2Object({ key }) {
  const client = getR2Client();
  return client.send(new GetObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: key
  }));
}

export async function signR2ReadUrl({ key, expiresIn = 3600 }) {
  const client = getR2Client();
  return getSignedUrl(client, new GetObjectCommand({
    Bucket: env.R2_BUCKET,
    Key: key
  }), { expiresIn });
}

export async function deleteR2Prefix({ prefix }) {
  const client = getR2Client();
  let continuationToken;
  do {
    const listed = await client.send(new ListObjectsV2Command({
      Bucket: env.R2_BUCKET,
      Prefix: prefix,
      ContinuationToken: continuationToken
    }));
    const objects = (listed.Contents || []).map(item => ({ Key: item.Key }));
    if (objects.length > 0) {
      await client.send(new DeleteObjectsCommand({
        Bucket: env.R2_BUCKET,
        Delete: { Objects: objects, Quiet: true }
      }));
    }
    continuationToken = listed.IsTruncated ? listed.NextContinuationToken : undefined;
  } while (continuationToken);
}
