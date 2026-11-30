import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  Info,
  Pause,
  Play,
  SlidersHorizontal,
  Star,
  Volume2,
  VolumeX
} from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import VideoCard, { formatDuration, formatViews, timeAgo } from '../components/VideoCard';
import BrandLogo from '../components/BrandLogo';
import '../features/library/library.css';

const categories = ['All', 'Technology', 'Gaming', 'Music', 'Education', 'Lifestyle', 'Travel', 'Comedy', 'Other'];
const PAGE_LIMIT = 12;

export default function Home({ search, mode = 'home' }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, updateUser } = useAuth();
  const railRef = useRef(null);
  const swipeStartX = useRef(null);

  const urlParams = new URLSearchParams(location.search);
  const categoryFromUrl = urlParams.get('category');

  const [category, setCategory] = useState(categoryFromUrl || 'All');
  const [sort, setSort] = useState(mode === 'trending' ? 'trending' : 'latest');
  const [videos, setVideos] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [heroVideos, setHeroVideos] = useState([]);
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [livePreview, setLivePreview] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subBusy, setSubBusy] = useState(false);

  useEffect(() => {
    setSort(mode === 'trending' ? 'trending' : 'latest');
  }, [mode]);

  useEffect(() => {
    if (categoryFromUrl && categories.includes(categoryFromUrl)) {
      setCategory(categoryFromUrl);
    }
  }, [categoryFromUrl]);

  useEffect(() => {
    if (location.hash === '#all-videos') {
      setTimeout(() => {
        document.getElementById('all-videos')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    }
  }, [location.hash, location.search]);

  useEffect(() => {
    let active = true;
    api
      .get('/videos', { params: { sort: 'trending', limit: 6 } })
      .then(({ data }) => {
        if (active && data.videos?.length) {
          setHeroVideos(data.videos);
          setHeroIndex(0);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setNextCursor(null);

    api
      .get('/videos', {
        params: {
          q: search || undefined,
          category,
          sort: mode === 'trending' ? 'trending' : sort,
          limit: PAGE_LIMIT
        }
      })
      .then(({ data }) => {
        if (!active) return;
        setVideos(data.videos || []);
        setNextCursor(data.nextCursor || null);
      })
      .catch(e => {
        if (active) setError(e.response?.data?.message || 'Could not load videos. Is the API running?');
      })
      .finally(() => active && setLoading(false));

    return () => {
      active = false;
    };
  }, [search, category, sort, mode]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const { data } = await api.get('/videos', {
        params: {
          q: search || undefined,
          category,
          sort: mode === 'trending' ? 'trending' : sort,
          cursor: nextCursor,
          limit: PAGE_LIMIT
        }
      });
      setVideos(prev => [...prev, ...(data.videos || [])]);
      setNextCursor(data.nextCursor || null);
    } catch (e) {
      setError(e.response?.data?.message || 'Could not load more videos.');
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (heroVideos.length <= 1 || livePreview || heroPaused || prefersReduced) return;
    const timer = setInterval(() => {
      setHeroIndex(prev => (prev + 1) % heroVideos.length);
    }, 7500);
    return () => clearInterval(timer);
  }, [heroVideos.length, livePreview, heroPaused]);

  const featuredList = useMemo(() => {
    if (heroVideos.length) return heroVideos;
    return videos.slice(0, 5);
  }, [heroVideos, videos]);

  const featured = featuredList[heroIndex] || featuredList[0] || null;
  const isHomeHeroVisible = mode === 'home' && !search.trim();

  const isSubscribedToFeatured = Boolean(
    user &&
      featured?.owner?._id &&
      user.subscribedTo?.some(id => String(id) === String(featured.owner._id))
  );

  const isOwnFeatured = Boolean(
    user && featured?.owner?._id && String(user.id) === String(featured.owner._id)
  );

  const toggleFeaturedSubscribe = async () => {
    if (!featured?.owner?._id) return;
    if (!user) return navigate('/login');
    const targetChannel = featured.owner.channelId || featured.owner._id;
    setSubBusy(true);
    try {
      const { data } = isSubscribedToFeatured
        ? await api.delete(`/subscriptions/${encodeURIComponent(targetChannel)}`)
        : await api.post(`/subscriptions/${encodeURIComponent(targetChannel)}`);
      if (Array.isArray(data?.subscribedTo)) {
        updateUser({ subscribedTo: data.subscribedTo });
      }
    } catch {
      // keep existing UI state on failure
    } finally {
      setSubBusy(false);
    }
  };

  const scrollRail = direction => {
    if (!railRef.current) return;
    const distance = Math.max(320, railRef.current.clientWidth * 0.75);
    railRef.current.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const featuredChannelId = featured?.owner?.channelId || featured?.owner?._id;
  const featuredChannelPath = featuredChannelId ? `/channel/${featuredChannelId}` : '/';
  const featuredYear = featured?.publishedAt || featured?.createdAt
    ? new Date(featured.publishedAt || featured.createdAt).getFullYear()
    : new Date().getFullYear();

  return (
    <div className="home-page">
      {isHomeHeroVisible && (
        <section
          className="nm-hero"
          onTouchStart={e => {
            swipeStartX.current = e.touches[0].clientX;
          }}
          onTouchEnd={e => {
            if (swipeStartX.current == null || featuredList.length < 2) return;
            const delta = swipeStartX.current - e.changedTouches[0].clientX;
            if (Math.abs(delta) > 45) {
              setHeroIndex(
                current => (current + (delta > 0 ? 1 : -1) + featuredList.length) % featuredList.length
              );
              setLivePreview(false);
            }
            swipeStartX.current = null;
          }}
        >
          <div className="nm-hero-media">
            {featured ? (
              livePreview && featured.videoUrl && !featured.videoUrl.includes('.m3u8') ? (
                <video
                  key={featured._id}
                  src={mediaUrl(featured.videoUrl)}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="nm-hero-bg"
                />
              ) : featured.thumbnailUrl ? (
                <img
                  key={featured._id}
                  src={mediaUrl(featured.thumbnailUrl)}
                  alt={featured.title}
                  className="nm-hero-bg"
                />
              ) : featured.videoUrl ? (
                <video
                  key={featured._id}
                  src={`${mediaUrl(featured.videoUrl)}#t=0.5`}
                  preload="metadata"
                  muted
                  playsInline
                  className="nm-hero-bg"
                />
              ) : (
                <div className="nm-hero-fallback" />
              )
            ) : (
              <div className="nm-hero-fallback" />
            )}
            <div className="nm-hero-vignette-left" />
            <div className="nm-hero-vignette-bottom" />
          </div>

          <div className="nm-hero-content">
            {featured ? (
              <div className="nm-hero-copy">
                <div className="nm-hero-rank-row">
                  <span className="hero-top-badge">
                    <span>TOP</span>
                    <strong>{heroIndex + 1}</strong>
                  </span>
                  <span className="hero-rank-label">#{heroIndex + 1} on Vyntra</span>
                </div>

                <div className="nm-hero-badges">
                  <span className="hero-rating-item">
                    <Star size={12} fill="currentColor" aria-hidden="true" />
                    <span>Featured</span>
                  </span>
                  <span className="hero-dot" aria-hidden="true">·</span>
                  <span className="nm-meta-item">{featuredYear}</span>
                  <span className="hero-dot" aria-hidden="true">·</span>
                  <span className="nm-meta-item">{featured.category || 'Showcase'}</span>
                  <span className="hero-dot" aria-hidden="true">·</span>
                  <span className="nm-meta-item">{formatDuration(featured.durationSec)}</span>
                  <span className="hero-dot" aria-hidden="true">·</span>
                  <span className="nm-meta-item">{formatViews(featured.viewCount)} views</span>
                </div>

                <h1>{featured.title}</h1>
                <p>
                  {featured.description ||
                    'Stream cinema-grade creator stories, trailers, and originals directly on Vyntra.'}
                </p>

                <div className="nm-hero-actions">
                  <Link to={`/watch/${featured._id}`} className="nm-btn-play">
                    <Play size={17} fill="currentColor" aria-hidden="true" />
                    <span>Play</span>
                  </Link>

                  <Link to={featuredChannelPath} className="nm-btn-glass">
                    <Info size={16} aria-hidden="true" />
                    <span>More info</span>
                  </Link>

                  {!isOwnFeatured && featured.owner?._id && (
                    <button
                      type="button"
                      className={`nm-btn-glass ${isSubscribedToFeatured ? 'subscribed' : ''}`}
                      onClick={toggleFeaturedSubscribe}
                      disabled={subBusy}
                    >
                      {isSubscribedToFeatured ? <Check size={16} /> : <Bell size={16} />}
                      <span>{isSubscribedToFeatured ? 'Subscribed' : 'Subscribe'}</span>
                    </button>
                  )}

                  {featured.videoUrl && !featured.videoUrl.includes('.m3u8') && (
                    <button
                      type="button"
                      className="nm-btn-icon"
                      onClick={() => setLivePreview(prev => !prev)}
                      title={livePreview ? 'Show thumbnail backdrop' : 'Preview muted video'}
                      aria-label="Toggle live video preview"
                    >
                      {livePreview ? <VolumeX size={17} /> : <Volume2 size={17} />}
                    </button>
                  )}
                </div>

                <Link to={featuredChannelPath} className="nm-hero-creator">
                  <span className="creator-avatar" style={{ overflow: 'hidden' }}>
                    {featured.owner?.avatarUrl ? (
                      <img
                        src={mediaUrl(featured.owner.avatarUrl)}
                        alt={featured.owner.name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    ) : (
                      featured.owner?.name?.charAt(0).toUpperCase() || 'V'
                    )}
                  </span>
                  <span>
                    By <strong>{featured.owner?.name || 'Vyntra Creator'}</strong> ·{' '}
                    {timeAgo(featured.publishedAt || featured.createdAt)}
                  </span>
                </Link>
              </div>
            ) : (
              <div className="nm-hero-copy">
                <div className="nm-hero-badges">
                  <span className="nm-badge-red">VYNTRA STREAM</span>
                </div>
                <h1>Cinema for curious minds.</h1>
                <p>Upload your first video or seed the library to unlock the full-screen showcase.</p>
                <div className="nm-hero-actions">
                  <Link to="/upload" className="nm-btn-play">
                    Upload Video <ArrowUpRight size={17} />
                  </Link>
                </div>
              </div>
            )}

            {featuredList.length > 1 && (
              <div className="hero-carousel-controls" aria-label="Featured spotlight controls">
                <div className="spotlight-dots" role="tablist" aria-label="Choose spotlight video">
                  {featuredList.map((item, idx) => (
                    <button
                      key={item._id}
                      type="button"
                      role="tab"
                      aria-selected={idx === heroIndex}
                      className={`spotlight-dot ${idx === heroIndex ? 'active' : ''}`}
                      onClick={() => {
                        setHeroIndex(idx);
                        setLivePreview(false);
                      }}
                      title={`Show ${item.title}`}
                      aria-label={`Slide ${idx + 1}: ${item.title}`}
                    >
                      <span />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="hero-pause-btn"
                  onClick={() => setHeroPaused(prev => !prev)}
                  aria-label={heroPaused ? 'Resume spotlight slideshow' : 'Pause spotlight slideshow'}
                  title={heroPaused ? 'Resume slideshow' : 'Pause slideshow'}
                >
                  {heroPaused ? <Play size={14} fill="currentColor" /> : <Pause size={14} />}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      <div className={`page-wrap catalog-wrap ${!isHomeHeroVisible ? 'catalog-top-spaced' : ''}`}>
        {isHomeHeroVisible && featuredList.length > 0 && category === 'All' && (
          <section className="nm-rail-section">
            <div className="nm-row-header">
              <div className="nm-row-title">
                <Flame size={19} className="accent-icon" aria-hidden="true" />
                <h2>TOP {featuredList.length} on Vyntra</h2>
              </div>
              <div className="nm-rail-controls">
                <Link to="/trending" className="text-link">
                  View all
                </Link>
                <button type="button" onClick={() => scrollRail(-1)} aria-label="Scroll left">
                  <ChevronLeft size={18} />
                </button>
                <button type="button" onClick={() => scrollRail(1)} aria-label="Scroll right">
                  <ChevronRight size={18} />
                </button>
              </div>
            </div>
            <div className="nm-rail" ref={railRef}>
              {featuredList.map((video, idx) => (
                <div className="nm-rail-item" key={video._id}>
                  <VideoCard video={video} index={idx} rank={idx + 1} />
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="explore-section" id="all-videos">
          <div className="section-heading">
            <div>
              <div className="eyebrow muted">
                <Flame size={14} aria-hidden="true" />
                {mode === 'trending' ? 'RULE-BASED TRENDING' : search ? 'SEARCH RESULTS' : 'FULL CATALOG'}
              </div>
              <h2>
                {search
                  ? `Results for “${search}”`
                  : mode === 'trending'
                    ? 'Trending on Vyntra'
                    : 'All Videos'}
              </h2>
              <p>
                {mode === 'trending'
                  ? 'Weighted by recent views, likes, and freshness.'
                  : 'Browse every video uploaded by creators on Vyntra.'}
              </p>
            </div>

            {mode !== 'trending' && (
              <button
                type="button"
                className="sort-button"
                onClick={() => setSort(sort === 'latest' ? 'popular' : 'latest')}
              >
                <SlidersHorizontal size={15} aria-hidden="true" />
                <span>{sort === 'latest' ? 'Latest First' : 'Most Viewed'}</span>
              </button>
            )}
          </div>

          <div className="category-row">
            {categories.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={`category-chip ${category === c ? 'active' : ''}`}
              >
                {c}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="empty-state">
              <div className="loader" />
              <p>Loading catalog…</p>
            </div>
          ) : error ? (
            <div className="empty-state">
              <div className="empty-icon">!</div>
              <h3>Can’t connect just yet</h3>
              <p>{error}</p>
              <p className="muted-text">Start the backend and check your MongoDB connection.</p>
            </div>
          ) : videos.length ? (
            <>
              <div className="video-grid">
                {videos.map((v, i) => (
                  <VideoCard
                    key={v._id}
                    video={v}
                    index={i}
                    rank={mode === 'trending' ? i + 1 : null}
                  />
                ))}
              </div>

              {nextCursor && (
                <div className="catalog-load-more">
                  <button
                    type="button"
                    className="load-more-btn"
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
              <div className="empty-icon">↗</div>
              <h3>{search ? 'No matches found' : 'No videos in this category yet'}</h3>
              <p>
                {search
                  ? 'Try another search query or switch categories.'
                  : 'Be the first to upload a video here.'}
              </p>
              <Link className="primary-button" to="/upload">
                Upload a video <ArrowUpRight size={16} />
              </Link>
            </div>
          )}
        </section>

        <footer className="site-footer">
          <Link to="/" className="footer-brand" translate="no">
            <BrandLogo size="sm" />
          </Link>
          <span>Full-screen streaming, built for creators.</span>
          <span>VYNTRA STREAM ↗</span>
        </footer>
      </div>
    </div>
  );
}
