import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookmarkPlus, Check, Clock, Plus, X } from 'lucide-react';
import api from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import './library.css';

export default function SaveToPlaylistMenu({ videoId, variant = 'icon' }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const anchorRef = useRef(null);

  const [open, setOpen] = useState(false);
  const [playlists, setPlaylists] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const onPointer = e => {
      if (anchorRef.current && !anchorRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = e => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const loadPlaylists = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/playlists');
      setPlaylists(data.playlists || []);
    } catch (e) {
      setError(e.response?.data?.message || 'Could not load playlists.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleOpen = e => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      navigate('/login');
      return;
    }
    const next = !open;
    setOpen(next);
    if (next) {
      loadPlaylists();
    }
  };

  const toggleVideoInPlaylist = async playlist => {
    const pid = playlist._id;
    const isIn = (playlist.videoIds || []).some(id => String(id) === String(videoId));
    setBusyId(pid);
    setError('');
    try {
      const { data } = isIn
        ? await api.delete(`/playlists/${pid}/videos/${videoId}`)
        : await api.post(`/playlists/${pid}/videos/${videoId}`);
      if (data?.playlist) {
        setPlaylists(prev => prev.map(item => (item._id === pid ? data.playlist : item)));
      }
    } catch (e) {
      setError(e.response?.data?.message || 'Could not update playlist.');
    } finally {
      setBusyId('');
    }
  };

  const handleCreatePlaylist = async e => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || creating) return;
    setCreating(true);
    setError('');
    try {
      const { data: created } = await api.post('/playlists', { title });
      const createdPlaylist = created?.playlist;
      if (createdPlaylist?._id) {
        const { data: added } = await api.post(
          `/playlists/${createdPlaylist._id}/videos/${videoId}`
        );
        const finalPlaylist = added?.playlist || createdPlaylist;
        setPlaylists(prev => [...prev, finalPlaylist]);
        setNewTitle('');
      }
    } catch (e) {
      setError(e.response?.data?.message || 'Could not create playlist.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div ref={anchorRef} className="save-menu-anchor">
      {variant === 'toolbar' ? (
        <button type="button" className="save-toolbar-btn" onClick={handleToggleOpen}>
          <BookmarkPlus size={16} />
          <span>Save</span>
        </button>
      ) : (
        <button
          type="button"
          className="save-icon-btn"
          title="Save to playlist or Watch Later"
          aria-label="Save to playlist or Watch Later"
          onClick={handleToggleOpen}
        >
          <BookmarkPlus size={16} />
        </button>
      )}

      {open && (
        <div
          className="save-popover"
          role="dialog"
          aria-label="Save to playlist"
          onClick={e => e.stopPropagation()}
        >
          <div className="save-popover-head">
            <span>Save to…</span>
            <button type="button" aria-label="Close" onClick={() => setOpen(false)}>
              <X size={14} />
            </button>
          </div>

          {loading ? (
            <div style={{ padding: '16px', display: 'grid', placeItems: 'center' }}>
              <div className="loader" />
            </div>
          ) : (
            <div className="save-popover-list">
              {playlists.map(pl => {
                const checked = (pl.videoIds || []).some(id => String(id) === String(videoId));
                return (
                  <button
                    key={pl._id}
                    type="button"
                    className="save-playlist-option"
                    disabled={busyId === pl._id}
                    onClick={() => toggleVideoInPlaylist(pl)}
                  >
                    <span className="save-playlist-option-left">
                      <span className={`save-check-box${checked ? ' is-checked' : ''}`}>
                        {checked && <Check size={11} />}
                      </span>
                      {pl.systemType === 'watch_later' && <Clock size={13} />}
                      <span>{pl.title}</span>
                    </span>
                    <small style={{ color: '#7c808f' }}>{pl.videoCount ?? 0}</small>
                  </button>
                );
              })}
            </div>
          )}

          {error && (
            <p style={{ color: '#ff9fa8', fontSize: '11px', margin: '8px 0 0' }}>{error}</p>
          )}

          <form className="save-new-form" onSubmit={handleCreatePlaylist}>
            <input
              value={newTitle}
              onChange={e => setNewTitle(e.target.value)}
              placeholder="New playlist name"
              maxLength={100}
            />
            <button type="submit" disabled={!newTitle.trim() || creating} title="Create & save">
              <Plus size={13} style={{ display: 'inline' }} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
