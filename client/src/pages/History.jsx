import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Film, History as HistoryIcon, Play, Trash2 } from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { formatDuration, formatViews, timeAgo } from '../components/VideoCard';
import '../features/library/library.css';

export default function History({ search = '' }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .get('/history')
      .then(({ data }) => {
        if (alive) setEntries(data.history || []);
      })
      .catch(e => {
        if (alive) setError(e.response?.data?.message || 'Could not load watch history.');
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      item =>
        item.video?.title?.toLowerCase().includes(q) ||
        item.video?.owner?.name?.toLowerCase().includes(q) ||
        item.video?.category?.toLowerCase().includes(q)
    );
  }, [entries, search]);

  const removeEntry = async videoId => {
    setError('');
    try {
      await api.delete(`/history/${videoId}`);
      setEntries(prev => prev.filter(item => String(item.video?._id) !== String(videoId)));
    } catch (e) {
      setError(e.response?.data?.message || 'Could not remove item.');
    }
  };

  const clearAll = async () => {
    if (!entries.length) return;
    if (!window.confirm('Clear your entire watch history?')) return;
    setClearing(true);
    setError('');
    try {
      await api.delete('/history');
      setEntries([]);
    } catch (e) {
      setError(e.response?.data?.message || 'Could not clear watch history.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="page-wrap library-page">
      <div className="library-header">
        <div>
          <div className="eyebrow muted">
            <HistoryIcon size={14} /> VIEWER ACTIVITY
          </div>
          <h1>Watch History</h1>
          <p>Pick up right where you left off across any video.</p>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            className="outline-button"
            onClick={clearAll}
            disabled={clearing}
          >
            <Trash2 size={15} />
            <span>{clearing ? 'Clearing…' : 'Clear watch history'}</span>
          </button>
        )}
      </div>

      {error && <div className="form-error" style={{ marginBottom: '16px' }}>{error}</div>}

      {loading ? (
        <div className="empty-state">
          <div className="loader" />
          <p>Loading watch history…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <HistoryIcon size={22} />
          </div>
          <h3>{search ? 'No matching history entries' : 'Your watch history is clear'}</h3>
          <p>
            {search
              ? 'Try another search query.'
              : 'Videos you watch will show up here with saved resume timestamps.'}
          </p>
          <Link to="/" className="primary-button">
            Explore videos
          </Link>
        </div>
      ) : (
        <div className="library-list">
          {filtered.map(entry => {
            const video = entry.video;
            const channelId = video.owner?.channelId || video.owner?._id;
            const dur = entry.durationSec || video.durationSec || 0;
            const pct = dur > 0 ? Math.min(100, Math.round((entry.lastPositionSec / dur) * 100)) : 0;

            return (
              <div className="library-row" key={entry._id}>
                <Link to={`/watch/${video._id}`} className="library-row-thumb">
                  {video.thumbnailUrl ? (
                    <img src={mediaUrl(video.thumbnailUrl)} alt={video.title} loading="lazy" />
                  ) : (
                    <div style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
                      <Film size={24} />
                    </div>
                  )}
                  <span className="duration">{formatDuration(dur)}</span>
                  {pct > 0 && (
                    <div className="history-progress-track">
                      <div className="history-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  )}
                </Link>

                <div className="library-row-copy">
                  <Link to={`/watch/${video._id}`} className="library-row-title">
                    {video.title}
                  </Link>
                  <div className="library-row-meta">
                    <Link to={channelId ? `/channel/${channelId}` : '/'}>
                      {video.owner?.name || 'Vyntra creator'}
                    </Link>
                    <span>·</span>
                    <span>{formatViews(video.viewCount)} views</span>
                    <span>·</span>
                    <span>Watched {timeAgo(entry.watchedAt)}</span>
                    {entry.lastPositionSec > 5 && (
                      <span className="resume-pill">
                        <Play size={10} fill="currentColor" />
                        Resume at {formatDuration(Math.floor(entry.lastPositionSec))}
                      </span>
                    )}
                  </div>
                </div>

                <div className="library-row-actions">
                  <Link to={`/watch/${video._id}`} className="outline-button">
                    {entry.lastPositionSec > 5 ? 'Resume' : 'Watch'}
                  </Link>
                  <button
                    type="button"
                    className="library-icon-danger"
                    title="Remove from history"
                    onClick={() => removeEntry(video._id)}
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
