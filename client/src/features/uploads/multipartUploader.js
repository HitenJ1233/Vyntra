import api from '../../lib/api';

const CONCURRENCY = 5;
const MAX_PART_RETRIES = 3;
const RESUME_STORAGE_KEY = 'vyntra_multipart_resume_v1';

function getFileFingerprint(file) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function loadResumeState(fingerprint) {
  try {
    const raw = localStorage.getItem(RESUME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.fingerprint !== fingerprint) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveResumeState(state) {
  try {
    localStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearResumeState() {
  try {
    localStorage.removeItem(RESUME_STORAGE_KEY);
  } catch {
    // Ignore.
  }
}

function resolveUploadUrl(url, mode) {
  if (mode === 'r2' || url.startsWith('http')) return url;
  const apiBase = (import.meta.env.VITE_API_URL || 'http://localhost:5001/api').replace(/\/api$/, '');
  return `${apiBase}${url}`;
}

function uploadSinglePartXhr({ url, blob, mode, onBytes, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(new DOMException('Upload aborted', 'AbortError'));
    }

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', resolveUploadUrl(url, mode));

    if (mode === 'local') {
      const token = localStorage.getItem('vyntra_token');
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    }

    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = e => {
      if (e.lengthComputable) onBytes(e.loaded);
    };

    xhr.onload = () => {
      signal?.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        let etag = xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag');
        if (!etag && xhr.responseText) {
          try {
            etag = JSON.parse(xhr.responseText)?.etag;
          } catch {
            // Ignore non-JSON body.
          }
        }
        if (!etag) {
          return reject(new Error('Missing ETag header from storage upload response.'));
        }
        onBytes(blob.size);
        resolve(etag);
      } else {
        reject(new Error(`Part upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new Error('Network error while uploading part.'));
    };

    xhr.onabort = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(new DOMException('Upload aborted', 'AbortError'));
    };

    xhr.send(blob);
  });
}

async function uploadPartWithRetry(params) {
  let attempt = 0;
  while (attempt < MAX_PART_RETRIES) {
    try {
      return await uploadSinglePartXhr(params);
    } catch (err) {
      if (err.name === 'AbortError' || attempt === MAX_PART_RETRIES - 1) {
        throw err;
      }
      attempt += 1;
      await new Promise(r => setTimeout(r, 800 * Math.pow(2, attempt - 1)));
    }
  }
}

export async function uploadVideoThumbnail({ videoId, fileOrBlob, fileName, signal }) {
  const formData = new FormData();
  const resolvedName =
    fileName ||
    fileOrBlob?.name ||
    (fileOrBlob?.type === 'image/png'
      ? 'thumbnail.png'
      : fileOrBlob?.type === 'image/webp'
        ? 'thumbnail.webp'
        : 'thumbnail.jpg');
  formData.append('thumbnail', fileOrBlob, resolvedName);
  const { data } = await api.post(`/videos/${videoId}/thumbnail`, formData, { signal });
  return data;
}

/**
 * Slices a video file and uploads parts concurrently to Cloudflare R2 (or local fallback)
 * using presigned URLs, with byte-level progress, part retries, and session resume.
 */
export async function uploadVideoMultipart({
  file,
  metadata,
  thumbnailBlob = null,
  thumbnailFileName = '',
  onProgress,
  onSessionCreated,
  signal
}) {
  const fingerprint = getFileFingerprint(file);
  let session = loadResumeState(fingerprint);

  if (!session) {
    const { data } = await api.post('/uploads/init', {
      fileName: file.name,
      contentType: file.type || 'video/mp4',
      sizeBytes: file.size,
      title: metadata.title,
      description: metadata.description || '',
      category: metadata.category || 'Other',
      tags: metadata.tags || ''
    });

    session = {
      fingerprint,
      uploadId: data.uploadId,
      videoId: data.videoId,
      partSizeBytes: data.partSizeBytes,
      totalParts: data.totalParts,
      mode: data.mode || 'r2',
      completedParts: {}
    };
    saveResumeState(session);
  }

  onSessionCreated?.({
    uploadId: session.uploadId,
    videoId: session.videoId,
    totalParts: session.totalParts
  });

  const { uploadId, partSizeBytes, totalParts, mode } = session;
  const completedMap = new Map(
    Object.entries(session.completedParts || {}).map(([k, v]) => [Number(k), v])
  );

  const partBytesLoaded = new Array(totalParts).fill(0);
  for (const partNum of completedMap.keys()) {
    const start = (partNum - 1) * partSizeBytes;
    const end = Math.min(file.size, start + partSizeBytes);
    partBytesLoaded[partNum - 1] = end - start;
  }

  const emitProgress = () => {
    const loaded = partBytesLoaded.reduce((acc, v) => acc + v, 0);
    const pct = Math.min(100, Math.round((loaded * 100) / (file.size || 1)));
    onProgress?.({
      percent: pct,
      loadedBytes: loaded,
      totalBytes: file.size,
      completedParts: completedMap.size,
      totalParts
    });
  };

  emitProgress();

  const pendingPartNumbers = [];
  for (let p = 1; p <= totalParts; p += 1) {
    if (!completedMap.has(p)) pendingPartNumbers.push(p);
  }

  // Sign pending parts in batches of 25
  const signedUrls = new Map();
  for (let i = 0; i < pendingPartNumbers.length; i += 25) {
    const batch = pendingPartNumbers.slice(i, i + 25);
    const { data } = await api.post(`/uploads/${uploadId}/parts/sign`, { partNumbers: batch });
    for (const item of data.parts) {
      signedUrls.set(item.partNumber, item.url);
    }
  }

  // Bounded concurrent worker pool
  let cursor = 0;
  async function worker() {
    while (cursor < pendingPartNumbers.length) {
      const idx = cursor;
      cursor += 1;
      const partNumber = pendingPartNumbers[idx];
      const start = (partNumber - 1) * partSizeBytes;
      const end = Math.min(file.size, start + partSizeBytes);
      const blob = file.slice(start, end);
      const url = signedUrls.get(partNumber);

      const etag = await uploadPartWithRetry({
        url,
        blob,
        mode,
        signal,
        onBytes: bytes => {
          partBytesLoaded[partNumber - 1] = bytes;
          emitProgress();
        }
      });

      completedMap.set(partNumber, etag);
      session.completedParts[partNumber] = etag;
      saveResumeState(session);
      emitProgress();
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, Math.max(1, pendingPartNumbers.length)) }, () => worker());
  await Promise.all(workers);

  if (thumbnailBlob) {
    await uploadVideoThumbnail({
      videoId: session.videoId,
      fileOrBlob: thumbnailBlob,
      fileName: thumbnailFileName,
      signal
    });
  }

  const orderedParts = Array.from({ length: totalParts }, (_, i) => ({
    partNumber: i + 1,
    etag: completedMap.get(i + 1)
  }));

  const { data: completed } = await api.post(`/uploads/${uploadId}/complete`, { parts: orderedParts });
  clearResumeState();

  return {
    uploadId,
    video: completed.video,
    jobId: completed.jobId
  };
}

export async function abortMultipartUploadSession(uploadId) {
  clearResumeState();
  if (!uploadId) return;
  await api.delete(`/uploads/${uploadId}`);
}
