import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Video from '../models/Video.js';
import { isR2Configured, downloadR2ToFile, uploadFileToR2 } from './r2.js';
import { buildPlaybackUrls, getMediaCacheControl, getMediaContentType } from './mediaDelivery.js';
import { logger } from '../utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const localUploadsDir = path.resolve(__dirname, '../../uploads');

export const RENDITION_LADDER = [
  { name: '360p', width: 640, height: 360, bandwidth: 800000 },
  { name: '480p', width: 854, height: 480, bandwidth: 1400000 },
  { name: '720p', width: 1280, height: 720, bandwidth: 2800000 }
];

function runFfmpegWithProgress(args, durationSec, onFraction) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', ['-progress', 'pipe:1', '-nostats', ...args], {
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stderr = '';
    let lastEmit = 0;

    child.stdout.on('data', chunk => {
      if (!onFraction || !durationSec) return;
      const text = chunk.toString();
      const match = text.match(/out_time_ms=(\d+)/);
      if (!match) return;
      const now = Date.now();
      if (now - lastEmit < 1500) return;
      lastEmit = now;
      const outSec = Number(match[1]) / 1_000_000;
      const frac = Math.max(0, Math.min(0.99, outSec / durationSec));
      onFraction(frac);
    });

    child.stderr.on('data', chunk => {
      stderr += chunk.toString();
      if (stderr.length > 5000) stderr = stderr.slice(-2500);
    });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) return resolve();
      return reject(new Error(stderr.slice(-2500) || `ffmpeg exited with code ${code}`));
    });
  });
}

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', code => {
      if (code === 0) return resolve({ stdout, stderr });
      return reject(new Error(stderr.slice(-2500) || `${command} exited with code ${code}`));
    });
  });
}

/**
 * Inspects source media using ffprobe to extract duration and dimensions.
 */
export async function probeVideo(inputPath) {
  const { stdout } = await runCommand('ffprobe', [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    inputPath
  ]);
  const info = JSON.parse(stdout || '{}');
  const videoStream = (info.streams || []).find(s => s.codec_type === 'video');
  const audioStream = (info.streams || []).find(s => s.codec_type === 'audio');
  const durationSec = Math.max(0, Math.round(Number(info.format?.duration || videoStream?.duration || 0)));

  return {
    durationSec,
    width: Number(videoStream?.width || 0),
    height: Number(videoStream?.height || 0),
    hasAudio: Boolean(audioStream),
    videoCodec: String(videoStream?.codec_name || '').toLowerCase(),
    audioCodec: String(audioStream?.codec_name || '').toLowerCase()
  };
}

/**
 * Selects renditions <= sourceHeight to avoid unneeded upscaling, always keeping at least 360p.
 */
export function selectRenditions(sourceHeight) {
  if (!sourceHeight || sourceHeight <= 0) return RENDITION_LADDER;
  const filtered = RENDITION_LADDER.filter(r => r.height <= sourceHeight);
  return filtered.length > 0 ? filtered : [RENDITION_LADDER[0]];
}

async function listFilesRecursive(dir, baseDir = dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const results = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...await listFilesRecursive(fullPath, baseDir));
    } else if (entry.isFile()) {
      const relPath = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push({ fullPath, relPath });
    }
  }
  return results;
}

/**
 * Transcodes a local source file into multi-bitrate HLS + thumbnail in workDir.
 */
export async function transcodeToHls({ videoId, originalPath, workDir, onProgress, skipThumbnail = false }) {
  await onProgress?.({ stage: 'probing', progress: 5 });
  const probe = await probeVideo(originalPath);
  const selected = selectRenditions(probe.height);
  const isLightweight = process.env.NODE_ENV === 'production' || process.env.TRANSCODE_LIGHTWEIGHT === 'true';
  const canFastRemux = isLightweight && probe.videoCodec === 'h264';
  const activeRenditions = canFastRemux
    ? [selected[selected.length - 1]]
    : isLightweight
      ? [selected[0]]
      : selected;

  const outputDir = path.join(workDir, 'hls');
  await fs.mkdir(outputDir, { recursive: true });

  const variants = [];
  const baseProgress = 15;
  const transcodeSpan = 60; // 15% -> 75%

  for (let i = 0; i < activeRenditions.length; i += 1) {
    const resolution = activeRenditions[i];
    const remuxThisVariant = canFastRemux && i === activeRenditions.length - 1;
    const startPct = baseProgress + (i / activeRenditions.length) * transcodeSpan;
    const sliceSpan = transcodeSpan / activeRenditions.length;
    await onProgress?.({
      stage: remuxThisVariant ? 'packaging_hls' : `transcoding_${resolution.name}`,
      progress: Math.round(startPct)
    });

    const variantDir = path.join(outputDir, resolution.name);
    await fs.mkdir(variantDir, { recursive: true });
    const playlist = path.join(variantDir, 'index.m3u8');
    const segments = path.join(variantDir, 'segment_%03d.ts');

    const audioArgs = !probe.hasAudio
      ? []
      : remuxThisVariant && probe.audioCodec === 'aac'
        ? ['-c:a', 'copy']
        : ['-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-ar', '48000'];

    const videoArgs = remuxThisVariant
      ? ['-c:v', 'copy']
      : [
          '-vf', `scale=${resolution.width}:${resolution.height}:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=${resolution.width}:${resolution.height}:(ow-iw)/2:(oh-ih)/2`,
          '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '28', '-pix_fmt', 'yuv420p',
          '-g', '60', '-sc_threshold', '0', '-threads', '1'
        ];

    const args = [
      '-y', '-threads', '1', '-i', originalPath,
      '-map', '0:v:0',
      ...(probe.hasAudio ? ['-map', '0:a:0?'] : []),
      ...videoArgs,
      ...audioArgs,
      '-f', 'hls', '-hls_time', '10', '-hls_playlist_type', 'vod',
      '-hls_flags', 'independent_segments',
      '-hls_segment_filename', segments,
      playlist
    ];

    await runFfmpegWithProgress(args, probe.durationSec, frac => {
      const pct = Math.min(75, Math.round(startPct + frac * sliceSpan));
      Promise.resolve(
        onProgress?.({
          stage: remuxThisVariant ? 'packaging_hls' : `transcoding_${resolution.name}`,
          progress: pct
        })
      ).catch(() => {});
    });
    variants.push({
      ...resolution,
      playlistKey: `hls/${videoId}/${resolution.name}/index.m3u8`,
      playlist: `${resolution.name}/index.m3u8`
    });
  }

  await onProgress?.({ stage: 'packaging', progress: 80 });
  const masterLines = ['#EXTM3U', '#EXT-X-VERSION:3'];
  for (const variant of variants) {
    masterLines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${variant.bandwidth},RESOLUTION=${variant.width}x${variant.height}`);
    masterLines.push(variant.playlist);
  }
  await fs.writeFile(path.join(outputDir, 'master.m3u8'), `${masterLines.join('\n')}\n`);

  if (!skipThumbnail) {
    const thumbnailPath = path.join(outputDir, 'thumbnail.jpg');
    const thumbSeek = probe.durationSec >= 2 ? '00:00:01' : '00:00:00';
    await runCommand('ffmpeg', [
      '-y', '-ss', thumbSeek, '-i', originalPath,
      '-an', '-sn', '-dn', '-frames:v', '1', '-vf', 'scale=640:-2:flags=fast_bilinear', '-q:v', '4', thumbnailPath
    ]);
  }

  return {
    durationSec: probe.durationSec,
    renditions: variants.map(({ playlist, ...rest }) => rest),
    outputDir
  };
}

/**
 * Full worker pipeline: pull source from R2 (or local fallback), transcode, upload HLS to R2, update Video.
 */
export async function processTranscodeJob({ videoId, storageKey, onProgress }) {
  const workDir = path.join(os.tmpdir(), `vyntra-transcode-${videoId}-${Date.now()}`);
  await fs.mkdir(workDir, { recursive: true });

  const report = async ({ stage, progress }) => {
    await Video.findByIdAndUpdate(videoId, {
      status: 'processing',
      processingStage: stage,
      processingProgress: progress,
      processingError: ''
    });
    if (onProgress) await onProgress({ stage, progress });
  };

  try {
    const ext = path.extname(storageKey || '.mp4') || '.mp4';
    const localSourcePath = path.join(workDir, `source${ext}`);

    if (isR2Configured()) {
      logger.info('Downloading source video from R2', { videoId, storageKey });
      await downloadR2ToFile({ key: storageKey, destinationPath: localSourcePath });
    } else {
      const localPath = path.resolve(localUploadsDir, storageKey);
      await fs.copyFile(localPath, localSourcePath);
    }

    const initialVideo = await Video.findById(videoId).select('thumbnailKey').lean();
    const hasInitialCustomThumb = Boolean(
      initialVideo?.thumbnailKey && initialVideo.thumbnailKey !== 'thumbnail.jpg'
    );

    const { durationSec, renditions, outputDir } = await transcodeToHls({
      videoId,
      originalPath: localSourcePath,
      workDir,
      onProgress: report,
      skipThumbnail: hasInitialCustomThumb
    });

    await report({ stage: 'uploading', progress: 85 });

    if (isR2Configured()) {
      const files = await listFilesRecursive(outputDir);
      const UPLOAD_CONCURRENCY = 10;
      for (let i = 0; i < files.length; i += UPLOAD_CONCURRENCY) {
        const batch = files.slice(i, i + UPLOAD_CONCURRENCY);
        await Promise.all(
          batch.map(({ fullPath, relPath }) =>
            uploadFileToR2({
              key: `hls/${videoId}/${relPath}`,
              filePath: fullPath,
              contentType: getMediaContentType(relPath),
              cacheControl: getMediaCacheControl(relPath)
            })
          )
        );
        const uploadedCount = Math.min(files.length, i + batch.length);
        const uploadPct = 85 + Math.round((uploadedCount / files.length) * 12);
        await report({ stage: 'uploading', progress: Math.min(97, uploadPct) });
      }
    } else {
      const targetDir = path.join(localUploadsDir, 'hls', String(videoId));
      await fs.mkdir(targetDir, { recursive: true });
      const files = await listFilesRecursive(outputDir);
      for (const { fullPath, relPath } of files) {
        const dest = path.join(targetDir, relPath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.copyFile(fullPath, dest);
      }
    }

    const latestVideo = await Video.findById(videoId).select('thumbnailKey').lean();
    const activeThumbnailKey =
      latestVideo?.thumbnailKey && latestVideo.thumbnailKey !== 'thumbnail.jpg'
        ? latestVideo.thumbnailKey
        : 'thumbnail.jpg';

    const { hlsMasterUrl, thumbnailUrl } = buildPlaybackUrls({
      videoId,
      thumbnailKey: activeThumbnailKey
    });
    await Video.findByIdAndUpdate(videoId, {
      durationSec,
      renditions,
      hlsMasterUrl,
      videoUrl: hlsMasterUrl,
      thumbnailKey: activeThumbnailKey,
      thumbnailUrl,
      status: 'ready',
      processingStage: 'ready',
      processingProgress: 100,
      processingError: ''
    });

    logger.info('Transcode job completed', { videoId, durationSec, renditionCount: renditions.length });
    return { hlsMasterUrl, thumbnailUrl, durationSec, renditions };
  } catch (err) {
    logger.error('Transcode job failed', { videoId, error: err.message });
    await Video.findByIdAndUpdate(videoId, {
      status: 'failed',
      processingStage: 'failed',
      processingError: (err.message || 'Transcoding failed').slice(0, 500)
    });
    throw err;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

// Legacy in-process helper kept for backward compatibility with baseline uploadVideo route.
let queueTail = Promise.resolve();
export function enqueueTranscode({ videoId, originalPath, uploadsDir }) {
  const workDir = path.join(uploadsDir, 'hls', String(videoId));
  const task = queueTail.then(async () => {
    const result = await transcodeToHls({ videoId, originalPath, workDir });
    const targetDir = path.join(uploadsDir, 'hls', String(videoId));
    await fs.cp(result.outputDir, targetDir, { recursive: true });
    return {
      hlsUrl: `/uploads/hls/${videoId}/master.m3u8`,
      thumbnailUrl: `/uploads/hls/${videoId}/thumbnail.jpg`
    };
  });
  queueTail = task.catch(() => {});
  return task;
}
