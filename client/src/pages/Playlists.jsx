import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, ListVideo, Lock, Plus, Trash2, Globe } from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import '../features/library/library.css';

export default function Playlists() {
  const [playlists, setPlaylists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState('private');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .get('/playlists')
      .then(({ data }) => {
        if (alive) setPlaylists(data.playlists || []);
      })
      .catch(e => {
        if (alive) setError(e.response?.data?.message || 'Could not load playlists.');
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const handleCreate = async e => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || creating) return;
    setCreating(true);
    setError('');
    try {
      const { data } = await api.post('/playlists', {
        title: cleanTitle,
        description: description.trim(),
        visibility
      });
      if (data?.playlist) {
        setPlaylists(prev => [...prev, data.playlist]);
        setTitle('');
        setDescription('');
        setVisibility('private');
        setShowCreate(false);
      }
    } catch (e) {
      setError(e.response?.data?.message || 'Could not create playlist.');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async playlist => {
    if (!window.confirm(`Delete playlist "${playlist.title}"?`)) return;
    setError('');
    try {
      await api.delete(`/playlists/${playlist._id}`);
      setPlaylists(prev => prev.filter(p => p._id !== playlist._id));
    } catch (e) {
      setError(e.response?.data?.message || 'Could not delete playlist.');
    }
  };

  return (
    <div className="page-wrap library-page">
      <div className="library-header">
        <div>
          <div className="eyebrow muted">
            <ListVideo size={14} /> YOUR LIBRARY
          </div>
          <h1>Playlists &amp; Watch Later</h1>
          <p>Organize tutorials, inspiration, and saved videos into collections.</p>
        </div>

        <button
          type="button"
          className="primary-button"
          onClick={() => setShowCreate(prev => !prev)}
        >
          <Plus size={16} />
          <span>{showCreate ? 'Close' : 'New playlist'}</span>
        </button>
      </div>

      {showCreate && (
        <form className="playlist-create-card" onSubmit={handleCreate}>
          <input
            value={title}
            onChange={e => setTitle(e.target.value)}
            placeholder="Playlist title"
            required
            maxLength={100}
          />
          <input
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="Short description (optional)"
            maxLength={500}
          />
          <select value={visibility} onChange={e => setVisibility(e.target.value)}>
            <option value="private">Private</option>
            <option value="public">Public</option>
          </select>
          <button type="submit" className="primary-button" disabled={!title.trim() || creating}>
            {creating ? 'Creating…' : 'Create'}
          </button>
        </form>
      )}

      {error && <div className="form-error" style={{ marginBottom: '18px' }}>{error}</div>}

      {loading ? (
        <div className="empty-state">
          <div className="loader" />
          <p>Loading your playlists…</p>
        </div>
      ) : playlists.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon">
            <ListVideo size={22} />
          </div>
          <h3>No playlists yet</h3>
          <p>Save any video to Watch Later or create a custom playlist.</p>
        </div>
      ) : (
        <div className="playlists-grid">
          {playlists.map(pl => (
            <article className="playlist-card" key={pl._id}>
              <Link to={`/playlists/${pl._id}`} className="playlist-cover">
                {pl.coverThumbnailUrl ? (
                  <img src={mediaUrl(pl.coverThumbnailUrl)} alt={pl.title} loading="lazy" />
                ) : pl.systemType === 'watch_later' ? (
                  <Clock size={38} style={{ color: '#ff525c' }} />
                ) : (
                  <ListVideo size={38} style={{ color: '#9ca0ae' }} />
                )}

                {pl.systemType === 'watch_later' && (
                  <span className="playlist-system-badge">WATCH LATER</span>
                )}
                <span className="playlist-count-badge">
                  <ListVideo size={12} /> {pl.videoCount ?? 0}{' '}
                  {pl.videoCount === 1 ? 'video' : 'videos'}
                </span>
              </Link>

              <div className="playlist-card-body">
                <div style={{ minWidth: 0 }}>
                  <Link to={`/playlists/${pl._id}`} className="playlist-card-title">
                    {pl.title}
                  </Link>
                  <div className="playlist-card-meta">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      {pl.visibility === 'public' ? <Globe size={11} /> : <Lock size={11} />}
                      {pl.visibility === 'public' ? 'Public' : 'Private'}
                    </span>
                    {pl.description ? ` · ${pl.description}` : ''}
                  </div>
                </div>

                {!pl.isSystem && (
                  <button
                    type="button"
                    className="library-icon-danger"
                    title="Delete playlist"
                    aria-label={`Delete ${pl.title}`}
                    onClick={() => handleDelete(pl)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
