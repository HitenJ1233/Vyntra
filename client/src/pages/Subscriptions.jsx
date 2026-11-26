import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Bell, Tv } from 'lucide-react';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import VideoCard from '../components/VideoCard';

export default function Subscriptions({ search = '' }) {
  const { user, authLoading } = useAuth();
  const [videos, setVideos] = useState([]);
  const [channels, setChannels] = useState([]);
  const [selectedChannel, setSelectedChannel] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError('');
    Promise.all([api.get('/videos/subscriptions'), api.get('/auth/subscriptions')])
      .then(([vRes, cRes]) => {
        if (!alive) return;
        setVideos(vRes.data.videos || []);
        setChannels(cRes.data.channels || []);
      })
      .catch(e => {
        if (alive) setError(e.response?.data?.message || 'Could not load subscriptions.');
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [user, authLoading]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return videos.filter(v => {
      const matchChannel = selectedChannel === 'all' || String(v.owner?._id) === String(selectedChannel);
      const matchSearch =
        !q ||
        v.title?.toLowerCase().includes(q) ||
        v.owner?.name?.toLowerCase().includes(q) ||
        v.category?.toLowerCase().includes(q);
      return matchChannel && matchSearch;
    });
  }, [videos, selectedChannel, search]);

  if (!authLoading && !user) {
    return (
      <div className="page-wrap catalog-top-spaced">
        <div className="empty-state subscription-gate">
          <div className="empty-icon">
            <Tv size={22} />
          </div>
          <h3>Sign in to see your subscriptions</h3>
          <p>Follow creators you love and catch all of their latest uploads in one place.</p>
          <Link className="primary-button" to="/login" state={{ from: '/subscriptions' }}>
            Sign in <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page-wrap catalog-top-spaced subscriptions-page">
      <div className="section-heading">
        <div>
          <div className="eyebrow muted">
            <Bell size={14} /> YOUR FEED
          </div>
          <h2>Subscriptions</h2>
          <p>Latest uploads from creators you follow.</p>
        </div>
        <Link to="/trending" className="outline-button">
          Discover creators <ArrowUpRight size={15} />
        </Link>
      </div>

      {channels.length > 0 && (
        <div className="category-row">
          <button
            type="button"
            className={`category-chip ${selectedChannel === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedChannel('all')}
          >
            All Channels ({channels.length})
          </button>
          {channels.map(ch => (
            <button
              key={ch._id}
              type="button"
              className={`category-chip ${selectedChannel === ch._id ? 'active' : ''}`}
              onClick={() => setSelectedChannel(ch._id)}
            >
              {ch.name}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="empty-state">
          <div className="loader" />
          <p>Loading your subscription feed…</p>
        </div>
      ) : error ? (
        <div className="form-error">{error}</div>
      ) : filtered.length ? (
        <div className="video-grid">
          {filtered.map((v, i) => (
            <VideoCard key={v._id} video={v} index={i} />
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-icon">
            <Bell size={22} />
          </div>
          <h3>{channels.length ? 'No uploads from this channel yet' : 'No subscriptions yet'}</h3>
          <p>
            {channels.length
              ? 'Try selecting All Channels or check back later.'
              : 'Open any video and click Subscribe to follow that creator.'}
          </p>
          <Link className="primary-button" to="/">
            Explore videos <ArrowUpRight size={16} />
          </Link>
        </div>
      )}
    </div>
  );
}
