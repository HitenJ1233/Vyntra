import { AlertCircle, CheckCircle2, Loader2, RefreshCw, XCircle } from 'lucide-react';
import './uploads.css';

const STAGE_LABELS = {
  queued: 'Queued for transcoding',
  probing: 'Inspecting source video (ffprobe)',
  transcoding_360p: 'Transcoding 360p HLS rendition',
  transcoding_480p: 'Transcoding 480p HLS rendition',
  transcoding_720p: 'Transcoding 720p HLS rendition',
  packaging: 'Packaging master playlist & thumbnail',
  uploading: 'Uploading HLS assets to Cloudflare R2',
  ready: 'Ready for signed HLS playback',
  failed: 'Transcoding failed'
};

const STAGE_STEPS = ['queued', 'probing', 'transcoding', 'uploading', 'ready'];

function resolveStepIndex(stage) {
  if (!stage || stage === 'queued') return 0;
  if (stage === 'probing') return 1;
  if (stage.startsWith('transcoding') || stage === 'packaging') return 2;
  if (stage === 'uploading') return 3;
  if (stage === 'ready') return 4;
  return 0;
}

export default function ProcessingStatusPanel({
  status,
  stage,
  progress = 0,
  error = '',
  retrying = false,
  onRetry,
  onWatch,
  onUploadAnother
}) {
  const activeStep = resolveStepIndex(stage);
  const label = STAGE_LABELS[stage] || STAGE_LABELS[status] || 'Processing video';
  const isReady = status === 'ready';
  const isFailed = status === 'failed';

  return (
    <div className="processing-status-card">
      <div className="processing-header">
        {isReady ? (
          <CheckCircle2 size={42} className="status-icon ready" />
        ) : isFailed ? (
          <XCircle size={42} className="status-icon failed" />
        ) : (
          <Loader2 size={42} className="status-icon spinning" />
        )}
        <div className="eyebrow muted">
          {isReady ? 'PIPELINE COMPLETE' : isFailed ? 'PIPELINE ERROR' : 'TRANSCODING IN PROGRESS'}
        </div>
        <h1>
          {isReady
            ? 'Your video is ready.'
            : isFailed
              ? 'Processing failed.'
              : 'Building adaptive HLS streams.'}
        </h1>
        <p className="muted-text">{label}</p>
      </div>

      {!isFailed && (
        <div className="processing-progress-wrap">
          <div className="progress-label">
            <span>{label}</span>
            <strong>{progress}%</strong>
          </div>
          <div className="progress-track">
            <div style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
          </div>
          <div className="stage-pills">
            {STAGE_STEPS.map((stepName, idx) => (
              <span
                key={stepName}
                className={`stage-pill ${idx < activeStep || isReady ? 'done' : idx === activeStep ? 'active' : ''}`}
              >
                {stepName}
              </span>
            ))}
          </div>
        </div>
      )}

      {isFailed && error && (
        <div className="processing-error-box">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      <div className="success-actions">
        {isReady && (
          <button className="primary-button" type="button" onClick={onWatch}>
            Watch video
          </button>
        )}
        {isFailed && onRetry && (
          <button className="primary-button" type="button" disabled={retrying} onClick={onRetry}>
            <RefreshCw size={16} /> {retrying ? 'Re-queuing…' : 'Retry transcoding'}
          </button>
        )}
        <button className="outline-button" type="button" onClick={onUploadAnother}>
          Upload another
        </button>
      </div>
    </div>
  );
}
