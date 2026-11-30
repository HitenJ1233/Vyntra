import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import { createApp } from '../src/app.js';
import User from '../src/models/User.js';
import Channel from '../src/models/Channel.js';
import Video from '../src/models/Video.js';
import Like from '../src/models/Like.js';
import Comment from '../src/models/Comment.js';
import Playlist from '../src/models/Playlist.js';
import WatchHistory from '../src/models/WatchHistory.js';
import WatchEvent from '../src/models/WatchEvent.js';
import VideoMetrics from '../src/models/VideoMetrics.js';
import {
  flushBufferedMetrics,
  resetMetricsBufferForTests
} from '../src/workers/metricsFlushJob.js';

let mongod;
let server;
let baseUrl;

async function apiFetch(pathName, { method = 'GET', token, body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  let payload = body;
  if (body && typeof body !== 'string') {
    reqHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${pathName}`, { method, headers: reqHeaders, body: payload });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function registerUser(name, email) {
  const res = await apiFetch('/auth/register', {
    method: 'POST',
    body: { name, email, password: 'password123' }
  });
  assert.equal(res.status, 201);
  return res.data;
}

test.before(async () => {
  process.env.NODE_ENV = 'test';
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const app = createApp();
  await new Promise(resolve => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}/api`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test.beforeEach(async () => {
  resetMetricsBufferForTests();
  await Promise.all([
    User.deleteMany({}),
    Channel.deleteMany({}),
    Video.deleteMany({}),
    Like.deleteMany({}),
    Comment.deleteMany({}),
    Playlist.deleteMany({}),
    WatchHistory.deleteMany({}),
    WatchEvent.deleteMany({}),
    VideoMetrics.deleteMany({})
  ]);
});

test('catalog cursor pagination, trending scoring, channel videos, and related videos', async () => {
  const creator = await registerUser('Alice Creator', 'alice@vyntra.io');
  const now = Date.now();

  const created = await Video.insertMany([
    {
      owner: creator.user.id,
      title: 'Alpha Tech Deep Dive',
      category: 'Technology',
      tags: ['react', 'vite'],
      videoUrl: '/uploads/a.mp4',
      viewCount: 100,
      durationSec: 120,
      status: 'ready',
      publishedAt: new Date(now - 30000)
    },
    {
      owner: creator.user.id,
      title: 'Beta Tech Patterns',
      category: 'Technology',
      tags: ['react', 'architecture'],
      videoUrl: '/uploads/b.mp4',
      viewCount: 450,
      durationSec: 180,
      status: 'ready',
      publishedAt: new Date(now - 20000)
    },
    {
      owner: creator.user.id,
      title: 'Gamma Travel Vlog',
      category: 'Travel',
      tags: ['mountains'],
      videoUrl: '/uploads/c.mp4',
      viewCount: 250,
      durationSec: 240,
      status: 'ready',
      publishedAt: new Date(now - 10000)
    }
  ]);

  // Cursor pagination (limit 2 -> page 1 returns 2 + nextCursor, page 2 returns 1 + null)
  const page1 = await apiFetch('/videos?sort=latest&limit=2');
  assert.equal(page1.status, 200);
  assert.equal(page1.data.videos.length, 2);
  assert.ok(page1.data.nextCursor);
  assert.equal(page1.data.videos[0].title, 'Gamma Travel Vlog');
  assert.ok(page1.data.videos[0].owner.channelId);

  const page2 = await apiFetch(`/videos?sort=latest&limit=2&cursor=${encodeURIComponent(page1.data.nextCursor)}`);
  assert.equal(page2.status, 200);
  assert.equal(page2.data.videos.length, 1);
  assert.equal(page2.data.nextCursor, null);
  assert.equal(page2.data.videos[0].title, 'Alpha Tech Deep Dive');

  // Rule-based trending cursor
  const trend1 = await apiFetch('/videos?sort=trending&limit=2');
  assert.equal(trend1.status, 200);
  assert.equal(trend1.data.videos.length, 2);
  assert.ok(trend1.data.nextCursor);

  // Channel videos via channelId & @handle
  const chRes = await apiFetch(`/channels/${creator.user.channelId}/videos?limit=2`);
  assert.equal(chRes.status, 200);
  assert.equal(chRes.data.videos.length, 2);
  assert.ok(chRes.data.nextCursor);

  const handleRes = await apiFetch(`/channels/@${creator.user.handle}/videos?limit=10`);
  assert.equal(handleRes.status, 200);
  assert.equal(handleRes.data.videos.length, 3);

  // Related videos excludes current video
  const relRes = await apiFetch(`/videos/${created[0]._id}/related?limit=5`);
  assert.equal(relRes.status, 200);
  assert.equal(relRes.data.videos.length, 2);
  assert.ok(relRes.data.videos.every(v => String(v._id) !== String(created[0]._id)));
});

test('duplicate-safe Like collection and nested Comment parent validation', async () => {
  const alice = await registerUser('Alice', 'alice2@vyntra.io');
  const bob = await registerUser('Bob', 'bob2@vyntra.io');

  const [v1, v2] = await Video.insertMany([
    { owner: alice.user.id, title: 'Video One', videoUrl: '/uploads/1.mp4', status: 'ready' },
    { owner: alice.user.id, title: 'Video Two', videoUrl: '/uploads/2.mp4', status: 'ready' }
  ]);

  // Repeated/concurrent POST likes do not create duplicate Like docs
  const [l1, l2] = await Promise.all([
    apiFetch(`/videos/${v1._id}/like`, { method: 'POST', token: bob.token }),
    apiFetch(`/videos/${v1._id}/like`, { method: 'POST', token: bob.token })
  ]);
  assert.equal(l1.status, 200);
  assert.equal(l2.status, 200);
  assert.equal(l2.data.liked, true);
  assert.equal(l2.data.likeCount, 1);
  assert.equal(await Like.countDocuments({ video: v1._id, user: bob.user.id }), 1);

  const del = await apiFetch(`/videos/${v1._id}/like`, { method: 'DELETE', token: bob.token });
  assert.equal(del.status, 200);
  assert.equal(del.data.liked, false);
  assert.equal(del.data.likeCount, 0);

  // Nested comments + cross-video parent rejection
  const rootRes = await apiFetch(`/videos/${v1._id}/comments`, {
    method: 'POST',
    token: alice.token,
    body: { body: 'Root comment' }
  });
  assert.equal(rootRes.status, 201);
  const rootId = rootRes.data.comment._id;

  const replyRes = await apiFetch(`/videos/${v1._id}/comments`, {
    method: 'POST',
    token: bob.token,
    body: { body: 'Nested reply', parent: rootId }
  });
  assert.equal(replyRes.status, 201);

  // Cross-video parent spoofing should fail with 400
  const spoofRes = await apiFetch(`/videos/${v2._id}/comments`, {
    method: 'POST',
    token: bob.token,
    body: { body: 'Cross-video spoof', parent: rootId }
  });
  assert.equal(spoofRes.status, 400);

  const treeRes = await apiFetch(`/videos/${v1._id}/comments`);
  assert.equal(treeRes.status, 200);
  assert.equal(treeRes.data.comments.length, 1);
  assert.equal(treeRes.data.comments[0].replies.length, 1);
  assert.equal(treeRes.data.comments[0].replies[0].body, 'Nested reply');
});

test('playlists, Watch Later protection, and Watch History CRUD', async () => {
  const user = await registerUser('Viewer One', 'viewer@vyntra.io');
  const video = await Video.create({
    owner: user.user.id,
    title: 'Saved Video',
    videoUrl: '/uploads/s.mp4',
    durationSec: 300,
    status: 'ready'
  });

  // Listing playlists auto-creates Watch Later
  const list1 = await apiFetch('/playlists', { token: user.token });
  assert.equal(list1.status, 200);
  const watchLater = list1.data.playlists.find(p => p.systemType === 'watch_later');
  assert.ok(watchLater);

  // Cannot delete system Watch Later playlist
  const delSystem = await apiFetch(`/playlists/${watchLater._id}`, {
    method: 'DELETE',
    token: user.token
  });
  assert.equal(delSystem.status, 400);

  // Create custom playlist + add/remove video
  const createdPl = await apiFetch('/playlists', {
    method: 'POST',
    token: user.token,
    body: { title: 'Favorites', description: 'Top picks', visibility: 'public' }
  });
  assert.equal(createdPl.status, 201);
  const plId = createdPl.data.playlist._id;

  const addRes = await apiFetch(`/playlists/${plId}/videos/${video._id}`, {
    method: 'POST',
    token: user.token
  });
  assert.equal(addRes.status, 201);
  assert.equal(addRes.data.playlist.videoCount, 1);

  const detailRes = await apiFetch(`/playlists/${plId}`, { token: user.token });
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.data.playlist.items.length, 1);

  const remRes = await apiFetch(`/playlists/${plId}/videos/${video._id}`, {
    method: 'DELETE',
    token: user.token
  });
  assert.equal(remRes.status, 200);
  assert.equal(remRes.data.playlist.videoCount, 0);

  // Watch history upsert, read, remove, clear
  const putHist = await apiFetch(`/history/${video._id}`, {
    method: 'PUT',
    token: user.token,
    body: { lastPositionSec: 124, durationSec: 300 }
  });
  assert.equal(putHist.status, 200);
  assert.equal(putHist.data.entry.lastPositionSec, 124);

  const getHist = await apiFetch('/history', { token: user.token });
  assert.equal(getHist.status, 200);
  assert.equal(getHist.data.history.length, 1);
  assert.equal(getHist.data.history[0].lastPositionSec, 124);

  const clearHist = await apiFetch('/history', { method: 'DELETE', token: user.token });
  assert.equal(clearHist.status, 200);
  const getHistAfter = await apiFetch('/history', { token: user.token });
  assert.equal(getHistAfter.data.history.length, 0);
});

test('view deduplication/buffering, batch flush to VideoMetrics, watch events, and studio analytics', async () => {
  const creator = await registerUser('Studio Creator', 'studio@vyntra.io');
  const viewer = await registerUser('Watcher', 'watcher@vyntra.io');

  const video = await Video.create({
    owner: creator.user.id,
    title: 'Analytics Target',
    videoUrl: '/uploads/an.mp4',
    durationSec: 200,
    status: 'ready'
  });

  // Two rapid view requests from same viewer -> first accepted, second deduplicated
  const v1 = await apiFetch(`/videos/${video._id}/view`, {
    method: 'POST',
    token: viewer.token
  });
  assert.equal(v1.status, 200);
  assert.equal(v1.data.accepted, true);
  assert.equal(v1.data.viewCount, 1);

  const v2 = await apiFetch(`/videos/${video._id}/view`, {
    method: 'POST',
    token: viewer.token
  });
  assert.equal(v2.status, 200);
  assert.equal(v2.data.accepted, false);
  assert.equal(v2.data.viewCount, 1);

  // MongoDB Video.viewCount was NOT written per request until flushBufferedMetrics runs
  const preFlushVideo = await Video.findById(video._id).lean();
  assert.equal(preFlushVideo.viewCount, 0);

  await flushBufferedMetrics();
  const postFlushVideo = await Video.findById(video._id).lean();
  assert.equal(postFlushVideo.viewCount, 1);
  const metricDocs = await VideoMetrics.find({ video: video._id }).lean();
  assert.equal(metricDocs.length, 1);
  assert.equal(metricDocs[0].views, 1);

  // Ingest watch events with coarse country header
  const evRes = await apiFetch('/watch-events', {
    method: 'POST',
    token: viewer.token,
    headers: { 'cf-ipcountry': 'IN' },
    body: {
      videoId: String(video._id),
      watchedSeconds: 45,
      positionSec: 160,
      durationSec: 200,
      sessionId: 'sess-1'
    }
  });
  assert.equal(evRes.status, 202);
  assert.equal(evRes.data.recorded, true);

  // Studio analytics endpoint matches StudioAnalytics.jsx contract
  const analyticsRes = await apiFetch('/studio/analytics?range=30d', { token: creator.token });
  assert.equal(analyticsRes.status, 200);
  assert.equal(analyticsRes.data.range.preset, '30d');
  assert.equal(analyticsRes.data.summary.views, 1);
  assert.equal(analyticsRes.data.summary.watchTimeSeconds, 45);
  assert.equal(analyticsRes.data.geography[0].country, 'IN');
  assert.equal(analyticsRes.data.topVideos[0].videoId, String(video._id));
  assert.equal(analyticsRes.data.retention.length, 4);

  // Empty custom date range returns zeroed structure cleanly
  const emptyRes = await apiFetch('/studio/analytics?range=custom&from=2020-01-01&to=2020-01-07', {
    token: creator.token
  });
  assert.equal(emptyRes.status, 200);
  assert.equal(emptyRes.data.summary.views, 0);
  assert.equal(emptyRes.data.topVideos.length, 0);
});
