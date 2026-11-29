import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Bell, Check, Heart, MessageCircle, Send, Share2, ThumbsUp, Settings2, MoreVertical } from 'lucide-react';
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
  const playerRef = useRef(null);
  const hlsRef = useRef(null);
  const [qualityLevels, setQualityLevels] = useState([]);
  const [quality, setQuality] = useState('auto');
  const [isHlsSource, setIsHlsSource] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [playerSettingsOpen, setPlayerSettingsOpen] = useState(false);

  const changePlaybackSpeed = (value) => {
    const speed = Number(value);
    setPlaybackSpeed(speed);
    if (playerRef.current) playerRef.current.playbackRate = speed;
  };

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

  useEffect(() => {
    const element = playerRef.current;
    if (!element || !video?.videoUrl) return;
    const source = mediaUrl(video.videoUrl);
    const isHls = source.endsWith('.m3u8');
    setIsHlsSource(isHls);
    setQuality('auto');
    setPlaybackSpeed(1);
    element.playbackRate = 1;
    if (isHls) {
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: false });
        hlsRef.current = hls;
        hls.on(Hls.Events.MANIFEST_PARSED, () => { setQualityLevels(hls.levels.map(level => ({ height: level.height, label: level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)} kbps` }))); });
        hls.loadSource(source);
        hls.attachMedia(element);
        return () => { hls.destroy(); hlsRef.current = null; setQualityLevels([]); setQuality('auto'); setIsHlsSource(false); };
      }
      if (element.canPlayType('application/vnd.apple.mpegurl')) {
        element.src = source;
        setQualityLevels([{ height: 360, label: '360p' }, { height: 480, label: '480p' }, { height: 720, label: '720p' }]);
      }
    } else {
      element.src = source;
    }
  }, [video?.videoUrl]);

  const changeQuality = (value) => {
    setQuality(value);
    if (hlsRef.current) {
      if (value === 'auto') hlsRef.current.currentLevel = -1;
      else { const levelIndex = hlsRef.current.levels.findIndex(level => Number(level.height) === Number(value)); if (levelIndex >= 0) hlsRef.current.currentLevel = levelIndex; }
      return;
    }
    // Native HLS (Safari): load the selected rendition playlist directly.
    if (!video?.videoUrl?.includes('/hls/')) return;
    const element = playerRef.current;
    const currentTime = element?.currentTime || 0;
    const wasPlaying = element && !element.paused;
    const master = mediaUrl(video.videoUrl);
    const variant = value === 'auto' ? master : master.replace(/master\.m3u8(?:\?.*)?$/, `${value}p/index.m3u8`);
    if (element) { element.src = variant; element.load(); element.addEventListener('loadedmetadata', () => { element.currentTime = currentTime; if (wasPlaying) element.play().catch(() => {}); }, { once: true }); }
  };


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
              ref={playerRef}
              key={video._id}
              controls
              playsInline
              preload="metadata"
              poster={mediaUrl(video.thumbnailUrl)}
            />
            <div className="player-settings-menu">
              <button type="button" className="player-settings-trigger" aria-label="Playback settings" aria-expanded={playerSettingsOpen} onClick={() => setPlayerSettingsOpen(open => !open)}>
                <MoreVertical size={20} />
              </button>
              {playerSettingsOpen && <div className="player-settings-popover" role="menu">
                <div className="player-settings-heading"><Settings2 size={15}/> Playback settings</div>
                <div className="player-setting-row"><label htmlFor="playback-speed">Speed</label><select id="playback-speed" value={playbackSpeed} onChange={e => changePlaybackSpeed(e.target.value)} aria-label="Playback speed"><option value={0.25}>0.25×</option><option value={0.5}>0.5×</option><option value={0.75}>0.75×</option><option value={1}>Normal</option><option value={1.25}>1.25×</option><option value={1.5}>1.5×</option><option value={1.75}>1.75×</option><option value={2}>2×</option></select></div>
                {isHlsSource && qualityLevels.length > 0 && <div className="player-setting-row"><label htmlFor="video-quality">Quality</label><select id="video-quality" value={quality} onChange={e => changeQuality(e.target.value)}><option value="auto">Auto</option>{qualityLevels.map(level => <option key={level.height} value={level.height}>{level.label}</option>)}</select></div>}
              </div>}
            </div>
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
            <small>Uploads are transcoded into adaptive HLS renditions for streaming.</small>
          </div>
        </aside>
      </div>
    </div>
  );
}
