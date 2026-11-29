import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const resolutions = [
  { name: '360p', width: 640, height: 360, bandwidth: 800000 },
  { name: '480p', width: 854, height: 480, bandwidth: 1400000 },
  { name: '720p', width: 1280, height: 720, bandwidth: 2800000 }
];

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(new Error(stderr.slice(-2500) || `${command} exited with code ${code}`)));
  });
}

export async function transcodeVideo({ videoId, originalPath, uploadsDir }) {
  const outputDir = path.join(uploadsDir, 'hls', String(videoId));
  await fs.mkdir(outputDir, { recursive: true });
  const variants = [];
  for (const resolution of resolutions) {
    const variantDir = path.join(outputDir, resolution.name);
    await fs.mkdir(variantDir, { recursive: true });
    const playlist = path.join(variantDir, 'index.m3u8');
    const segments = path.join(variantDir, 'segment_%03d.ts');
    await run('ffmpeg', [
      '-y', '-i', originalPath, '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', `scale=${resolution.width}:${resolution.height}:force_original_aspect_ratio=decrease,pad=${resolution.width}:${resolution.height}:(ow-iw)/2:(oh-ih)/2`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
      '-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod',
      '-hls_flags', 'independent_segments', '-hls_segment_filename', segments, playlist
    ]);
    variants.push({ ...resolution, playlist: `${resolution.name}/index.m3u8` });
  }
  const masterLines = ['#EXTM3U', '#EXT-X-VERSION:3'];
  for (const variant of variants) {
    masterLines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${variant.bandwidth},RESOLUTION=${variant.width}x${variant.height}`);
    masterLines.push(variant.playlist);
  }
  await fs.writeFile(path.join(outputDir, 'master.m3u8'), `${masterLines.join('\n')}\n`);
  const thumbnailPath = path.join(outputDir, 'thumbnail.jpg');
  await run('ffmpeg', ['-y', '-ss', '00:00:01', '-i', originalPath, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '3', thumbnailPath]);
  return { hlsUrl: `/uploads/hls/${videoId}/master.m3u8`, thumbnailUrl: `/uploads/hls/${videoId}/thumbnail.jpg` };
}

// A small in-process FIFO keeps the demo from spawning unlimited FFmpeg processes.
// This queue is not durable: jobs are lost if the API process stops.
let queueTail = Promise.resolve();
export function enqueueTranscode(job) {
  const task = queueTail.then(() => transcodeVideo(job));
  queueTail = task.catch(() => {});
  return task;
}
