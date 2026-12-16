import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Eye,
  Film,
  ImagePlus,
  Pencil,
  Play,
  Plus,
  Settings,
  Trash2,
  Tv,
  UploadCloud
} from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatViews, timeAgo } from '../components/VideoCard';
import StudioAnalytics from '../features/studio/StudioAnalytics';
import VideoEditModal from '../components/VideoEditModal';

export default function Studio() {
  const { user, authLoading } = useAuth();
  const navigate = useNavigate();
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingVideoState, setEditingVideoState] = useState(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      navigate('/login', { state: { from: '/studio' } });
      return;
    }
    api
      .get('/videos/mine')
      .then(({ data }) => setVideos(data.videos || []))
      .catch(e => {
        if (e.response?.status === 401) {
          navigate('/login', { state: { from: '/studio' } });
          return;
        }
        setError(e.response?.data?.message || 'Could not load your videos.');
      })
      .finally(() => setLoading(false));
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!videos.some(v => v.status === 'processing' || v.status === 'queued')) return;
    const timer = setInterval(
      () =>
        api
          .get('/videos/mine')
          .then(({ data }) => setVideos(data.videos || []))
          .catch(() => {}),
      4000
    );
    return () => clearInterval(timer);
  }, [videos]);

  const removeVideo = async video => {
    if (!window.confirm(`Delete "${video.title}" permanently? This also removes its transcoded files.`)) {
      return;
    }
    try {
      await api.delete(`/videos/${video._id}`);
      setVideos(current => current.filter(item => item._id !== video._id));
    } catch (e) {
      setError(e.response?.data?.message || 'Could not delete video.');
    }
  };

  const views = videos.reduce((sum, v) => sum + (v.viewCount || 0), 0);
  const likes = videos.reduce((sum, v) => sum + (v.likes?.length || 0), 0);
  const channelRouteId = user?.channelId || user?.id;

  return (
    <div className="page-wrap studio-page">
      <div className="studio-header">
        <div>
          <div className="eyebrow muted">CREATOR STUDIO / OVERVIEW</div>
          <h1>
            Your corner.
            <br />
            <span>Your audience.</span>
          </h1>
          <p>Make things people want to come back to.</p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
          {channelRouteId && (
            <Link to={`/channel/${channelRouteId}`} className="outline-button">
              <Tv size={16} /> Public channel
            </Link>
          )}
          <Link to="/settings" className="outline-button">
            <Settings size={16} /> Channel settings
          </Link>
          <Link to="/upload" className="primary-button">
            <Plus size={17} /> New upload <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>

      <div className="stats-grid">
        <div className="stat-card">
          <span>
            <Film size={17} /> PUBLISHED VIDEOS
          </span>
          <strong>{videos.length}</strong>
          <small>All your uploads in one place</small>
        </div>
        <div className="stat-card">
          <span>
            <Eye size={17} /> TOTAL VIEWS
          </span>
          <strong>{formatViews(views)}</strong>
          <small>Across your videos</small>
        </div>
        <div className="stat-card">
          <span>♡ TOTAL LIKES</span>
          <strong>{formatViews(likes)}</strong>
          <small>Audience engagement</small>
        </div>
      </div>

      <StudioAnalytics />

      <section className="studio-videos">
        <div className="section-heading">
          <div>
            <div className="eyebrow muted">YOUR LIBRARY</div>
            <h2>Published videos</h2>
          </div>
          <Link to="/upload" className="text-link">
            Upload another ↗
          </Link>
        </div>

        {loading ? (
          <div className="empty-state">
            <div className="loader" />
          </div>
        ) : error ? (
          <div className="form-error">{error}</div>
        ) : videos.length ? (
          <div className="studio-list">
            {videos.map(v => (
              <div className="studio-row" key={v._id}>
                <div className="studio-thumb">
                  {v.thumbnailUrl ? <img src={mediaUrl(v.thumbnailUrl)} alt="" /> : <Film size={22} />}
                  <span className="studio-thumb-play">
                    <Play size={14} fill="currentColor" />
                  </span>
                </div>
                <div className="studio-video-copy">
                  <b>{v.title}</b>
                  <small>
                    {v.category} · {timeAgo(v.createdAt)}
                  </small>
                </div>
                <span className={`status-pill status-${v.status}`}>{v.status}</span>
                <span className="studio-row-views">
                  <Eye size={15} />
                  {formatViews(v.viewCount)}
                </span>
                <button
                  type="button"
                  className="studio-thumb-btn"
                  onClick={() => setEditingVideoState({ video: v, tab: 'details' })}
                >
                  <Pencil size={14} aria-hidden="true" /> Edit
                </button>
                <button
                  type="button"
                  className="studio-thumb-btn"
                  onClick={() => setEditingVideoState({ video: v, tab: 'thumbnail' })}
                >
                  <ImagePlus size={14} aria-hidden="true" /> Thumbnail
                </button>
                <Link to={`/watch/${v._id}`} className="row-link">
                  View ↗
                </Link>
                <button
                  type="button"
                  className="delete-video-button"
                  title="Delete video"
                  aria-label={`Delete ${v.title}`}
                  onClick={() => removeVideo(v)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="studio-empty">
            <div className="empty-icon">
              <UploadCloud size={24} />
            </div>
            <h3>One upload changes everything.</h3>
            <p>Your videos, views, and channel activity will show up here.</p>
            <Link className="primary-button" to="/upload">
              Upload your first video <ArrowUpRight size={16} />
            </Link>
          </div>
        )}
      </section>

      {editingVideoState && (
        <VideoEditModal
          video={editingVideoState.video}
          initialTab={editingVideoState.tab}
          onClose={() => setEditingVideoState(null)}
          onSaved={updatedVideo => {
            setVideos(current =>
              current.map(item =>
                item._id === updatedVideo._id ? { ...item, ...updatedVideo } : item
              )
            );
          }}
        />
      )}
    </div>
  );
}
