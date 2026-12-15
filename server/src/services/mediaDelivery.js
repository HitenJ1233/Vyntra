import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { isR2Configured } from './r2.js';

const DEFAULT_TTL_SEC = 4 * 60 * 60; // 4 hours

function getSigningSecret() {
  return env.B2_SIGNING_SECRET || env.R2_SIGNING_SECRET || env.JWT_SECRET;
}

/**
 * Generates an HMAC-SHA256 signature for a playback key + expiration timestamp.
 */
export function signPlaybackKey(key, expiresAtSec) {
  const payload = `${key}:${expiresAtSec}`;
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex');
}

/**
 * Verifies a signed playback token and ensures it has not expired.
 */
export function verifyPlaybackKey(key, exp, sig) {
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum < Math.floor(Date.now() / 1000)) {
    return false;
  }
  if (!sig || typeof sig !== 'string') return false;
  const expected = signPlaybackKey(key, expNum);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Builds a signed playback URL for an HLS asset or thumbnail stored in private R2.
 */
export function buildSignedMediaUrl({ videoId, relativePath, expiresInSec = DEFAULT_TTL_SEC }) {
  const cleanRel = relativePath.replace(/^\/+/, '');
  const key = `hls/${videoId}/${cleanRel}`;
  const exp = Math.floor(Date.now() / 1000) + expiresInSec;
  const sig = signPlaybackKey(key, exp);

  const publicUrl = env.B2_PUBLIC_URL || env.R2_PUBLIC_URL;
  const signingSecret = env.B2_SIGNING_SECRET || env.R2_SIGNING_SECRET;
  if (publicUrl && !signingSecret) {
    return `${publicUrl.replace(/\/+$/, '')}/${key}`;
  }

  return `/api/media/hls/${videoId}/${cleanRel}?exp=${exp}&sig=${sig}`;
}

/**
 * Builds the master HLS and thumbnail playback URLs for a transcoded video.
 */
export function buildPlaybackUrls({ videoId }) {
  if (isR2Configured() || env.B2_PUBLIC_URL || env.R2_PUBLIC_URL) {
    return {
      hlsMasterUrl: buildSignedMediaUrl({ videoId, relativePath: 'master.m3u8' }),
      thumbnailUrl: buildSignedMediaUrl({ videoId, relativePath: 'thumbnail.jpg' })
    };
  }
  return {
    hlsMasterUrl: `/uploads/hls/${videoId}/master.m3u8`,
    thumbnailUrl: `/uploads/hls/${videoId}/thumbnail.jpg`
  };
}

/**
 * Rewrites relative playlist/segment lines in an .m3u8 file with signed query parameters
 * so hls.js can stream variant playlists and .ts segments seamlessly through signed URLs.
 */
export function rewriteM3u8WithSignatures({ content, videoId, subDir = '', expiresInSec = DEFAULT_TTL_SEC }) {
  const prefix = subDir ? `${subDir.replace(/^\/+|\/+$/g, '')}/` : '';
  return content
    .split('\n')
    .map(line => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return line;
      const relativePath = `${prefix}${trimmed}`;
      return buildSignedMediaUrl({ videoId, relativePath, expiresInSec });
    })
    .join('\n');
}

/**
 * Returns appropriate Cache-Control header for HLS playlists vs immutable .ts segments.
 */
export function getMediaCacheControl(filename) {
  if (filename.endsWith('.ts')) {
    return 'public, max-age=31536000, immutable';
  }
  if (filename.endsWith('.m3u8')) {
    return 'public, max-age=60, must-revalidate';
  }
  if (filename.endsWith('.jpg') || filename.endsWith('.jpeg') || filename.endsWith('.png')) {
    return 'public, max-age=86400';
  }
  return 'private, max-age=300';
}

export function getMediaContentType(filename) {
  if (filename.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (filename.endsWith('.ts')) return 'video/mp2t';
  if (filename.endsWith('.jpg') || filename.endsWith('.jpeg')) return 'image/jpeg';
  if (filename.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}
