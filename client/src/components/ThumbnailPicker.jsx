import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Camera,
  Image as ImageIcon,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  UploadCloud
} from 'lucide-react';
import '../features/uploads/thumbnailPicker.css';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_THUMBNAIL_BYTES = 5 * 1024 * 1024;
const MAX_CAPTURE_WIDTH = 1280;

function formatTimestamp(seconds = 0) {
  const safe = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Shared thumbnail selector supporting video frame capture and custom photo upload.
 */
export default function ThumbnailPicker({
  videoSrc = '',
  initialThumbnailUrl = '',
  allowAutoMode = true,
  value,
  onChange,
  disabled = false
}) {
  const videoRef = useRef(null);
  const fileInputRef = useRef(null);
  const generatedPreviewRef = useRef('');

  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [videoError, setVideoError] = useState('');
  const [draggingImage, setDraggingImage] = useState(false);
  const [localError, setLocalError] = useState('');

  const mode = value?.mode || (allowAutoMode ? 'auto' : 'snap');
  const activePreview = value?.previewUrl || initialThumbnailUrl || '';

  const revokeGeneratedPreview = () => {
    if (generatedPreviewRef.current) {
      URL.revokeObjectURL(generatedPreviewRef.current);
      generatedPreviewRef.current = '';
    }
  };

  useEffect(() => {
    return () => revokeGeneratedPreview();
  }, []);

  // Reset preview/playback state when source video changes
  useEffect(() => {
    setDuration(0);
    setCurrentTime(0);
    setIsPlaying(false);
    setVideoReady(false);
    setVideoError('');
    setLocalError('');
  }, [videoSrc]);

  // Attach HLS.js or direct source to the preview video when in "snap" mode
  useEffect(() => {
    const element = videoRef.current;
    if (mode !== 'snap' || !element || !videoSrc) return undefined;

    setVideoError('');
    setVideoReady(false);
    const isHls = videoSrc.includes('.m3u8');
    let hls = null;

    if (isHls && Hls.isSupported()) {
      hls = new Hls({ enableWorker: true, lowLatencyMode: false });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data?.fatal) {
          setVideoError('Could not load video frames for snapping. You can upload a photo instead.');
        }
      });
      hls.loadSource(videoSrc);
      hls.attachMedia(element);
    } else if (isHls && element.canPlayType('application/vnd.apple.mpegurl')) {
      element.src = videoSrc;
    } else {
      element.src = videoSrc;
    }

    return () => {
      if (hls) {
        hls.destroy();
      } else {
        element.removeAttribute('src');
        element.load();
      }
    };
  }, [mode, videoSrc]);

  const setMode = nextMode => {
    setLocalError('');
    if (nextMode === 'auto') {
      revokeGeneratedPreview();
      onChange?.({ mode: 'auto', blob: null, previewUrl: '', fileName: '', timestampSec: 0 });
      return;
    }
    onChange?.({
      ...(value || {}),
      mode: nextMode,
      blob: value?.mode === nextMode ? value.blob : null,
      previewUrl: value?.mode === nextMode ? value.previewUrl : '',
      fileName: value?.mode === nextMode ? value.fileName : '',
      timestampSec: value?.mode === nextMode ? value.timestampSec : 0
    });
  };

  const togglePlay = async () => {
    const element = videoRef.current;
    if (!element || !videoReady) return;
    if (element.paused) {
      await element.play().catch(() => {});
    } else {
      element.pause();
    }
  };

  const seekTo = seconds => {
    const element = videoRef.current;
    if (!element) return;
    const clamped = Math.max(0, Math.min(duration || 0, Number(seconds) || 0));
    element.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const snapCurrentFrame = () => {
    const element = videoRef.current;
    if (!element || !element.videoWidth || !element.videoHeight) {
      setLocalError('Wait for a video frame to load before snapping.');
      return;
    }
    setLocalError('');

    const scale = Math.min(1, MAX_CAPTURE_WIDTH / element.videoWidth);
    const targetW = Math.max(2, Math.round((element.videoWidth * scale) / 2) * 2);
    const targetH = Math.max(2, Math.round((element.videoHeight * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setLocalError('Canvas capture is unavailable in this browser.');
      return;
    }

    try {
      ctx.drawImage(element, 0, 0, targetW, targetH);
      canvas.toBlob(
        blob => {
          if (!blob) {
            setLocalError('Could not capture this frame. Try another moment or upload a photo.');
            return;
          }
          revokeGeneratedPreview();
          const previewUrl = URL.createObjectURL(blob);
          generatedPreviewRef.current = previewUrl;
          onChange?.({
            mode: 'snap',
            blob,
            previewUrl,
            fileName: `frame-${Math.round(element.currentTime)}s.jpg`,
            timestampSec: element.currentTime
          });
        },
        'image/jpeg',
        0.9
      );
    } catch {
      setLocalError(
        'This external video stream blocks browser frame capture. Upload a photo or use your own uploaded videos.'
      );
    }
  };

  const acceptImageFile = imgFile => {
    if (!imgFile) return;
    if (!ALLOWED_IMAGE_TYPES.has(imgFile.type)) {
      setLocalError('Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (imgFile.size > MAX_THUMBNAIL_BYTES) {
      setLocalError('Thumbnail image must be 5 MB or smaller.');
      return;
    }

    setLocalError('');
    revokeGeneratedPreview();
    const previewUrl = URL.createObjectURL(imgFile);
    generatedPreviewRef.current = previewUrl;
    onChange?.({
      mode: 'upload',
      blob: imgFile,
      previewUrl,
      fileName: imgFile.name,
      timestampSec: 0
    });
  };

  const isRemoteVideo = Boolean(videoSrc && /^https?:\/\//i.test(videoSrc));

  const previewStatusText =
    mode === 'auto'
      ? 'Auto frame'
      : value?.blob && mode === 'snap'
        ? `Snap · ${formatTimestamp(value.timestampSec)}`
        : value?.blob && mode === 'upload'
          ? 'Custom photo'
          : initialThumbnailUrl
            ? 'Current'
            : 'Not captured yet';

  return (
    <div className="thumb-picker">
      <div className="thumb-mode-tabs" role="tablist" aria-label="Thumbnail source">
        {allowAutoMode && (
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'auto'}
            className={`thumb-mode-tab${mode === 'auto' ? ' is-active' : ''}`}
            disabled={disabled}
            onClick={() => setMode('auto')}
          >
            <Sparkles size={14} /> Auto from video
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'snap'}
          className={`thumb-mode-tab${mode === 'snap' ? ' is-active' : ''}`}
          disabled={disabled}
          onClick={() => setMode('snap')}
        >
          <Camera size={14} /> Snap from video
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'upload'}
          className={`thumb-mode-tab${mode === 'upload' ? ' is-active' : ''}`}
          disabled={disabled}
          onClick={() => setMode('upload')}
        >
          <ImageIcon size={14} /> Upload photo
        </button>
      </div>

      {mode === 'auto' ? (
        <div className="thumb-auto-banner">
          <Sparkles size={18} />
          <span>
            Vyntra will extract a thumbnail frame automatically when processing finishes, or switch tabs to snap a specific frame or upload your own cover image.
          </span>
        </div>
      ) : (
        <div className="thumb-workspace">
          {mode === 'snap' ? (
            <div className="thumb-stage-box">
              <div className="thumb-video-frame">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  preload="metadata"
                  crossOrigin={isRemoteVideo ? 'anonymous' : undefined}
                  onLoadedMetadata={e => {
                    const dur = Number(e.currentTarget.duration);
                    setDuration(Number.isFinite(dur) ? dur : 0);
                  }}
                  onLoadedData={e => {
                    if (e.currentTarget.videoWidth > 0) setVideoReady(true);
                  }}
                  onCanPlay={e => {
                    if (e.currentTarget.videoWidth > 0) setVideoReady(true);
                  }}
                  onTimeUpdate={e => setCurrentTime(e.currentTarget.currentTime || 0)}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onError={() =>
                    setVideoError(
                      'Browser preview cannot decode this video format. Switch to "Upload photo" instead.'
                    )
                  }
                />
                {(!videoSrc || videoError) && (
                  <div className="thumb-video-unavailable">
                    <Camera size={22} aria-hidden="true" />
                    <span>
                      {videoError ||
                        (allowAutoMode
                          ? 'Choose a video file above to scrub and snap a frame.'
                          : 'Video playback will be available to snap once processing finishes.')}
                    </span>
                  </div>
                )}
              </div>

              <div className="thumb-scrub-row">
                <button
                  type="button"
                  className="thumb-play-btn"
                  aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
                  disabled={!videoReady || disabled}
                  onClick={togglePlay}
                >
                  {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                </button>
                <input
                  type="range"
                  className="thumb-scrubber"
                  aria-label="Seek video frame"
                  min={0}
                  max={duration > 0 ? duration : 0}
                  step={0.1}
                  value={Math.min(currentTime, duration || 0)}
                  disabled={!videoReady || duration <= 0 || disabled}
                  onChange={e => seekTo(e.target.value)}
                />
                <span className="thumb-time-readout">
                  {formatTimestamp(currentTime)} / {formatTimestamp(duration)}
                </span>
              </div>

              <div className="thumb-snap-controls">
                <div className="thumb-presets" aria-label="Quick timeline jumps">
                  {[0.1, 0.25, 0.5, 0.75].map(ratio => (
                    <button
                      key={ratio}
                      type="button"
                      className="thumb-preset-btn"
                      disabled={!videoReady || duration <= 0 || disabled}
                      onClick={() => seekTo(duration * ratio)}
                    >
                      {Math.round(ratio * 100)}%
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="thumb-action-btn"
                  disabled={!videoReady || disabled}
                  onClick={snapCurrentFrame}
                >
                  <Camera size={15} /> Snap this frame
                </button>
              </div>
            </div>
          ) : (
            <div
              className={`thumb-upload-drop${draggingImage ? ' is-dragging' : ''}`}
              onDragOver={e => {
                e.preventDefault();
                setDraggingImage(true);
              }}
              onDragLeave={() => setDraggingImage(false)}
              onDrop={e => {
                e.preventDefault();
                setDraggingImage(false);
                acceptImageFile(e.dataTransfer.files?.[0]);
              }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                disabled={disabled}
                onChange={e => acceptImageFile(e.target.files?.[0])}
              />
              <UploadCloud size={24} />
              <strong>{value?.mode === 'upload' && value.fileName ? value.fileName : 'Drop a cover photo here'}</strong>
              <small>JPG, PNG, or WebP · Recommended 1280×720 · Max 5 MB</small>
              <button
                type="button"
                className="outline-button"
                disabled={disabled}
                onClick={() => fileInputRef.current?.click()}
              >
                {value?.mode === 'upload' && value.blob ? 'Choose different photo' : 'Choose photo'}
              </button>
            </div>
          )}

          <div className="thumb-preview-card">
            <div className="thumb-preview-head">
              <span>Selected cover</span>
              <span className={`thumb-preview-badge${value?.blob ? ' is-custom' : ''}`}>
                {previewStatusText}
              </span>
            </div>

            <div className="thumb-preview-frame">
              {activePreview ? (
                <img src={activePreview} alt="Selected thumbnail preview" width="640" height="360" />
              ) : (
                <div className="thumb-preview-empty">
                  <ImageIcon size={20} aria-hidden="true" />
                  <span>
                    {mode === 'snap'
                      ? 'Scrub to a moment and click “Snap this frame”'
                      : 'Choose an image file to preview it here'}
                  </span>
                </div>
              )}
            </div>

            {value?.blob && (
              <button
                type="button"
                className="thumb-reset-btn"
                disabled={disabled}
                onClick={() => setMode(allowAutoMode ? 'auto' : mode)}
              >
                <RotateCcw size={13} aria-hidden="true" /> {allowAutoMode ? 'Reset to auto thumbnail' : 'Clear selection'}
              </button>
            )}
          </div>
        </div>
      )}

      {localError && (
        <div className="form-error" role="alert" aria-live="polite">
          {localError}
        </div>
      )}
    </div>
  );
}
