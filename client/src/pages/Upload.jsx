import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, FileVideo, UploadCloud, X } from 'lucide-react';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  uploadVideoMultipart,
  abortMultipartUploadSession
} from '../features/uploads/multipartUploader';
import ProcessingStatusPanel from '../features/uploads/ProcessingStatusPanel';
import ThumbnailPicker from '../components/ThumbnailPicker';
import '../features/uploads/uploads.css';

const categories = ['Technology', 'Gaming', 'Music', 'Education', 'Lifestyle', 'Travel', 'Comedy', 'Other'];
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const DEFAULT_THUMBNAIL_SELECTION = { mode: 'auto', blob: null, previewUrl: '', fileName: '', timestampSec: 0 };

export default function UploadPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const abortControllerRef = useRef(null);

  const [file, setFile] = useState(null);
  const [localVideoUrl, setLocalVideoUrl] = useState('');
  const [thumbnailSelection, setThumbnailSelection] = useState(DEFAULT_THUMBNAIL_SELECTION);
  const [dragging, setDragging] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', category: 'Technology', tags: '' });
  const [uploadState, setUploadState] = useState({ percent: 0, completedParts: 0, totalParts: 0 });
  const [activeUploadId, setActiveUploadId] = useState('');
  const [busy, setBusy] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [uploadedVideo, setUploadedVideo] = useState(null);
  const [statusInfo, setStatusInfo] = useState({ status: 'queued', stage: 'queued', progress: 0, error: '' });

  useEffect(() => {
    if (!file) {
      setLocalVideoUrl('');
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setLocalVideoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const choose = f => {
    if (!f) return;
    if (!f.type.startsWith('video/')) {
      setError('Choose a video file, not an image or document.');
      return;
    }
    if (f.size > MAX_UPLOAD_BYTES) {
      setError('File is larger than the 2 GB limit.');
      return;
    }
    setError('');
    setFile(f);
    setThumbnailSelection(prev => (prev.mode === 'upload' ? prev : DEFAULT_THUMBNAIL_SELECTION));
  };

  useEffect(() => {
    if (!done || !uploadedVideo?._id) return;
    if (statusInfo.status === 'ready' || statusInfo.status === 'failed') return;

    let cancelled = false;
    const check = async () => {
      try {
        const { data } = await api.get(`/videos/${uploadedVideo._id}/status`);
        if (!cancelled) {
          setStatusInfo({
            status: data.status,
            stage: data.stage || data.status,
            progress: data.progress ?? 0,
            error: data.error || ''
          });
          if (data.video) setUploadedVideo(data.video);
        }
      } catch {
        // Keep polling; transient network errors should not break status view.
      }
    };

    check();
    const timer = setInterval(check, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [done, uploadedVideo?._id, statusInfo.status]);

  const submit = async e => {
    e.preventDefault();
    if (!user) return navigate('/login', { state: { from: '/upload' } });
    if (!file) return setError('Choose a video before publishing.');
    if (thumbnailSelection.mode !== 'auto' && !thumbnailSelection.blob) {
      return setError('Capture a frame from the video or upload a cover photo, or switch thumbnail mode to Auto.');
    }

    setBusy(true);
    setError('');
    setUploadState({ percent: 0, completedParts: 0, totalParts: 0 });
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await uploadVideoMultipart({
        file,
        metadata: form,
        thumbnailBlob: thumbnailSelection.blob,
        thumbnailFileName: thumbnailSelection.fileName,
        signal: controller.signal,
        onSessionCreated: ({ uploadId, totalParts }) => {
          setActiveUploadId(uploadId);
          setUploadState(prev => ({ ...prev, totalParts }));
        },
        onProgress: progress => setUploadState(progress)
      });

      setUploadedVideo(result.video);
      setStatusInfo({
        status: result.video?.status || 'queued',
        stage: result.video?.processingStage || 'queued',
        progress: result.video?.processingProgress || 0,
        error: ''
      });
      setDone(true);
    } catch (err) {
      if (err.name === 'AbortError') {
        setError('Upload cancelled.');
      } else {
        setError(err.response?.data?.message || err.message || 'Upload failed. Check the server and try again.');
      }
    } finally {
      setBusy(false);
      abortControllerRef.current = null;
    }
  };

  const handleCancelUpload = async () => {
    abortControllerRef.current?.abort();
    if (activeUploadId) {
      await abortMultipartUploadSession(activeUploadId).catch(() => {});
      setActiveUploadId('');
    }
    setBusy(false);
  };

  const handleRetryTranscode = async () => {
    if (!uploadedVideo?._id) return;
    setRetrying(true);
    try {
      await api.post(`/videos/${uploadedVideo._id}/retry`);
      setStatusInfo({ status: 'queued', stage: 'queued', progress: 0, error: '' });
    } catch (err) {
      setStatusInfo(prev => ({
        ...prev,
        error: err.response?.data?.message || 'Could not retry transcode job.'
      }));
    } finally {
      setRetrying(false);
    }
  };

  const resetForm = () => {
    setDone(false);
    setFile(null);
    setThumbnailSelection(DEFAULT_THUMBNAIL_SELECTION);
    setUploadedVideo(null);
    setActiveUploadId('');
    setUploadState({ percent: 0, completedParts: 0, totalParts: 0 });
    setStatusInfo({ status: 'queued', stage: 'queued', progress: 0, error: '' });
    setError('');
  };

  if (done) {
    return (
      <div className="page-wrap upload-page">
        <ProcessingStatusPanel
          status={statusInfo.status}
          stage={statusInfo.stage}
          progress={statusInfo.progress}
          error={statusInfo.error}
          retrying={retrying}
          onRetry={handleRetryTranscode}
          onWatch={() => uploadedVideo?._id && navigate(`/watch/${uploadedVideo._id}`)}
          onUploadAnother={resetForm}
        />
      </div>
    );
  }

  return (
    <div className="page-wrap upload-page">
      <Link className="back-home" to="/"><ArrowLeft size={16} /> Back to explore</Link>
      <div className="upload-heading">
        <div className="eyebrow muted"><UploadCloud size={14} /> CREATOR STUDIO</div>
        <h1>Put something<br /><span>out into the world.</span></h1>
        <p>Direct-to-Cloudflare R2 multipart upload with background HLS transcoding.</p>
      </div>

      <form className="upload-layout" onSubmit={submit}>
        <div className="upload-main">
          <div
            className={`dropzone ${dragging ? 'dragging' : ''} ${file ? 'has-file' : ''}`}
            onDragOver={e => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={e => { e.preventDefault(); setDragging(false); choose(e.dataTransfer.files?.[0]); }}
          >
            <input id="video-file" type="file" accept="video/*" onChange={e => choose(e.target.files?.[0])} hidden />
            {file ? (
              <>
                <div className="file-icon"><FileVideo size={28} /></div>
                <h3>{file.name}</h3>
                <p>{(file.size / (1024 * 1024)).toFixed(1)} MB · Ready for multipart upload</p>
                {!busy && (
                  <button
                    className="remove-file"
                    type="button"
                    onClick={() => {
                      setFile(null);
                      setThumbnailSelection(prev => (prev.mode === 'upload' ? prev : DEFAULT_THUMBNAIL_SELECTION));
                    }}
                  >
                    <X size={14} /> Remove file
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="drop-icon"><UploadCloud size={27} /></div>
                <h3>Drag your video here</h3>
                <p>MP4, WebM, or another browser-supported video format</p>
                <label htmlFor="video-file" className="outline-button">Choose a file</label>
                <small>Maximum file size: 2 GB</small>
              </>
            )}
          </div>

          {busy && (
            <div className="progress-panel">
              <div className="multipart-progress-header">
                <span>Uploading chunks directly to Cloudflare R2</span>
                <strong>{uploadState.percent}%</strong>
              </div>
              <div className="progress-track">
                <div style={{ width: `${uploadState.percent}%` }} />
              </div>
              <div className="multipart-meta">
                <span>
                  Parts completed: {uploadState.completedParts} / {uploadState.totalParts || '…'}
                </span>
                <button type="button" className="cancel-upload-btn" onClick={handleCancelUpload}>
                  <X size={14} /> Cancel upload
                </button>
              </div>
            </div>
          )}

          <div className="form-panel">
            <div className="panel-title">Video details <span>01 / 03</span></div>
            <label className="field-label">
              Title <span>Required</span>
              <input
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                required
                maxLength={120}
                placeholder="Give your video a title people will remember"
              />
            </label>
            <label className="field-label">
              Description
              <textarea
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                maxLength={3000}
                rows={5}
                placeholder="What is this video about? Add context for your audience."
              />
            </label>
            <div className="form-two-col">
              <label className="field-label">
                Category
                <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                  {categories.map(c => <option key={c}>{c}</option>)}
                </select>
              </label>
              <label className="field-label">
                Tags <span>Comma separated</span>
                <input
                  value={form.tags}
                  onChange={e => setForm({ ...form, tags: e.target.value })}
                  placeholder="react, design, tutorial"
                />
              </label>
            </div>
          </div>

          <div className="form-panel">
            <div className="panel-title">Thumbnail cover <span>02 / 03</span></div>
            <ThumbnailPicker
              videoSrc={localVideoUrl}
              allowAutoMode
              value={thumbnailSelection}
              onChange={setThumbnailSelection}
              disabled={busy}
            />
          </div>
        </div>

        <aside className="upload-side">
          <div className="side-info-card">
            <div className="eyebrow muted">BEFORE YOU PUBLISH</div>
            <h3>Make it worth the click.</h3>
            <ul>
              <li>Use a clear, specific title.</li>
              <li>Explain what viewers will learn or see.</li>
              <li>Choose the closest category.</li>
              <li>Only upload content you have permission to share.</li>
            </ul>
          </div>
          <div className="side-info-card technical-card">
            <div className="eyebrow muted">PIPELINE STATUS</div>
            <div className="pipeline-step active">
              <span>1</span>
              <div><b>Multipart R2 Upload</b><small>Presigned direct-to-R2 chunks</small></div>
            </div>
            <div className="pipeline-step active">
              <span>2</span>
              <div><b>BullMQ + FFmpeg Worker</b><small>ffprobe · 360p / 480p / 720p HLS</small></div>
            </div>
            <div className="pipeline-step active">
              <span>3</span>
              <div><b>Signed R2 Delivery</b><small>Private R2 + HMAC signed playlists</small></div>
            </div>
          </div>
          <button className="primary-button publish-button" disabled={busy || !user}>
            {busy ? 'Uploading…' : 'Publish video'} <ArrowUpRight size={17} />
          </button>
          {!user && <p className="muted-text">You must sign in before publishing.</p>}
          {error && <div className="form-error">{error}</div>}
        </aside>
      </form>
    </div>
  );
}
