import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import { mediaUrl } from '../lib/api';
import SaveToPlaylistMenu from '../features/library/SaveToPlaylistMenu';
import '../features/library/library.css';

const gradients = ['thumb-purple', 'thumb-blue', 'thumb-orange', 'thumb-green'];

export function formatViews(value = 0) {
  return new Intl.NumberFormat('en', {
    notation: value >= 1000 ? 'compact' : 'standard',
    maximumFractionDigits: 1
  }).format(value);
}

export function formatDuration(seconds = 0) {
  if (!seconds) return 'VIDEO';
  const mins = Math.floor(seconds / 60);
  const secs = String(seconds % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function timeAgo(value) {
  const diff = Math.max(0, Date.now() - new Date(value).getTime());
  const days = Math.floor(diff / 86400000);
  if (days < 1) return 'Today';
  if (days === 1) return '1 day ago';
  if (days < 30) return `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} months ago`;
  return `${Math.floor(days / 365)} years ago`;
}

export default function VideoCard({ video, index = 0, rank = null }) {
  const creatorChannelId = video.owner?.channelId || video.owner?._id;
  const creatorPath = creatorChannelId ? `/channel/${creatorChannelId}` : '/';

  return (
    <article className="video-card glass-video-card">
      <Link to={`/watch/${video._id}`} className={`thumbnail ${gradients[index % gradients.length]}`}>
        {video.thumbnailUrl ? (
          <img
            src={mediaUrl(video.thumbnailUrl)}
            alt={video.title}
            loading="lazy"
            width="640"
            height="360"
          />
        ) : video.videoUrl ? (
          <video
            className="thumb-video-preview"
            src={`${mediaUrl(video.videoUrl)}#t=0.5`}
            preload="metadata"
            muted
            playsInline
          />
        ) : (
          <div className="thumb-art">
            <span className="thumb-orbit" />
            <span className="thumb-glyph">
              {video.category === 'Music'
                ? '♫'
                : video.category === 'Gaming'
                  ? '⌘'
                  : video.category === 'Technology'
                    ? '⌁'
                    : '◈'}
            </span>
          </div>
        )}

        <div className="thumb-overlay">
          <span className="thumb-play-pill">
            <Play size={18} fill="currentColor" />
          </span>
        </div>

        {rank ? (
          <span className="rank-badge">
            <span>TOP</span>
            <strong>{rank}</strong>
          </span>
        ) : null}
        <span className="thumb-cat-badge">{video.category || 'Video'}</span>
        <span className="duration">{formatDuration(video.durationSec)}</span>
      </Link>

      <div className="video-meta">
        <Link to={creatorPath} className="creator-avatar" style={{ overflow: 'hidden' }}>
          {video.owner?.avatarUrl ? (
            <img
              src={mediaUrl(video.owner.avatarUrl)}
              alt={video.owner.name || 'Creator'}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            video.owner?.name?.charAt(0).toUpperCase() || 'V'
          )}
        </Link>
        <div className="video-copy">
          <Link to={`/watch/${video._id}`} className="video-title">
            {video.title}
          </Link>
          <Link to={creatorPath} className="video-creator-link">
            {video.owner?.name || 'Vyntra creator'}
          </Link>
          <div className="video-stats">
            {formatViews(video.viewCount)} views <span>·</span> {timeAgo(video.publishedAt || video.createdAt)}
          </div>
        </div>
        {video._id && <SaveToPlaylistMenu videoId={video._id} variant="icon" />}
      </div>
    </article>
  );
}
