import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import Video from '../src/models/Video.js';
import UploadSession from '../src/models/UploadSession.js';
import { resolveR2Endpoint, resolveStorageConfig, isR2Configured } from '../src/services/r2.js';
import {
  signPlaybackKey,
  verifyPlaybackKey,
  rewriteM3u8WithSignatures,
  getMediaCacheControl,
  getMediaContentType,
  buildSignedMediaUrl,
  buildPlaybackUrls
} from '../src/services/mediaDelivery.js';
import { probeVideo, selectRenditions, processTranscodeJob } from '../src/services/transcoder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(__dirname, '../uploads');

let mongod;
let server;
let baseUrl;
const createdVideoIds = [];

test.before(async () => {
  process.env.NODE_ENV = 'test';
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const app = createApp();
  await new Promise(resolve => {
    server = app.listen(0, () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  for (const id of createdVideoIds) {
    await fs.rm(path.join(uploadsDir, 'raw', String(id)), { recursive: true, force: true }).catch(() => {});
    await fs.rm(path.join(uploadsDir, 'hls', String(id)), { recursive: true, force: true }).catch(() => {});
  }
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

async function registerUser(email) {
  const res = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Creator B', email, password: 'Password123!' })
  });
  const data = await res.json();
  return { token: data.token, user: data.user };
}

test('Cloudflare R2 config resolution and signed media delivery helpers', () => {
  const endpoint = resolveR2Endpoint({ R2_ACCOUNT_ID: 'acc_123', R2_ENDPOINT: '' });
  assert.equal(endpoint, 'https://acc_123.r2.cloudflarestorage.com');

  assert.equal(isR2Configured({
    R2_ACCOUNT_ID: 'acc_123',
    R2_ACCESS_KEY_ID: 'key',
    R2_SECRET_ACCESS_KEY: 'secret',
    R2_BUCKET: 'vyntra-media'
  }), true);
  assert.equal(isR2Configured({ R2_ACCOUNT_ID: '', R2_ENDPOINT: '' }), false);

  const exp = Math.floor(Date.now() / 1000) + 300;
  const sig = signPlaybackKey('hls/vid1/master.m3u8', exp);
  assert.equal(verifyPlaybackKey('hls/vid1/master.m3u8', exp, sig), true);
  assert.equal(verifyPlaybackKey('hls/vid1/master.m3u8', exp, 'bad_sig'), false);
  assert.equal(verifyPlaybackKey('hls/vid1/master.m3u8', exp - 600, sig), false);

  const rewritten = rewriteM3u8WithSignatures({
    content: '#EXTM3U\n360p/index.m3u8\n',
    videoId: 'vid1'
  });
  assert.match(rewritten, /\/api\/media\/hls\/vid1\/360p\/index\.m3u8\?exp=\d+&sig=[a-f0-9]+/);

  assert.match(getMediaCacheControl('segment_001.ts'), /immutable/);
  assert.match(getMediaCacheControl('master.m3u8'), /must-revalidate/);
});

test('Backblaze B2 config resolution normalizes endpoint and infers region', () => {
  const resolved = resolveStorageConfig({
    B2_ENDPOINT: 's3.eu-central-003.backblazeb2.com',
    B2_BUCKET: 'Chechi',
    B2_KEY_ID: '003abc123',
    B2_APPLICATION_KEY: 'K003secret'
  });

  assert.equal(resolved.provider, 'b2');
  assert.equal(resolved.endpoint, 'https://s3.eu-central-003.backblazeb2.com');
  assert.equal(resolved.region, 'eu-central-003');
  assert.equal(resolved.bucket, 'Chechi');
  assert.equal(isR2Configured({
    B2_ENDPOINT: 's3.eu-central-003.backblazeb2.com',
    B2_BUCKET: 'Chechi',
    B2_KEY_ID: '003abc123',
    B2_APPLICATION_KEY: 'K003secret'
  }), true);
  assert.equal(isR2Configured({
    B2_ENDPOINT: 's3.eu-central-003.backblazeb2.com',
    B2_BUCKET: 'Chechi',
    B2_KEY_ID: '',
    B2_APPLICATION_KEY: ''
  }), false);
});

test('selectRenditions skips unneeded upscaling while keeping at least 360p', () => {
  assert.deepEqual(selectRenditions(360).map(r => r.name), ['360p']);
  assert.deepEqual(selectRenditions(480).map(r => r.name), ['360p', '480p']);
  assert.deepEqual(selectRenditions(1080).map(r => r.name), ['360p', '480p', '720p']);
  assert.deepEqual(selectRenditions(240).map(r => r.name), ['360p']);
});

test('Multipart upload lifecycle (init -> sign -> upload -> complete -> status -> retry) & abort', async () => {
  const { token } = await registerUser('memberb-owner@vyntra.test');
  const { token: otherToken } = await registerUser('memberb-other@vyntra.test');

  // Generate a small real MP4 using ffmpeg
  const tmpMp4 = path.join(os.tmpdir(), `vyntra-test-${Date.now()}.mp4`);
  const gen = spawnSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=640x360:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', tmpMp4
  ], { stdio: 'ignore' });
  assert.equal(gen.status, 0, 'ffmpeg must generate test mp4');

  const mp4Bytes = await fs.readFile(tmpMp4);
  await fs.rm(tmpMp4, { force: true });

  // 1. Init upload
  const initRes = await fetch(`${baseUrl}/api/uploads/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      fileName: 'clip.mp4',
      contentType: 'video/mp4',
      sizeBytes: mp4Bytes.length,
      title: 'R2 Multipart Clip',
      category: 'Technology',
      tags: 'r2, hls'
    })
  });
  assert.equal(initRes.status, 201);
  const initData = await initRes.json();
  createdVideoIds.push(initData.videoId);
  assert.ok(initData.uploadId.startsWith('upl_'));
  assert.equal(initData.totalParts, 1);

  // 2. Ownership check on sign
  const forbiddenSign = await fetch(`${baseUrl}/api/uploads/${initData.uploadId}/parts/sign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}` },
    body: JSON.stringify({ partNumbers: [1] })
  });
  assert.equal(forbiddenSign.status, 403);

  // 3. Sign part 1
  const signRes = await fetch(`${baseUrl}/api/uploads/${initData.uploadId}/parts/sign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ partNumbers: [1] })
  });
  assert.equal(signRes.status, 200);
  const signData = await signRes.json();
  assert.equal(signData.parts.length, 1);

  // 4. Upload part 1 to local fallback URL
  const putRes = await fetch(`${baseUrl}${signData.parts[0].url}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
    body: mp4Bytes
  });
  assert.equal(putRes.status, 200);
  const etag = putRes.headers.get('etag');
  assert.ok(etag);

  // 5. Complete upload
  const completeRes = await fetch(`${baseUrl}/api/uploads/${initData.uploadId}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ parts: [{ partNumber: 1, etag }] })
  });
  assert.equal(completeRes.status, 202);
  const completeData = await completeRes.json();
  assert.ok(completeData.jobId.includes(initData.videoId));

  // 6. Run transcode job directly and verify ffprobe + HLS output
  const session = await UploadSession.findOne({ uploadId: initData.uploadId });
  assert.equal(session.status, 'completed');

  const probe = await probeVideo(path.resolve(uploadsDir, session.storageKey));
  assert.equal(probe.height, 360);
  assert.ok(probe.durationSec >= 1);

  const transcodeResult = await processTranscodeJob({
    videoId: initData.videoId,
    storageKey: session.storageKey
  });
  assert.ok(transcodeResult.hlsMasterUrl.includes(initData.videoId));

  // 7. Verify enriched status endpoint
  const statusRes = await fetch(`${baseUrl}/api/videos/${initData.videoId}/status`);
  assert.equal(statusRes.status, 200);
  const statusData = await statusRes.json();
  assert.equal(statusData.status, 'ready');
  assert.equal(statusData.stage, 'ready');
  assert.equal(statusData.progress, 100);
  assert.equal(statusData.video.renditions.length, 1);

  // 8. Verify signed HLS media proxy endpoint
  const signedMaster = buildSignedMediaUrl({ videoId: initData.videoId, relativePath: 'master.m3u8' });
  const hlsRes = await fetch(`${baseUrl}${signedMaster}`);
  assert.equal(hlsRes.status, 200);
  const hlsBody = await hlsRes.text();
  assert.match(hlsBody, /#EXTM3U/);
  assert.match(hlsBody, /sig=/);

  const badHlsRes = await fetch(`${baseUrl}/api/media/hls/${initData.videoId}/master.m3u8?exp=9999999999&sig=invalid`);
  assert.equal(badHlsRes.status, 403);

  // 9. Verify retry endpoint on failed video
  await Video.findByIdAndUpdate(initData.videoId, { status: 'failed', processingStage: 'failed' });
  const retryRes = await fetch(`${baseUrl}/api/videos/${initData.videoId}/retry`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(retryRes.status, 202);
  const retryData = await retryRes.json();
  assert.equal(retryData.status, 'queued');

  // 10. Verify abort upload cleans up session
  const abortInit = await fetch(`${baseUrl}/api/uploads/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      fileName: 'cancel.mp4',
      contentType: 'video/mp4',
      sizeBytes: 1024,
      title: 'Aborted Video'
    })
  });
  const abortData = await abortInit.json();
  const delRes = await fetch(`${baseUrl}/api/uploads/${abortData.uploadId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(delRes.status, 200);
  const abortedSession = await UploadSession.findOne({ uploadId: abortData.uploadId });
  assert.equal(abortedSession.status, 'aborted');
});

test('Custom video thumbnail upload, validation, replacement, and transcode preservation', async () => {
  const { token: ownerToken } = await registerUser('thumb-owner@vyntra.test');
  const { token: otherToken } = await registerUser('thumb-other@vyntra.test');

  const tmpMp4 = path.join(os.tmpdir(), `vyntra-thumb-test-${Date.now()}.mp4`);
  const gen = spawnSync('ffmpeg', [
    '-y', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=640x360:rate=24',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', tmpMp4
  ], { stdio: 'ignore' });
  assert.equal(gen.status, 0, 'ffmpeg must generate test mp4');
  const mp4Bytes = await fs.readFile(tmpMp4);
  await fs.rm(tmpMp4, { force: true });

  // Generate real 1x1 PNG bytes
  const pngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=',
    'base64'
  );
  // Real JPEG SOI/EOI minimal payload for replacement check
  const jpgBytes = Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
    'base64'
  );

  // Create upload session & upload video source
  const initRes = await fetch(`${baseUrl}/api/uploads/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({
      fileName: 'thumb-clip.mp4',
      contentType: 'video/mp4',
      sizeBytes: mp4Bytes.length,
      title: 'Custom Thumb Clip'
    })
  });
  assert.equal(initRes.status, 201);
  const initData = await initRes.json();
  createdVideoIds.push(initData.videoId);

  const signRes = await fetch(`${baseUrl}/api/uploads/${initData.uploadId}/parts/sign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ partNumbers: [1] })
  });
  const signData = await signRes.json();
  const putRes = await fetch(`${baseUrl}${signData.parts[0].url}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/octet-stream' },
    body: mp4Bytes
  });
  const etag = putRes.headers.get('etag');

  // Unauthenticated request rejected
  const unauthForm = new FormData();
  unauthForm.append('thumbnail', new Blob([pngBytes], { type: 'image/png' }), 'cover.png');
  const unauthRes = await fetch(`${baseUrl}/api/videos/${initData.videoId}/thumbnail`, {
    method: 'POST',
    body: unauthForm
  });
  assert.equal(unauthRes.status, 401);

  // Non-owner rejected
  const otherForm = new FormData();
  otherForm.append('thumbnail', new Blob([pngBytes], { type: 'image/png' }), 'cover.png');
  const forbiddenRes = await fetch(`${baseUrl}/api/videos/${initData.videoId}/thumbnail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${otherToken}` },
    body: otherForm
  });
  assert.equal(forbiddenRes.status, 403);

  // Invalid MIME type rejected
  const badForm = new FormData();
  badForm.append('thumbnail', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
  const badTypeRes = await fetch(`${baseUrl}/api/videos/${initData.videoId}/thumbnail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: badForm
  });
  assert.equal(badTypeRes.status, 400);

  // Upload custom PNG thumbnail BEFORE transcode completes
  const pngForm = new FormData();
  pngForm.append('thumbnail', new Blob([pngBytes], { type: 'image/png' }), 'snap.png');
  const thumbRes = await fetch(`${baseUrl}/api/videos/${initData.videoId}/thumbnail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: pngForm
  });
  assert.equal(thumbRes.status, 200);
  const thumbData = await thumbRes.json();
  assert.match(thumbData.thumbnailUrl, new RegExp(`/uploads/hls/${initData.videoId}/thumbnail-\\d+\\.png$`));
  const firstThumbKey = thumbData.video.thumbnailKey;
  assert.match(firstThumbKey, /^thumbnail-\d+\.png$/);

  // Verify file actually exists and is served
  const firstFetch = await fetch(`${baseUrl}${thumbData.thumbnailUrl}`);
  assert.equal(firstFetch.status, 200);

  // Complete upload and run transcoding — must preserve custom thumbnail instead of overwriting with auto frame
  const completeRes = await fetch(`${baseUrl}/api/uploads/${initData.uploadId}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ parts: [{ partNumber: 1, etag }] })
  });
  assert.equal(completeRes.status, 202);

  const session = await UploadSession.findOne({ uploadId: initData.uploadId });
  const transcodeResult = await processTranscodeJob({
    videoId: initData.videoId,
    storageKey: session.storageKey
  });
  assert.equal(transcodeResult.thumbnailUrl, thumbData.thumbnailUrl);

  const detailRes = await fetch(`${baseUrl}/api/videos/${initData.videoId}`);
  assert.equal(detailRes.status, 200);
  const detailData = await detailRes.json();
  assert.equal(detailData.video.thumbnailUrl, thumbData.thumbnailUrl);

  // Replace thumbnail in Studio with a new JPG and verify old custom file is cleaned up
  await new Promise(r => setTimeout(r, 15));
  const jpgForm = new FormData();
  jpgForm.append('thumbnail', new Blob([jpgBytes], { type: 'image/jpeg' }), 'manual.jpg');
  const replaceRes = await fetch(`${baseUrl}/api/videos/${initData.videoId}/thumbnail`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ownerToken}` },
    body: jpgForm
  });
  assert.equal(replaceRes.status, 200);
  const replaceData = await replaceRes.json();
  assert.notEqual(replaceData.thumbnailUrl, thumbData.thumbnailUrl);
  assert.match(replaceData.thumbnailUrl, /\.jpg$/);

  const oldThumbPath = path.join(uploadsDir, 'hls', String(initData.videoId), firstThumbKey);
  await assert.rejects(() => fs.stat(oldThumbPath), /ENOENT/);

  // Verify buildPlaybackUrls & webp content type helper support custom thumbnailKey
  const customUrls = buildPlaybackUrls({ videoId: 'vid99', thumbnailKey: 'thumbnail-123.webp' });
  assert.equal(customUrls.thumbnailUrl, '/uploads/hls/vid99/thumbnail-123.webp');
  assert.equal(getMediaContentType('thumbnail-123.webp'), 'image/webp');
});

test('Video details update (PATCH /api/videos/:id) validates ownership, input, and persists edits', async () => {
  const { token: ownerToken } = await registerUser('edit-owner@vyntra.test');
  const { token: otherToken } = await registerUser('edit-other@vyntra.test');

  const initRes = await fetch(`${baseUrl}/api/uploads/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({
      fileName: 'edit-clip.mp4',
      contentType: 'video/mp4',
      sizeBytes: 2048,
      title: 'Original Title',
      description: 'Old description',
      category: 'Other',
      tags: 'old'
    })
  });
  assert.equal(initRes.status, 201);
  const { videoId } = await initRes.json();
  createdVideoIds.push(videoId);

  // Unauthenticated rejected
  const unauthRes = await fetch(`${baseUrl}/api/videos/${videoId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Updated Title' })
  });
  assert.equal(unauthRes.status, 401);

  // Non-owner rejected
  const otherRes = await fetch(`${baseUrl}/api/videos/${videoId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}` },
    body: JSON.stringify({ title: 'Hijacked Title' })
  });
  assert.equal(otherRes.status, 403);

  // Blank title rejected
  const badRes = await fetch(`${baseUrl}/api/videos/${videoId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({ title: '   ' })
  });
  assert.equal(badRes.status, 400);

  // Valid update succeeds
  const patchRes = await fetch(`${baseUrl}/api/videos/${videoId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
    body: JSON.stringify({
      title: 'Updated Cinema Title',
      description: 'New detailed summary',
      category: 'Technology',
      tags: 'hls, react, vyntra'
    })
  });
  assert.equal(patchRes.status, 200);
  const patchData = await patchRes.json();
  assert.equal(patchData.video.title, 'Updated Cinema Title');
  assert.equal(patchData.video.description, 'New detailed summary');
  assert.equal(patchData.video.category, 'Technology');
  assert.deepEqual(patchData.video.tags, ['hls', 'react', 'vyntra']);

  // Persisted on /videos/mine and /videos/:id
  const mineRes = await fetch(`${baseUrl}/api/videos/mine`, {
    headers: { Authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(mineRes.status, 200);
  const mineData = await mineRes.json();
  const edited = mineData.videos.find(v => String(v._id) === String(videoId));
  assert.equal(edited.title, 'Updated Cinema Title');
  assert.equal(edited.category, 'Technology');
});
