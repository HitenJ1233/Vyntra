import 'dotenv/config';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { connectDB, closeDB } from './config/db.js';
import User from './models/User.js';
import Video from './models/Video.js';
import { ensureChannelForUser } from './services/channelService.js';
import { probeVideo, transcodeToHls } from './services/transcoder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(__dirname, '../uploads');
const trailersDir = path.join(uploadsDir, 'trailers');
const SUPPORTED_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.m4v']);

function slugify(value = '') {
  return String(value)
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toDisplayTitle(fileName) {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, ch => ch.toUpperCase()) || 'Local Trailer';
}

function generateLocalShowcaseSample(targetPath) {
  const result = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-f', 'lavfi',
      '-i', 'testsrc2=size=1280x720:rate=24:duration=6',
      '-f', 'lavfi',
      '-i', 'sine=frequency=440:duration=6',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      targetPath
    ],
    { stdio: 'pipe' }
  );

  if (result.status !== 0) {
    throw new Error(
      `FFmpeg could not create demo sample: ${result.stderr?.toString()?.slice(-300) || result.error?.message || 'unknown error'}`
    );
  }
}

async function run() {
  const args = new Set(process.argv.slice(2));
  const directMode = args.has('--direct');
  const demoMode = args.has('--demo');

  await fs.mkdir(trailersDir, { recursive: true });
  await connectDB();

  let creator = await User.findOne({ email: 'alice@vyntra.io' });
  if (!creator) {
    creator = await User.findOne().sort({ createdAt: 1 });
  }
  if (!creator) {
    console.error('No user found in MongoDB. Run `npm run seed` first to create demo creators.');
    await closeDB();
    process.exit(1);
  }
  await ensureChannelForUser(creator);

  let entries = await fs.readdir(trailersDir, { withFileTypes: true });
  let mediaFiles = entries
    .filter(entry => entry.isFile() && SUPPORTED_EXTS.has(path.extname(entry.name).toLowerCase()))
    .map(entry => entry.name)
    .sort();

  if (mediaFiles.length === 0 && demoMode) {
    const sampleName = 'vyntra-local-showcase.mp4';
    const samplePath = path.join(trailersDir, sampleName);
    console.log(`Generating local 720p demo trailer at ${samplePath}...`);
    generateLocalShowcaseSample(samplePath);
    mediaFiles = [sampleName];
  }

  if (mediaFiles.length === 0) {
    console.log(`No trailer video files found in ${trailersDir}`);
    console.log('Drop .mp4/.mov/.mkv/.webm files into server/uploads/trailers/ and re-run:');
    console.log('  npm run seed:local             (transcode to adaptive HLS)');
    console.log('  npm run seed:local -- --direct (link MP4 directly without transcoding)');
    console.log('  npm run seed:local -- --demo   (generate and publish a local 720p showcase trailer)');
    await closeDB();
    process.exit(0);
  }

  const existingVideos = await Video.find({}).sort({ publishedAt: -1 });
  let processedCount = 0;

  for (const fileName of mediaFiles) {
    const filePath = path.join(trailersDir, fileName);
    const stat = await fs.stat(filePath);
    const fileSlug = slugify(fileName);
    const title = toDisplayTitle(fileName);

    let video = existingVideos.find(v => {
      const thumbSlug = v.thumbnailUrl ? slugify(path.basename(v.thumbnailUrl)) : '';
      const titleSlug = slugify(v.title);
      return (
        (thumbSlug && thumbSlug === fileSlug) ||
        (fileSlug && titleSlug.includes(fileSlug)) ||
        v.originalName === fileName
      );
    });

    const isNew = !video;
    if (!video) {
      video = await Video.create({
        owner: creator._id,
        title,
        description: `Local trailer ingested from server/uploads/trailers/${fileName}.`,
        category: 'Other',
        tags: ['trailer', 'local', ...fileSlug.split('-').filter(Boolean)].slice(0, 8),
        originalName: fileName,
        sizeBytes: stat.size,
        status: 'processing',
        processingStage: 'probing',
        processingProgress: 5,
        publishedAt: new Date()
      });
      existingVideos.unshift(video);
    }

    if (directMode) {
      let durationSec = video.durationSec || 0;
      try {
        const probe = await probeVideo(filePath);
        if (probe.durationSec > 0) durationSec = probe.durationSec;
      } catch {
        // Optional when linking directly without ffprobe on PATH
      }

      const directUrl = `/uploads/trailers/${encodeURIComponent(fileName)}`;
      video.videoUrl = directUrl;
      video.originalFileUrl = directUrl;
      video.hlsMasterUrl = '';
      video.originalName = fileName;
      video.sizeBytes = stat.size;
      video.durationSec = durationSec;
      video.status = 'ready';
      video.processingStage = 'ready';
      video.processingProgress = 100;
      video.processingError = '';
      await video.save();

      console.log(`[local:direct] ${isNew ? 'Created' : 'Updated'} "${video.title}" -> ${directUrl}`);
      processedCount += 1;
      continue;
    }

    const workDir = path.join(os.tmpdir(), `vyntra-local-trailer-${video._id}-${Date.now()}`);
    await fs.mkdir(workDir, { recursive: true });
    try {
      console.log(`[local:hls] Transcoding "${fileName}" for "${video.title}"...`);
      const { durationSec, renditions, outputDir } = await transcodeToHls({
        videoId: String(video._id),
        originalPath: filePath,
        workDir,
        onProgress: ({ stage, progress }) => {
          process.stdout.write(`\r  -> ${stage} (${progress}%)   `);
        }
      });
      process.stdout.write('\n');

      const targetHlsDir = path.join(uploadsDir, 'hls', String(video._id));
      await fs.mkdir(path.dirname(targetHlsDir), { recursive: true });
      await fs.rm(targetHlsDir, { recursive: true, force: true });
      await fs.cp(outputDir, targetHlsDir, { recursive: true });

      const masterUrl = `/uploads/hls/${video._id}/master.m3u8`;
      const keepExistingThumb = Boolean(video.thumbnailUrl && video.thumbnailUrl.startsWith('/thumbnails/'));

      video.videoUrl = masterUrl;
      video.hlsMasterUrl = masterUrl;
      video.originalFileUrl = `/uploads/trailers/${encodeURIComponent(fileName)}`;
      video.originalName = fileName;
      video.sizeBytes = stat.size;
      video.durationSec = durationSec;
      video.renditions = renditions;
      if (!keepExistingThumb) {
        video.thumbnailUrl = `/uploads/hls/${video._id}/thumbnail.jpg`;
      }
      video.status = 'ready';
      video.processingStage = 'ready';
      video.processingProgress = 100;
      video.processingError = '';
      await video.save();

      console.log(
        `[local:hls] Ready: "${video.title}" -> ${masterUrl} (${renditions.map(r => r.name).join(', ')})`
      );
      processedCount += 1;
    } finally {
      await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  console.log(`\nDone! Published ${processedCount} local trailer(s) on Vyntra.`);
  await closeDB();
  process.exit(0);
}

run().catch(async err => {
  console.error('\nLocal trailer ingestion failed:', err.message);
  await closeDB().catch(() => {});
  process.exit(1);
});
