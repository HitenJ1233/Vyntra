import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, Check, Heart, MessageCircle, Send, Share2, ThumbsUp } from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatViews, timeAgo } from '../components/VideoCard';

export default function Watch() {
  const { id } = useParams();
  const { user, updateUser } = useAuth();
  const navigate = useNavigate();
  const [video, setVideo] = useState(null);
  const [comments, setComments] = useState([]);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [subBusy, setSubBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([api.get(`/videos/${id}`), api.get(`/videos/${id}/comments`)])
      .then(([v, c]) => {
        if (!alive) return;
        setVideo(v.data.video);
        setComments(c.data.comments);
        setLikeCount(v.data.video.likes?.length || 0);
        setLiked(Boolean(user && v.data.video.likes?.some(uid => String(uid) === String(user.id))));
        api.post(`/videos/${id}/view`).catch(() => {});
      })
      .catch(e => setError(e.response?.data?.message || 'Could not load this video.'));
    return () => {
      alive = false;
    };
  }, [id, user?.id]);

  const like = async () => {
    if (!user) return navigate('/login');
    try {
      const { data } = await api.post(`/videos/${id}/like`);
      setLiked(data.liked);
      setLikeCount(data.likeCount);
    } catch (e) {
      setError(e.response?.data?.message || 'Could not like video.');
    }
  };

  const isOwnVideo = Boolean(user && video?.owner?._id && String(user.id) === String(video.owner._id));
  const subscribed = Boolean(
    user && video?.owner?._id && user.subscribedTo?.some(uid => String(uid) === String(video.owner._id))
  );

  const toggleSubscribe = async () => {
    if (!user) return navigate('/login');
    if (!video?.owner?._id || isOwnVideo) return;
    setSubBusy(true);
    setError('');
    try {
      const { data } = await api.post(`/auth/subscribe/${video.owner._id}`);
      updateUser({ subscribedTo: data.subscribedTo });
    } catch (e) {
      setError(e.response?.data?.message || 'Could not update subscription.');
    } finally {
      setSubBusy(false);
    }
  };

  const share = async () => {
    try {
      await navigator.clipboard?.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const comment = async e => {
    e.preventDefault();
    if (!user) return navigate('/login');
    try {
      const { data } = await api.post(`/videos/${id}/comments`, { body });
      setComments([data.comment, ...comments]);
      setBody('');
    } catch (e) {
      setError(e.response?.data?.message || 'Could not add comment.');
    }
  };

  if (error && !video) {
    return (
      <div className="page-wrap catalog-top-spaced">
        <Link className="back-home" to="/">
          <ArrowLeft size={16} /> Back
        </Link>
        <div className="empty-state">
          <h3>Video unavailable</h3>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  if (!video) {
    return (
      <div className="empty-state catalog-top-spaced">
        <div className="loader" />
        <p>Loading video…</p>
      </div>
    );
  }

  return (
    <div className="page-wrap watch-page">
      <Link className="back-home" to="/">
        <ArrowLeft size={16} /> Back to explore
      </Link>
      <div className="watch-layout">
        <div className="watch-primary">
          <div className="player-shell">
            <video
              key={video._id}
              controls
              playsInline
              preload="metadata"
              poster={mediaUrl(video.thumbnailUrl)}
              src={mediaUrl(video.videoUrl)}
            />
          </div>
          <div className="watch-category">
            {video.category} <span>·</span> {timeAgo(video.publishedAt || video.createdAt)}
          </div>
          <h1 className="watch-title">{video.title}</h1>
          <div className="watch-toolbar">
            <div className="watch-owner">
              <div className="creator-avatar large">
                {video.owner?.name?.charAt(0).toUpperCase() || 'V'}
              </div>
              <div>
                <b>{video.owner?.name || 'Vyntra creator'}</b>
                <small>{formatViews(video.viewCount)} views</small>
              </div>
              {isOwnVideo ? (
                <Link to="/studio" className="outline-button">
                  Manage in Studio
                </Link>
              ) : (
                <button
                  type="button"
                  className={`subscribe-button ${subscribed ? 'is-subscribed' : ''}`}
                  onClick={toggleSubscribe}
                  disabled={subBusy}
                >
                  {subscribed ? <Check size={14} /> : <Bell size={14} />}
                  <span>{subscribed ? 'Subscribed' : 'Subscribe'}</span>
                </button>
              )}
            </div>
            <div className="engagement">
              <button type="button" className={liked ? 'engaged' : ''} onClick={like}>
                <ThumbsUp size={16} />
                {likeCount}
              </button>
              <button type="button" onClick={share}>
                <Share2 size={16} /> {copied ? 'Copied' : 'Share'}
              </button>
            </div>
          </div>
          <div className="description-box">
            {video.description || 'No description has been added for this video.'}
            {video.tags?.length > 0 && (
              <div className="tag-list">
                {video.tags.map(t => (
                  <span key={t}>#{t}</span>
                ))}
              </div>
            )}
          </div>
          <section className="comments-section">
            <h2>
              <MessageCircle size={20} /> Comments <span>{comments.length}</span>
            </h2>
            <form className="comment-form" onSubmit={comment}>
              <div className="creator-avatar">{user?.name?.charAt(0).toUpperCase() || '?'}</div>
              <input
                value={body}
                onChange={e => setBody(e.target.value)}
                placeholder={user ? 'Add something thoughtful…' : 'Sign in to join the conversation'}
                maxLength={1000}
              />
              <button disabled={!body.trim()} aria-label="Post comment">
                <Send size={17} />
              </button>
            </form>
            {comments.length ? (
              comments.map(c => (
                <div className="comment-item" key={c._id}>
                  <div className="creator-avatar">{c.user?.name?.charAt(0).toUpperCase() || 'V'}</div>
                  <div>
                    <b>
                      {c.user?.name || 'Creator'} <small>{timeAgo(c.createdAt)}</small>
                    </b>
                    <p>{c.body}</p>
                  </div>
                </div>
              ))
            ) : (
              <p className="muted-text comments-empty">No comments yet. Start the conversation.</p>
            )}
            {error && <p className="form-error">{error}</p>}
          </section>
        </div>
        <aside className="watch-aside">
          <div className="aside-kicker">UP NEXT, YOUR CALL</div>
          <div className="next-card">
            <div className="next-art">
              <Heart size={26} />
            </div>
            <h3>Keep exploring.</h3>
            <p>There’s always another story worth your time.</p>
            <Link to="/" className="outline-button">
              Discover videos ↗
            </Link>
          </div>
          <div className="tech-note">
            <span className="live-dot" /> VYNTRA PLAYER{' '}
            <small>Original-file playback is active. Adaptive HLS is part of the next pipeline milestone.</small>
          </div>
        </aside>
      </div>
    </div>
  );
}
