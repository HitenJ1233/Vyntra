import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Film, ListVideo } from 'lucide-react';
import api, { mediaUrl } from '../../lib/api';
import { formatDuration, formatViews } from '../../components/VideoCard';
import './player.css';

export default function UpNextSidebar({
  videoId,
  playlistId = null,
  autoplayNext,
  onToggleAutoplay,
  onNextVideoResolved
}) {
  const [related, setRelated] = useState([]);
  const [playlistInfo, setPlaylistInfo] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);

    const requests = [api.get(`/videos/${videoId}/related`, { params: { limit: 8 } })];
    if (playlistId) {
      requests.push(api.get(`/playlists/${encodeURIComponent(playlistId)}`).catch(() => null));
    }

    Promise.all(requests)
      .then(([relRes, plRes]) => {
        if (!alive) return;
        const relatedList = relRes?.data?.videos || [];
        setRelated(relatedList);

        const playlist = plRes?.data?.playlist || null;
        setPlaylistInfo(playlist);

        if (playlist?.items?.length) {
          const idx = playlist.items.findIndex(item => String(item.video?._id) === String(videoId));
          const nextInPlaylist = idx >= 0 ? playlist.items[idx + 1]?.video : playlist.items[0]?.video;
          onNextVideoResolved?.(nextInPlaylist || relatedList[0] || null);
        } else {
          onNextVideoResolved?.(relatedList[0] || null);
        }
      })
      .catch(() => {
        if (alive) {
          setRelated([]);
          onNextVideoResolved?.(null);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [videoId, playlistId]);

  const playlistItems = playlistInfo?.items || [];

  return (
    <aside className="watch-aside upnext-panel" aria-label="Up Next">
      {playlistInfo && playlistItems.length > 0 && (
        <div className="next-card" style={{ padding: '14px' }}>
          <div className="upnext-header" style={{ marginBottom: '10px' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <ListVideo size={16} />
              <span>{playlistInfo.title}</span>
            </h3>
            <Link to={`/playlists/${playlistInfo._id}`} className="text-link">
              View
            </Link>
          </div>
          <div className="upnext-list">
            {playlistItems.map((entry, idx) => {
              const item = entry.video;
              if (!item) return null;
              const isCurrent = String(item._id) === String(videoId);
              return (
                <Link
                  key={`${item._id}-${idx}`}
                  to={`/watch/${item._id}?playlist=${playlistInfo._id}`}
                  className={`upnext-card${isCurrent ? ' is-current' : ''}`}
                >
                  <div className="upnext-thumb">
                    {item.thumbnailUrl ? (
                      <img src={mediaUrl(item.thumbnailUrl)} alt={item.title} loading="lazy" />
                    ) : (
                      <div className="upnext-thumb-fallback">
                        <Film size={18} />
                      </div>
                    )}
                    <span className="upnext-duration">{formatDuration(item.durationSec)}</span>
                  </div>
                  <div className="upnext-copy">
                    <div className="upnext-title">{item.title}</div>
                    <div className="upnext-channel">{item.owner?.name || 'Vyntra creator'}</div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}

      <div className="upnext-header">
        <h3>Up next</h3>
        <label className="upnext-autoplay-toggle">
          <input
            type="checkbox"
            checked={autoplayNext}
            onChange={e => onToggleAutoplay?.(e.target.checked)}
          />
          <span>Autoplay</span>
        </label>
      </div>

      {loading ? (
        <div className="empty-state" style={{ minHeight: '140px' }}>
          <div className="loader" />
        </div>
      ) : related.length === 0 ? (
        <div className="next-card">
          <h3>Keep exploring</h3>
          <p>More creator uploads will appear here as the catalog grows.</p>
          <Link to="/" className="outline-button">
            Discover videos ↗
          </Link>
        </div>
      ) : (
        <div className="upnext-list">
          {related.map(item => (
            <Link
              key={item._id}
              to={`/watch/${item._id}`}
              className="upnext-card"
            >
              <div className="upnext-thumb">
                {item.thumbnailUrl ? (
                  <img src={mediaUrl(item.thumbnailUrl)} alt={item.title} loading="lazy" />
                ) : item.videoUrl && !item.videoUrl.endsWith('.m3u8') ? (
                  <video
                    src={`${mediaUrl(item.videoUrl)}#t=0.5`}
                    preload="metadata"
                    muted
                    playsInline
                  />
                ) : (
                  <div className="upnext-thumb-fallback">
                    <Film size={18} />
                  </div>
                )}
                <span className="upnext-duration">{formatDuration(item.durationSec)}</span>
              </div>
              <div className="upnext-copy">
                <div className="upnext-title">{item.title}</div>
                <div className="upnext-channel">{item.owner?.name || 'Vyntra creator'}</div>
                <div className="upnext-stats">{formatViews(item.viewCount)} views</div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </aside>
  );
}
