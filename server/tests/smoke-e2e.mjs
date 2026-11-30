/**
 * 100 MB Multipart Upload + Transcode + Signed HLS Playback E2E Smoke Test.
 * Usage: node tests/smoke-e2e.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { buildSignedMediaUrl } from '../src/services/mediaDelivery.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(__dirname, '../uploads');
const TARGET_SIZE_BYTES = 100 * 1024 * 1024; // 100 MiB

async function runSmoke() {
  process.env.NODE_ENV = 'test';
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  const app = createApp();
  const server = await new Promise(resolve => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const tmpMp4 = path.join(os.tmpdir(), `vyntra-100mb-smoke-${Date.now()}.mp4`);
  let videoId = '';

  try {
    console.log('[smoke] Generating valid MP4 + padding to 100 MiB...');
    const gen = spawnSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'testsrc=duration=2:size=640x360:rate=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', tmpMp4
    ], { stdio: 'ignore' });
    assert.equal(gen.status, 0, 'ffmpeg failed to generate base mp4');

    const stat = await fs.stat(tmpMp4);
    const padBytes = Math.max(0, TARGET_SIZE_BYTES - stat.size);
    if (padBytes > 0) {
      const fh = await fs.open(tmpMp4, 'r+');
      await fh.truncate(TARGET_SIZE_BYTES);
      await fh.close();
    }

    const finalStat = await fs.stat(tmpMp4);
    assert.equal(finalStat.size, TARGET_SIZE_BYTES);
    console.log(`[smoke] Prepared ${Math.round(finalStat.size / (1024 * 1024))} MiB test video`);

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Smoke Tester', email: 'smoke100@vyntra.test', password: 'Password123!' })
    });
    const { token } = await regRes.json();

    const initRes = await fetch(`${baseUrl}/api/uploads/init`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        fileName: 'smoke-100mb.mp4',
        contentType: 'video/mp4',
        sizeBytes: finalStat.size,
        title: '100 MB E2E Smoke Test'
      })
    });
    assert.equal(initRes.status, 201);
    const init = await initRes.json();
    videoId = init.videoId;
    console.log(`[smoke] Initiated uploadId=${init.uploadId}, totalParts=${init.totalParts}`);

    const partNumbers = Array.from({ length: init.totalParts }, (_, i) => i + 1);
    const signRes = await fetch(`${baseUrl}/api/uploads/${init.uploadId}/parts/sign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ partNumbers })
    });
    assert.equal(signRes.status, 200);
    const { parts: signedParts } = await signRes.json();

    const fileBuf = await fs.readFile(tmpMp4);
    const uploadedParts = [];
    for (const p of signedParts) {
      const start = (p.partNumber - 1) * init.partSizeBytes;
      const end = Math.min(fileBuf.length, start + init.partSizeBytes);
      const chunk = fileBuf.subarray(start, end);
      const putUrl = p.url.startsWith('http') ? p.url : `${baseUrl}${p.url}`;
      const putRes = await fetch(putUrl, {
        method: 'PUT',
        headers: p.url.startsWith('http')
          ? {}
          : { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
        body: chunk
      });
      assert.equal(putRes.status, 200, `Part ${p.partNumber} upload failed`);
      uploadedParts.push({ partNumber: p.partNumber, etag: putRes.headers.get('etag') });
    }
    console.log(`[smoke] Uploaded all ${uploadedParts.length} parts`);

    const completeRes = await fetch(`${baseUrl}/api/uploads/${init.uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ parts: uploadedParts })
    });
    assert.equal(completeRes.status, 202);

    // Poll status until ready or failed
    let statusData;
    for (let i = 0; i < 60; i += 1) {
      const sRes = await fetch(`${baseUrl}/api/videos/${videoId}/status`);
      statusData = await sRes.json();
      if (statusData.status === 'ready' || statusData.status === 'failed') break;
      await new Promise(r => setTimeout(r, 500));
    }
    assert.equal(statusData?.status, 'ready', `Transcode failed: ${statusData?.error}`);
    console.log(`[smoke] Transcode ready: duration=${statusData.video.durationSec}s`);

    const signedMaster = buildSignedMediaUrl({ videoId, relativePath: 'master.m3u8' });
    const hlsRes = await fetch(`${baseUrl}${signedMaster}`);
    assert.equal(hlsRes.status, 200);
    const playlist = await hlsRes.text();
    assert.match(playlist, /#EXTM3U/);
    console.log('[smoke] Verified signed HLS playback manifest. 100 MB E2E smoke test PASSED!');
  } finally {
    await fs.rm(tmpMp4, { force: true }).catch(() => {});
    if (videoId) {
      await fs.rm(path.join(uploadsDir, 'raw', videoId), { recursive: true, force: true }).catch(() => {});
      await fs.rm(path.join(uploadsDir, 'hls', videoId), { recursive: true, force: true }).catch(() => {});
    }
    await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
    await mongod.stop();
  }
}

runSmoke().catch(err => {
  console.error('[smoke] FAILED:', err);
  process.exit(1);
});
