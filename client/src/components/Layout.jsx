import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Clapperboard,
  Compass,
  Film,
  Flame,
  History,
  House,
  ListVideo,
  LogOut,
  Menu,
  Search,
  Settings,
  Tv,
  Upload,
  UserRound,
  Users,
  X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api, { mediaUrl } from '../lib/api';

const sidebarCategories = ['Technology', 'Gaming', 'Music', 'Education', 'Travel', 'Lifestyle', 'Comedy'];

export default function Layout({ children, search, setSearch }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [channels, setChannels] = useState([]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = e => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!user) {
      setChannels([]);
      return;
    }
    let alive = true;
    api.get('/auth/subscriptions')
      .then(({ data }) => {
        if (alive) setChannels(data.channels || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user, user?.subscribedTo?.length]);

  const leave = () => {
    logout();
    setDrawerOpen(false);
    navigate('/');
  };

  const goAllVideos = () => {
    setDrawerOpen(false);
    if (location.pathname !== '/') {
      navigate('/#all-videos');
    } else {
      document.getElementById('all-videos')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const selectCategory = cat => {
    setDrawerOpen(false);
    navigate(`/?category=${encodeURIComponent(cat)}#all-videos`);
  };

  const handleSearchSubmit = e => {
    e.preventDefault();
    if (location.pathname !== '/' && location.pathname !== '/trending') {
      navigate('/');
    }
  };

  const isAuthPage = location.pathname === '/login' || location.pathname === '/signup';

  return (
    <div className={`app-shell ${isAuthPage ? 'is-auth-page' : ''}`}>
      <header className={`topbar ${scrolled ? 'topbar-scrolled' : ''}`}>
        <div className="topbar-left">
          <button
            type="button"
            className="menu-toggle"
            onClick={() => setDrawerOpen(prev => !prev)}
            aria-label="Open navigation sidebar"
            aria-expanded={drawerOpen}
          >
            <Menu size={21} />
          </button>
          <Link to="/" className="brand">
            <span className="brand-mark"><span className="brand-v">V</span><span className="brand-play">▶</span></span>
            <span className="brand-word">VYNTRA<span className="brand-dot">+</span></span>
          </Link>
          <nav className="top-nav-links" aria-label="Primary">
            <NavLink end to="/">Home</NavLink>
            <NavLink to="/trending">Trending</NavLink>
            <NavLink to="/subscriptions">Subscriptions</NavLink>
            <NavLink to="/studio">Uploads</NavLink>
          </nav>
        </div>

        <form className="searchbar" onSubmit={handleSearchSubmit}>
          <Search size={16} />
          <input
            value={search}
            onChange={e => {
              setSearch(e.target.value);
              if (location.pathname !== '/' && location.pathname !== '/trending') {
                navigate('/');
              }
            }}
            placeholder="Search movies, videos, creators..."
          />
          {search && (
            <button
              type="button"
              className="search-clear"
              onClick={() => setSearch('')}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </form>

        <div className="top-actions">
          <Link to="/upload" className="upload-button">
            <Upload size={16} />
            <span>Upload</span>
          </Link>
          {user ? (
            <button
              className="avatar"
              style={{ overflow: 'hidden', padding: 0 }}
              title={`${user.name} — Creator Studio`}
              onClick={() => navigate('/studio')}
            >
              {user.avatarUrl ? (
                <img
                  src={mediaUrl(user.avatarUrl)}
                  alt={user.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                user.name?.charAt(0).toUpperCase()
              )}
            </button>
          ) : (
            <Link className="signin-button" to="/login">
              Sign in
            </Link>
          )}
        </div>
      </header>

      <div
        className={`sidebar-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden={!drawerOpen}
      />

      <aside className={`sidebar ${drawerOpen ? 'sidebar-open' : ''}`} aria-label="Slideable sidebar">
        <div className="sidebar-header">
          <Link to="/" className="brand" onClick={() => setDrawerOpen(false)}>
            <span className="brand-mark"><span className="brand-v">V</span><span className="brand-play">▶</span></span>
            <span className="brand-word">VYNTRA<span className="brand-dot">+</span></span>
          </Link>
          <button
            type="button"
            className="sidebar-close"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={19} />
          </button>
        </div>

        <div className="sidebar-scroll">
          <div className="side-label">DISCOVER</div>
          <NavLink end to="/" onClick={() => setDrawerOpen(false)}>
            <House size={18} />
            <span>Home</span>
          </NavLink>
          <NavLink to="/trending" onClick={() => setDrawerOpen(false)}>
            <Flame size={18} />
            <span>Trending</span>
          </NavLink>
          <NavLink to="/subscriptions" onClick={() => setDrawerOpen(false)}>
            <Tv size={18} />
            <span>Subscriptions</span>
          </NavLink>
          <button type="button" className="side-button" onClick={goAllVideos}>
            <Compass size={18} />
            <span>All Videos</span>
          </button>

          <div className="side-divider" />
          <div className="side-label">LIBRARY</div>
          <NavLink to="/playlists" onClick={() => setDrawerOpen(false)}>
            <ListVideo size={18} />
            <span>Playlists &amp; Watch Later</span>
          </NavLink>
          <NavLink to="/history" onClick={() => setDrawerOpen(false)}>
            <History size={18} />
            <span>Watch History</span>
          </NavLink>

          <div className="side-divider" />
          <div className="side-label">UPLOADS & STUDIO</div>
          <NavLink to="/upload" onClick={() => setDrawerOpen(false)}>
            <Upload size={18} />
            <span>Upload Video</span>
          </NavLink>
          <NavLink to="/studio" onClick={() => setDrawerOpen(false)}>
            <Clapperboard size={18} />
            <span>My Uploads</span>
          </NavLink>
          {user && (
            <>
              <NavLink
                to={`/channel/${user.channelId || user.id}`}
                onClick={() => setDrawerOpen(false)}
              >
                <UserRound size={18} />
                <span>Your Channel</span>
              </NavLink>
              <NavLink to="/settings" onClick={() => setDrawerOpen(false)}>
                <Settings size={18} />
                <span>Channel Settings</span>
              </NavLink>
            </>
          )}

          <div className="side-divider" />
          <div className="side-label">GENRES</div>
          <div className="sidebar-genres">
            {sidebarCategories.map(cat => (
              <button
                key={cat}
                type="button"
                className="genre-pill"
                onClick={() => selectCategory(cat)}
              >
                <Film size={13} />
                <span>{cat}</span>
              </button>
            ))}
          </div>

          {user && (
            <>
              <div className="side-divider" />
              <div className="side-label">SUBSCRIBED CHANNELS</div>
              {channels.length ? (
                <div className="sidebar-channels">
                  {channels.map(ch => (
                    <Link
                      key={ch.channelId || ch._id}
                      to={`/channel/${ch.channelId || ch._id}`}
                      className="channel-row"
                      onClick={() => setDrawerOpen(false)}
                    >
                      <span className="channel-avatar" style={{ overflow: 'hidden' }}>
                        {ch.avatarUrl ? (
                          <img
                            src={mediaUrl(ch.avatarUrl)}
                            alt={ch.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                          />
                        ) : (
                          ch.name?.charAt(0).toUpperCase() || 'C'
                        )}
                      </span>
                      <span className="channel-name">{ch.name}</span>
                    </Link>
                  ))}
                </div>
              ) : (
                <Link
                  to="/trending"
                  className="sidebar-hint"
                  onClick={() => setDrawerOpen(false)}
                >
                  <Users size={15} />
                  <span>Browse trending creators to subscribe</span>
                </Link>
              )}
            </>
          )}
        </div>

        <div className="sidebar-bottom">
          {user ? (
            <>
              <div className="sidebar-user">
                <span className="avatar" style={{ overflow: 'hidden', padding: 0 }}>
                  {user.avatarUrl ? (
                    <img
                      src={mediaUrl(user.avatarUrl)}
                      alt={user.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  ) : (
                    user.name?.charAt(0).toUpperCase()
                  )}
                </span>
                <div>
                  <b>{user.name}</b>
                  <small>{user.email}</small>
                </div>
              </div>
              <button type="button" className="side-button signout-btn" onClick={leave}>
                <LogOut size={17} />
                <span>Sign out</span>
              </button>
            </>
          ) : (
            <NavLink to="/login" className="sidebar-signin" onClick={() => setDrawerOpen(false)}>
              <UserRound size={17} />
              <span>Sign in to Vyntra</span>
            </NavLink>
          )}
        </div>
      </aside>

      <main className="main-content">{children}</main>
    </div>
  );
}
