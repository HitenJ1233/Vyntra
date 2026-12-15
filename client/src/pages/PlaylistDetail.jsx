import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Film, ListVideo, Play, Trash2 } from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { formatDuration, formatViews, timeAgo } from '../components/VideoCard';
import '../features/library/library.css';

export default function PlaylistDetail() {
  const { playlistId } = useParams();
  const navigate = useNavigate();
  const [playlist, setPlaylist] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api
      .get(`/playlists/${playlistId}`)
      .then(({ data }) => {
        if (alive) setPlaylist(data.playlist);
      })
      .catch(e => {
        if (alive) setError(e.response?.data?.message || 'Could not load playlist.');
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [playlistId]);

  const removeItem = async videoId => {
    setError('');
    try {
      await api.delete(`/playlists/${playlistId}/videos/${videoId}`);
      setPlaylist(prev =>
        prev
          ? {
              ...prev,
              items: prev.items.filter(item => String(item.video?._id) !== String(videoId)),
              videoCount: Math.max(0, (prev.videoCount || 1) - 1)
            }
          : prev
      );
    } catch (e) {
      setError(e.response?.data?.message || 'Could not remove video from playlist.');
    }
  };

  if (loading) {
    return (
      <div className="page-wrap library-page">
        <div className="empty-state">
          <div className="loader" />
          <p>Loading playlist…</p>
        </div>
      </div>
    );
  }

  if (error && !playlist) {
    return (
      <div className="page-wrap library-page">
        <Link to="/playlists" className="back-home">
          <ArrowLeft size={16} /> Back to playlists
        </Link>
        <div className="empty-state">
          <h3>Playlist unavailable</h3>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  const items = playlist?.items || [];
  const firstVideo = items[0]?.video;

  return (
    <div className="page-wrap library-page">
      <Link to="/playlists" className="back-home" style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', marginBottom: '18px', color: '#a5a8b5', fontSize: '13px' }}>
        <ArrowLeft size={16} /> All playlists
      </Link>

      <div className="library-header">
        <div>
          <div className="eyebrow muted">
            <ListVideo size={14} /> {playlist.systemType === 'watch_later' ? 'WATCH LATER' : 'PLAYLIST'}
          </div>
          <h1>{playlist.title}</h1>
          <p>
            {items.length} {items.length === 1 ? 'video' : 'videos'}
            {playlist.description ? ` · ${playlist.description}` : ''}
          </p>
        </div>

        {firstVideo && (
          <button
            type="button"
            className="primary-button"
            onClick={() => navigate(`/watch/${firstVideo._id}?playlist=${playlist._id}`)}
          >
            <Play size={16} fill="currentColor" />
            <span>Play all</span>
          </button>
        )}
      </div>

      {error && <div className="form-error" style={{ marginBottom: '16px' }}>{error}</div>}

      {items.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <ListVideo size={22} />
          </div>
          <h3>This playlist is empty</h3>
          <p>Use the Save button on any video card or Watch page to add videos here.</p>
          <Link to="/" className="primary-button">
            Browse videos
          </Link>
        </div>
      ) : (
        <div className="library-list">
          {items.map(({ video, addedAt }) => {
            const channelId = video.owner?.channelId || video.owner?._id;
            return (
              <div className="library-row" key={video._id}>
                <Link
                  to={`/watch/${video._id}?playlist=${playlist._id}`}
                  className="library-row-thumb"
                >
                  {video.thumbnailUrl ? (
                    <img src={mediaUrl(video.thumbnailUrl)} alt={video.title} loading="lazy" />
                  ) : (
                    <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
                      <Film size={24} />
                    </div>
                  )}
                  <span className="duration">{formatDuration(video.durationSec)}</span>
                </Link>

                <div className="library-row-copy">
                  <Link
                    to={`/watch/${video._id}?playlist=${playlist._id}`}
                    className="library-row-title"
                  >
                    {video.title}
                  </Link>
                  <div className="library-row-meta">
                    <Link to={channelId ? `/channel/${channelId}` : '/'}>
                      {video.owner?.name || 'Vyntra creator'}
                    </Link>
                    <span>·</span>
                    <span>{formatViews(video.viewCount)} views</span>
                    <span>·</span>
                    <span>Added {timeAgo(addedAt)}</span>
                  </div>
                </div>

                <div className="library-row-actions">
                  <Link
                    to={`/watch/${video._id}?playlist=${playlist._id}`}
                    className="outline-button"
                  >
                    Watch
                  </Link>
                  <button
                    type="button"
                    className="library-icon-danger"
                    title="Remove from playlist"
                    onClick={() => removeItem(video._id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
