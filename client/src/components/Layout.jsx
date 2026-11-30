import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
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
  const [searchOpen, setSearchOpen] = useState(Boolean(search));
  const [accountOpen, setAccountOpen] = useState(false);

  const searchInputRef = useRef(null);
  const accountMenuRef = useRef(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
    setAccountOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (search) setSearchOpen(true);
  }, [search]);

  useEffect(() => {
    if (searchOpen) {
      const id = setTimeout(() => searchInputRef.current?.focus(), 60);
      return () => clearTimeout(id);
    }
  }, [searchOpen]);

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
    if (!accountOpen) return;
    const onPointerDown = e => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target)) {
        setAccountOpen(false);
      }
    };
    const onKey = e => {
      if (e.key === 'Escape') setAccountOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!user) {
      setChannels([]);
      return;
    }
    let alive = true;
    api
      .get('/auth/subscriptions')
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
    setAccountOpen(false);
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
    if (location.pathname !== '/' && location.pathname !== '/trending' && location.pathname !== '/history') {
      navigate('/');
    }
  };

  const handleSearchBlur = () => {
    if (!search.trim()) {
      setSearchOpen(false);
    }
  };

  const isAuthPage = location.pathname === '/login' || location.pathname === '/signup';
  const ownChannelId = user?.channelId || user?.id;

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
            <Menu size={19} />
          </button>
          <Link to="/" className="brand" translate="no">
            <span className="brand-mark">
              <span className="brand-v">V</span>
              <span className="brand-play">▶</span>
            </span>
            <span className="brand-word">
              VYNTRA<span className="brand-dot">+</span>
            </span>
          </Link>
        </div>

        <div className="topbar-right-cluster">
          <div className="glass-nav-pill">
            <nav className="top-nav-links" aria-label="Primary">
              <NavLink end to="/">
                <House size={15} aria-hidden="true" />
                <span>Home</span>
              </NavLink>
              <NavLink to="/trending">
                <Flame size={15} aria-hidden="true" />
                <span>Trending</span>
              </NavLink>
              <NavLink to="/subscriptions">
                <Tv size={15} aria-hidden="true" />
                <span>Subscriptions</span>
              </NavLink>
              <NavLink to="/playlists">
                <ListVideo size={15} aria-hidden="true" />
                <span>Playlists</span>
              </NavLink>
              <NavLink to="/studio">
                <Clapperboard size={15} aria-hidden="true" />
                <span>Studio</span>
              </NavLink>
            </nav>

            <span className="glass-nav-divider" aria-hidden="true" />

            {searchOpen ? (
              <form className="glass-search-inline" onSubmit={handleSearchSubmit}>
                <Search size={15} aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  value={search}
                  aria-label="Search videos and creators"
                  onBlur={handleSearchBlur}
                  onKeyDown={e => {
                    if (e.key === 'Escape') {
                      setSearch('');
                      setSearchOpen(false);
                    }
                  }}
                  onChange={e => {
                    setSearch(e.target.value);
                    if (
                      location.pathname !== '/' &&
                      location.pathname !== '/trending' &&
                      location.pathname !== '/history'
                    ) {
                      navigate('/');
                    }
                  }}
                  placeholder="Search trailers, creators…"
                />
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => {
                    setSearch('');
                    setSearchOpen(false);
                  }}
                  aria-label="Close search"
                >
                  <X size={13} />
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="glass-icon-trigger"
                onClick={() => setSearchOpen(true)}
                aria-label="Search catalog"
                title="Search videos"
              >
                <Search size={16} />
              </button>
            )}

            <Link to="/upload" className="glass-upload-pill" title="Upload video">
              <Upload size={15} aria-hidden="true" />
              <span>Upload</span>
            </Link>

            <div className="glass-account-wrap" ref={accountMenuRef}>
              {user ? (
                <button
                  type="button"
                  className={`glass-account-btn ${accountOpen ? 'is-open' : ''}`}
                  onClick={() => setAccountOpen(prev => !prev)}
                  aria-label="Account menu"
                  aria-expanded={accountOpen}
                >
                  <span className="avatar avatar-mini" style={{ overflow: 'hidden', padding: 0 }}>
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
                  <ChevronDown size={14} aria-hidden="true" />
                </button>
              ) : (
                <Link className="glass-signin-pill" to="/login">
                  <UserRound size={15} aria-hidden="true" />
                  <span>Sign in</span>
                </Link>
              )}

              {user && accountOpen && (
                <div className="glass-account-dropdown" role="menu" aria-label="Account options">
                  <div className="glass-dropdown-header">
                    <strong>{user.name}</strong>
                    <small>{user.email}</small>
                  </div>
                  <Link
                    to={`/channel/${ownChannelId}`}
                    className="glass-dropdown-item"
                    role="menuitem"
                    onClick={() => setAccountOpen(false)}
                  >
                    <UserRound size={15} />
                    <span>Your Channel</span>
                  </Link>
                  <Link
                    to="/studio"
                    className="glass-dropdown-item"
                    role="menuitem"
                    onClick={() => setAccountOpen(false)}
                  >
                    <Clapperboard size={15} />
                    <span>Creator Studio</span>
                  </Link>
                  <Link
                    to="/history"
                    className="glass-dropdown-item"
                    role="menuitem"
                    onClick={() => setAccountOpen(false)}
                  >
                    <History size={15} />
                    <span>Watch History</span>
                  </Link>
                  <Link
                    to="/settings"
                    className="glass-dropdown-item"
                    role="menuitem"
                    onClick={() => setAccountOpen(false)}
                  >
                    <Settings size={15} />
                    <span>Channel Settings</span>
                  </Link>
                  <div className="glass-dropdown-divider" />
                  <button
                    type="button"
                    className="glass-dropdown-item is-danger"
                    role="menuitem"
                    onClick={leave}
                  >
                    <LogOut size={15} />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <div
        className={`sidebar-backdrop ${drawerOpen ? 'open' : ''}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden={!drawerOpen}
      />

      <aside className={`sidebar ${drawerOpen ? 'sidebar-open' : ''}`} aria-label="Slideable sidebar">
        <div className="sidebar-header">
          <Link to="/" className="brand" onClick={() => setDrawerOpen(false)} translate="no">
            <span className="brand-mark">
              <span className="brand-v">V</span>
              <span className="brand-play">▶</span>
            </span>
            <span className="brand-word">
              VYNTRA<span className="brand-dot">+</span>
            </span>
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
          <div className="side-label">UPLOADS &amp; STUDIO</div>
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
              <NavLink to={`/channel/${ownChannelId}`} onClick={() => setDrawerOpen(false)}>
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
