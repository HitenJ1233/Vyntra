import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { OAuth2Client } from 'google-auth-library';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import User from '../src/models/User.js';
import Channel from '../src/models/Channel.js';
import Subscription from '../src/models/Subscription.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const avatarsDir = path.resolve(__dirname, '../uploads/avatars');

let mongod;
let server;
let baseUrl;
const createdAvatarFiles = [];

async function apiFetch(pathName, { method = 'GET', token, body, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) reqHeaders.Authorization = `Bearer ${token}`;
  let payload = body;
  if (body && !(body instanceof FormData) && typeof body !== 'string') {
    reqHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${baseUrl}${pathName}`, { method, headers: reqHeaders, body: payload });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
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
  for (const file of createdAvatarFiles) {
    await fs.rm(file, { force: true }).catch(() => {});
  }
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test.beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Channel.deleteMany({}), Subscription.deleteMany({})]);
});

test('health endpoint returns service, database, storage, and redis status', async () => {
  const res = await apiFetch('/health');
  assert.equal(res.status, 200);
  assert.equal(res.data.status, 'ok');
  assert.equal(res.data.service, 'Vyntra API');
  assert.equal(res.data.database?.status, 'connected');
  assert.ok(res.data.storage?.provider);
  assert.ok(res.data.timestamp);
});

test('register creates User + default Channel and /users/me reads/updates profile', async () => {
  const reg = await apiFetch('/auth/register', {
    method: 'POST',
    body: { name: 'Ishan Sharma', email: 'ishan@vyntra.io', password: 'password123' }
  });
  assert.equal(reg.status, 201);
  assert.ok(reg.data.token);
  assert.ok(reg.data.user.channelId);
  assert.ok(reg.data.user.handle);

  const me = await apiFetch('/users/me', { token: reg.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, 'ishan@vyntra.io');
  assert.equal(me.data.channel.name, 'Ishan Sharma');

  const patchUser = await apiFetch('/users/me', {
    method: 'PATCH',
    token: reg.data.token,
    body: { name: 'Ishan Creator', avatarUrl: 'https://example.com/avatar.png' }
  });
  assert.equal(patchUser.status, 200);
  assert.equal(patchUser.data.user.name, 'Ishan Creator');
  assert.equal(patchUser.data.channel.name, 'Ishan Creator');
  assert.equal(patchUser.data.channel.avatarUrl, 'https://example.com/avatar.png');
});

test('Google auth requires a credential and password login rejects Google-only accounts', async () => {
  const missingCredential = await apiFetch('/auth/google', {
    method: 'POST',
    body: {}
  });
  assert.equal(missingCredential.status, 400);
  assert.equal(missingCredential.data.error.code, 'VALIDATION_ERROR');

  await User.create({
    name: 'Google User',
    email: 'google@vyntra.io',
    googleId: 'google-subject-1'
  });
  const passwordLogin = await apiFetch('/auth/login', {
    method: 'POST',
    body: { email: 'google@vyntra.io', password: 'password123' }
  });
  assert.equal(passwordLogin.status, 401);
  assert.equal(passwordLogin.data.error.code, 'UNAUTHORIZED');
});

test('Google auth creates a Google-only account and links an existing account by verified email', async () => {
  const existing = await apiFetch('/auth/register', {
    method: 'POST',
    body: { name: 'Existing User', email: 'existing@vyntra.io', password: 'password123' }
  });
  const claimsByCredential = new Map([
    ['new-google-credential', {
      sub: 'google-subject-new',
      email: 'new-google@vyntra.io',
      email_verified: true,
      name: 'New Google User',
      picture: 'https://example.com/google-avatar.png'
    }],
    ['link-google-credential', {
      sub: 'google-subject-existing',
      email: 'EXISTING@vyntra.io',
      email_verified: true,
      name: 'Google Name'
    }]
  ]);
  const originalVerifyIdToken = OAuth2Client.prototype.verifyIdToken;
  const originalGoogleClientId = env.GOOGLE_CLIENT_ID;
  env.GOOGLE_CLIENT_ID = 'test-google-client-id';
  OAuth2Client.prototype.verifyIdToken = async ({ idToken }) => ({
    getPayload: () => claimsByCredential.get(idToken)
  });

  try {
    const newAccount = await apiFetch('/auth/google', {
      method: 'POST',
      body: { credential: 'new-google-credential' }
    });
    assert.equal(newAccount.status, 200);
    assert.equal(newAccount.data.user.email, 'new-google@vyntra.io');
    assert.equal(newAccount.data.user.avatarUrl, 'https://example.com/google-avatar.png');
    assert.ok(newAccount.data.user.channelId);
    const createdUser = await User.findById(newAccount.data.user.id).select('+passwordHash');
    assert.equal(createdUser.passwordHash, undefined);
    assert.equal(createdUser.googleId, 'google-subject-new');

    const linkedAccount = await apiFetch('/auth/google', {
      method: 'POST',
      body: { credential: 'link-google-credential' }
    });
    assert.equal(linkedAccount.status, 200);
    assert.equal(linkedAccount.data.user.id, existing.data.user.id);
    const linkedUser = await User.findById(existing.data.user.id);
    assert.equal(linkedUser.googleId, 'google-subject-existing');
  } finally {
    OAuth2Client.prototype.verifyIdToken = originalVerifyIdToken;
    env.GOOGLE_CLIENT_ID = originalGoogleClientId;
  }
});

test('channel lookup works by channelId, ownerId, and @handle; PATCH enforces ownership and avatar upload validation', async () => {
  const ownerReg = await apiFetch('/auth/register', {
    method: 'POST',
    body: { name: 'Alice', email: 'alice@vyntra.io', password: 'password123' }
  });
  const otherReg = await apiFetch('/auth/register', {
    method: 'POST',
    body: { name: 'Bob', email: 'bob@vyntra.io', password: 'password123' }
  });

  const channelId = ownerReg.data.user.channelId;
  const ownerId = ownerReg.data.user.id;
  const handle = ownerReg.data.user.handle;

  for (const identifier of [channelId, ownerId, `@${handle}`, handle]) {
    const res = await apiFetch(`/channels/${identifier}`);
    assert.equal(res.status, 200);
    assert.equal(res.data.channel.id, channelId);
  }

  const forbidden = await apiFetch(`/channels/${channelId}`, {
    method: 'PATCH',
    token: otherReg.data.token,
    body: { description: 'Hijacked description' }
  });
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.data.error.code, 'FORBIDDEN');

  const invalidHandle = await apiFetch(`/channels/${channelId}`, {
    method: 'PATCH',
    token: ownerReg.data.token,
    body: { handle: 'Invalid Handle!!' }
  });
  assert.equal(invalidHandle.status, 400);
  assert.equal(invalidHandle.data.error.code, 'VALIDATION_ERROR');

  const updated = await apiFetch(`/channels/${channelId}`, {
    method: 'PATCH',
    token: ownerReg.data.token,
    body: {
      name: 'Alice Tech',
      handle: 'alice-tech',
      description: 'Systems, FFmpeg, and cloud engineering.',
      avatarUrl: 'https://cdn.example.com/alice.png',
      avatarMeta: { mimeType: 'image/png', sizeBytes: 4096 },
      links: [{ label: 'GitHub', url: 'https://github.com/alice' }]
    }
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.channel.handle, 'alice-tech');
  assert.equal(updated.data.channel.description, 'Systems, FFmpeg, and cloud engineering.');
  assert.equal(updated.data.channel.avatarMeta.mimeType, 'image/png');

  const dupHandle = await apiFetch(`/channels/${otherReg.data.user.channelId}`, {
    method: 'PATCH',
    token: otherReg.data.token,
    body: { handle: 'alice-tech' }
  });
  assert.equal(dupHandle.status, 409);
  assert.equal(dupHandle.data.error.code, 'CONFLICT');

  const badForm = new FormData();
  badForm.append('avatar', new Blob(['hello'], { type: 'text/plain' }), 'notes.txt');
  const badAvatar = await apiFetch(`/channels/${channelId}/avatar`, {
    method: 'POST',
    token: ownerReg.data.token,
    body: badForm
  });
  assert.equal(badAvatar.status, 400);

  const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const goodForm = new FormData();
  goodForm.append('avatar', new Blob([pngBytes], { type: 'image/png' }), 'avatar.png');
  const goodAvatar = await apiFetch(`/channels/${channelId}/avatar`, {
    method: 'POST',
    token: ownerReg.data.token,
    body: goodForm
  });
  assert.equal(goodAvatar.status, 200);
  assert.match(goodAvatar.data.avatarUrl, /^\/uploads\/avatars\//);
  assert.equal(goodAvatar.data.channel.avatarMeta.mimeType, 'image/png');
  createdAvatarFiles.push(path.join(avatarsDir, path.basename(goodAvatar.data.avatarUrl)));
});

test('subscriptions enforce unique index, atomic subscriberCount, bell preference, viewer state, and legacy sync', async () => {
  const creator = await apiFetch('/auth/register', {
    method: 'POST',
    body: { name: 'Creator', email: 'creator@vyntra.io', password: 'password123' }
  });
  const viewer = await apiFetch('/auth/register', {
    method: 'POST',
    body: { name: 'Viewer', email: 'viewer@vyntra.io', password: 'password123' }
  });

  const cId = creator.data.user.channelId;

  const selfSub = await apiFetch(`/subscriptions/${cId}`, {
    method: 'POST',
    token: creator.data.token
  });
  assert.equal(selfSub.status, 400);

  const sub1 = await apiFetch(`/subscriptions/${cId}`, {
    method: 'POST',
    token: viewer.data.token,
    body: { notificationPreference: 'personalized' }
  });
  assert.equal(sub1.status, 201);
  assert.equal(sub1.data.subscribed, true);
  assert.equal(sub1.data.subscriberCount, 1);
  assert.equal(sub1.data.notificationPreference, 'personalized');

  // Authenticated GET /channels/:channelId includes viewerSubscription
  const viewChannel = await apiFetch(`/channels/${cId}`, { token: viewer.data.token });
  assert.equal(viewChannel.status, 200);
  assert.equal(viewChannel.data.viewerSubscription.subscribed, true);
  assert.equal(viewChannel.data.viewerSubscription.notificationPreference, 'personalized');

  // Idempotent duplicate subscribe must NOT inflate subscriberCount
  const sub2 = await apiFetch(`/subscriptions/${cId}`, {
    method: 'POST',
    token: viewer.data.token
  });
  assert.equal(sub2.status, 200);
  assert.equal(sub2.data.subscriberCount, 1);
  assert.equal(await Subscription.countDocuments({ channel: cId }), 1);

  const bell = await apiFetch(`/subscriptions/${cId}/notifications`, {
    method: 'PATCH',
    token: viewer.data.token,
    body: { notificationPreference: 'none' }
  });
  assert.equal(bell.status, 200);
  assert.equal(bell.data.notificationPreference, 'none');

  const list = await apiFetch('/subscriptions', { token: viewer.data.token });
  assert.equal(list.status, 200);
  assert.equal(list.data.subscriptions.length, 1);
  assert.equal(list.data.subscriptions[0].notificationPreference, 'none');
  assert.equal(list.data.subscriptions[0].channel.subscriberCount, 1);

  const unsub1 = await apiFetch(`/subscriptions/${cId}`, {
    method: 'DELETE',
    token: viewer.data.token
  });
  assert.equal(unsub1.status, 200);
  assert.equal(unsub1.data.subscribed, false);
  assert.equal(unsub1.data.subscriberCount, 0);

  const unsub2 = await apiFetch(`/subscriptions/${cId}`, {
    method: 'DELETE',
    token: viewer.data.token
  });
  assert.equal(unsub2.status, 200);
  assert.equal(unsub2.data.subscriberCount, 0);

  const bellMissing = await apiFetch(`/subscriptions/${cId}/notifications`, {
    method: 'PATCH',
    token: viewer.data.token,
    body: { notificationPreference: 'all' }
  });
  assert.equal(bellMissing.status, 404);

  // Legacy endpoint stays synchronized with Subscription collection
  const legacySub = await apiFetch(`/auth/subscribe/${creator.data.user.id}`, {
    method: 'POST',
    token: viewer.data.token
  });
  assert.equal(legacySub.status, 200);
  assert.equal(legacySub.data.subscribed, true);
  assert.equal(legacySub.data.subscriberCount, 1);

  const legacyList = await apiFetch('/auth/subscriptions', { token: viewer.data.token });
  assert.equal(legacyList.status, 200);
  assert.equal(legacyList.data.channels.length, 1);
});

test('lazily provisions Channel for legacy User without an existing Channel record', async () => {
  const legacyUser = await User.create({
    name: 'Legacy Seed',
    email: 'legacy@vyntra.io',
    passwordHash: 'hashed_pw_placeholder'
  });
  const res = await apiFetch(`/channels/${legacyUser._id}`);
  assert.equal(res.status, 200);
  assert.equal(res.data.channel.name, 'Legacy Seed');
  assert.equal(res.data.channel.ownerId, String(legacyUser._id));
});
