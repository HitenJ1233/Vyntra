import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Clapperboard,
  ExternalLink,
  Film,
  Settings,
  Tv,
  UploadCloud
} from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import SubscribeControl from '../components/SubscribeControl';
import VideoCard, { formatViews } from '../components/VideoCard';
import '../features/channels/channels.css';

function extractErrorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

function formatHandle(handle) {
  if (!handle) return '';
  return handle.startsWith('@') ? handle : `@${handle}`;
}

function isSafeHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export default function Channel() {
  const { channelId } = useParams();
  const { user } = useAuth();

  const [channel, setChannel] = useState(null);
  const [viewerSubscription, setViewerSubscription] = useState(null);
  const [channelLoading, setChannelLoading] = useState(true);
  const [channelError, setChannelError] = useState('');

  const [videos, setVideos] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [videosLoading, setVideosLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [videosUnavailable, setVideosUnavailable] = useState(false);
  const [videosError, setVideosError] = useState('');

  const [bannerFailed, setBannerFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const loadVideos = useCallback(async (targetChannelId, cursor = null) => {
    const encoded = encodeURIComponent(targetChannelId);
    const params = new URLSearchParams({ limit: '12' });
    if (cursor) params.set('cursor', cursor);

    try {
      const { data } = await api.get(`/channels/${encoded}/videos?${params.toString()}`);
      const list = Array.isArray(data?.videos) ? data.videos : [];
      if (cursor) {
        setVideos(prev => [...prev, ...list]);
      } else {
        setVideos(list);
      }
      setNextCursor(data?.nextCursor || null);
      setVideosUnavailable(false);
      setVideosError('');
    } catch (err) {
      if (err?.response?.status === 404) {
        if (!cursor) setVideos([]);
        setNextCursor(null);
        setVideosUnavailable(true);
        setVideosError('');
      } else {
        setVideosError(extractErrorMessage(err, 'Could not load channel videos.'));
      }
    }
  }, []);

  useEffect(() => {
    if (!channelId) return;
    let alive = true;
    const encoded = encodeURIComponent(channelId);

    setChannelLoading(true);
    setChannelError('');
    setVideosLoading(true);
    setVideosError('');
    setVideosUnavailable(false);
    setBannerFailed(false);
    setAvatarFailed(false);

    Promise.allSettled([
      api.get(`/channels/${encoded}`),
      api.get(`/channels/${encoded}/videos?limit=12`)
    ]).then(([chResult, vidResult]) => {
      if (!alive) return;

      if (chResult.status === 'fulfilled') {
        const chData = chResult.value?.data;
        setChannel(chData?.channel || null);
        setViewerSubscription(chData?.viewerSubscription || null);
        setChannelError('');
      } else {
        setChannel(null);
        setViewerSubscription(null);
        setChannelError(
          extractErrorMessage(
            chResult.reason,
            chResult.reason?.response?.status === 404
              ? 'This channel could not be found.'
              : 'Could not load channel details.'
          )
        );
      }
      setChannelLoading(false);

      if (vidResult.status === 'fulfilled') {
        const vidData = vidResult.value?.data;
        setVideos(Array.isArray(vidData?.videos) ? vidData.videos : []);
        setNextCursor(vidData?.nextCursor || null);
        setVideosUnavailable(false);
        setVideosError('');
      } else {
        const err = vidResult.reason;
        setVideos([]);
        setNextCursor(null);
        if (err?.response?.status === 404) {
          setVideosUnavailable(true);
          setVideosError('');
        } else {
          setVideosUnavailable(false);
          setVideosError(extractErrorMessage(err, 'Could not load channel videos.'));
        }
      }
      setVideosLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [channelId, user?.id]);

  const handleLoadMore = async () => {
    if (!channelId || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    await loadVideos(channelId, nextCursor);
    setLoadingMore(false);
  };

  const handleRetryVideos = async () => {
    if (!channelId) return;
    setVideosLoading(true);
    setVideosError('');
    await loadVideos(channelId);
    setVideosLoading(false);
  };

  if (channelLoading) {
    return (
      <div className="page-wrap channel-page">
        <div className="empty-state">
          <div className="loader" />
          <p>Loading channel…</p>
        </div>
      </div>
    );
  }

  if (channelError || !channel) {
    return (
      <div className="page-wrap channel-page">
        <div className="empty-state channel-error-state">
          <div className="empty-icon">
            <Tv size={22} />
          </div>
          <h3>Channel unavailable</h3>
          <p>{channelError || 'This channel does not exist or may have been removed.'}</p>
          <Link to="/" className="primary-button">
            <ArrowLeft size={16} /> Back to Home
          </Link>
        </div>
      </div>
    );
  }

  const userId = user?.id || user?._id;
  const isOwner = Boolean(
    user &&
      ((channel.ownerId && userId && String(userId) === String(channel.ownerId)) ||
        (channel.id && user.channelId && String(user.channelId) === String(channel.id)))
  );

  const resolvedBanner = channel.bannerUrl && !bannerFailed ? mediaUrl(channel.bannerUrl) : '';
  const resolvedAvatar = channel.avatarUrl && !avatarFailed ? mediaUrl(channel.avatarUrl) : '';
  const subscriberCount = Math.max(0, Number(channel.subscriberCount) || 0);
  const safeLinks = Array.isArray(channel.links)
    ? channel.links.filter(item => item && isSafeHttpUrl(item.url))
    : [];

  return (
    <div className="page-wrap channel-page">
      <div className="channel-banner">
        {resolvedBanner ? (
          <img
            src={resolvedBanner}
            alt={`${channel.name} banner`}
            className="channel-banner-img"
            onError={() => setBannerFailed(true)}
          />
        ) : (
          <div className="channel-banner-fallback" aria-hidden="true">
            <span className="channel-banner-glow" />
          </div>
        )}
        <div className="channel-banner-scrim" />
      </div>

      <section className="channel-header">
        <div className="channel-identity">
          <div className="channel-avatar-xl">
            {resolvedAvatar ? (
              <img
                src={resolvedAvatar}
                alt={channel.name}
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <span>{channel.name?.charAt(0).toUpperCase() || 'V'}</span>
            )}
          </div>

          <div className="channel-meta">
            <div className="channel-title-row">
              <h1>{channel.name}</h1>
              {channel.handle && (
                <span className="channel-handle-badge">{formatHandle(channel.handle)}</span>
              )}
            </div>

            <div className="channel-stats-row">
              <span>
                <strong>{formatViews(subscriberCount)}</strong>{' '}
                {subscriberCount === 1 ? 'subscriber' : 'subscribers'}
              </span>
              {!videosLoading && !videosUnavailable && (
                <>
                  <span className="channel-dot" aria-hidden="true">·</span>
                  <span>
                    <strong>{videos.length}</strong>{' '}
                    {videos.length === 1 ? 'video' : 'videos'}
                  </span>
                </>
              )}
            </div>

            {channel.description && (
              <p className="channel-bio">{channel.description}</p>
            )}

            {safeLinks.length > 0 && (
              <div className="channel-links-row">
                {safeLinks.map((link, idx) => (
                  <a
                    key={`${link.url}-${idx}`}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="channel-ext-link"
                  >
                    <span>{link.label || link.url}</span>
                    <ExternalLink size={12} />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="channel-actions">
          {isOwner ? (
            <>
              <Link to="/settings" className="outline-button">
                <Settings size={15} />
                <span>Customize Channel</span>
              </Link>
              <Link to="/studio" className="primary-button">
                <Clapperboard size={15} />
                <span>Creator Studio</span>
              </Link>
            </>
          ) : (
            <SubscribeControl
              channelId={channel.id}
              ownerId={channel.ownerId}
              initialSubscribed={Boolean(viewerSubscription?.subscribed)}
              initialPreference={viewerSubscription?.notificationPreference || 'all'}
              initialSubscriberCount={subscriberCount}
              onChange={state => {
                setViewerSubscription({
                  subscribed: state.subscribed,
                  notificationPreference: state.notificationPreference
                });
                setChannel(prev =>
                  prev ? { ...prev, subscriberCount: state.subscriberCount } : prev
                );
              }}
            />
          )}
        </div>
      </section>

      <section className="channel-videos-section">
        <div className="channel-section-bar">
          <div>
            <div className="eyebrow muted">
              <Film size={13} /> CHANNEL CATALOG
            </div>
            <h2>Published videos</h2>
          </div>
          {isOwner && (
            <Link to="/upload" className="text-link">
              Upload video <ArrowUpRight size={14} style={{ display: 'inline' }} />
            </Link>
          )}
        </div>

        {videosLoading ? (
          <div className="empty-state">
            <div className="loader" />
            <p>Loading channel videos…</p>
          </div>
        ) : videosUnavailable ? (
          <div className="channel-notice-card">
            <div className="empty-icon">
              <Film size={22} />
            </div>
            <h3>Catalog feed pending</h3>
            <p>Channel videos feed will populate once catalog channel endpoint is connected.</p>
          </div>
        ) : videosError ? (
          <div className="channel-videos-error">
            <div className="form-error">{videosError}</div>
            <button type="button" className="outline-button" onClick={handleRetryVideos}>
              Retry
            </button>
          </div>
        ) : videos.length > 0 ? (
          <>
            <div className="video-grid">
              {videos.map((video, index) => (
                <VideoCard
                  key={video._id || video.id || index}
                  video={
                    video.owner
                      ? video
                      : { ...video, owner: { _id: channel.ownerId, name: channel.name } }
                  }
                  index={index}
                />
              ))}
            </div>
            {nextCursor && (
              <div className="channel-load-more">
                <button
                  type="button"
                  className="outline-button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                >
                  {loadingMore ? 'Loading more…' : 'Load more videos'}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="empty-state">
            <div className="empty-icon">
              <UploadCloud size={22} />
            </div>
            <h3>No published videos yet</h3>
            <p>
              {isOwner
                ? 'Upload your first video to start building your channel library.'
                : 'This creator has not published any videos yet.'}
            </p>
            {isOwner && (
              <Link to="/upload" className="primary-button">
                Upload your first video <ArrowUpRight size={16} />
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
