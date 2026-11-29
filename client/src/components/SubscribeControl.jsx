import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, BellOff, BellRing, Check, ChevronDown } from 'lucide-react';
import api from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatViews } from './VideoCard';
import '../features/channels/channels.css';

const NOTIFICATION_OPTIONS = [
  {
    value: 'all',
    label: 'All',
    description: 'Every new upload',
    Icon: BellRing
  },
  {
    value: 'personalized',
    label: 'Personalized',
    description: 'Occasional highlights',
    Icon: Bell
  },
  {
    value: 'none',
    label: 'None / Muted',
    description: 'Mute notifications',
    Icon: BellOff
  }
];

function normalizePreference(value) {
  return value === 'all' || value === 'personalized' || value === 'none' ? value : 'all';
}

function extractErrorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

export default function SubscribeControl({
  channelId,
  ownerId,
  initialSubscribed = false,
  initialPreference = 'all',
  initialSubscriberCount = 0,
  compact = false,
  onChange
}) {
  const { user, updateUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const groupRef = useRef(null);

  const [subscribed, setSubscribed] = useState(Boolean(initialSubscribed));
  const [preference, setPreference] = useState(normalizePreference(initialPreference));
  const [subscriberCount, setSubscriberCount] = useState(Math.max(0, Number(initialSubscriberCount) || 0));
  const [subBusy, setSubBusy] = useState(false);
  const [prefBusy, setPrefBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setSubscribed(Boolean(initialSubscribed));
  }, [channelId, initialSubscribed]);

  useEffect(() => {
    setPreference(normalizePreference(initialPreference));
  }, [channelId, initialPreference]);

  useEffect(() => {
    setSubscriberCount(Math.max(0, Number(initialSubscriberCount) || 0));
  }, [channelId, initialSubscriberCount]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = e => {
      if (groupRef.current && !groupRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = e => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const userId = user?.id || user?._id;
  const isOwner = Boolean(
    user &&
      ((ownerId && userId && String(userId) === String(ownerId)) ||
        (channelId && user.channelId && String(user.channelId) === String(channelId)))
  );

  if (isOwner) {
    return (
      <div className={`subscribe-control-group${compact ? ' is-compact' : ''}`}>
        <Link to="/settings" className="subscribe-owner-link">
          Your channel
        </Link>
      </div>
    );
  }

  const ActiveBellIcon = preference === 'none' ? BellOff : preference === 'personalized' ? Bell : BellRing;

  const notifyParent = (nextSubscribed, nextPreference, nextCount) => {
    onChange?.({
      subscribed: nextSubscribed,
      notificationPreference: nextSubscribed ? nextPreference : null,
      subscriberCount: nextCount
    });
  };

  const handleToggleSubscribe = async () => {
    if (!user) {
      navigate('/login', { state: { from: `${location.pathname}${location.search}` } });
      return;
    }
    if (!channelId || subBusy) return;

    const prevSubscribed = subscribed;
    const prevPreference = preference;
    const prevCount = subscriberCount;

    const nextSubscribed = !prevSubscribed;
    const nextPreference = nextSubscribed ? 'all' : prevPreference;
    const nextCount = nextSubscribed ? prevCount + 1 : Math.max(0, prevCount - 1);

    setError('');
    setMenuOpen(false);
    setSubscribed(nextSubscribed);
    setPreference(nextPreference);
    setSubscriberCount(nextCount);
    setSubBusy(true);
    notifyParent(nextSubscribed, nextPreference, nextCount);

    try {
      const targetId = encodeURIComponent(channelId);
      const { data } = nextSubscribed
        ? await api.post(`/subscriptions/${targetId}`)
        : await api.delete(`/subscriptions/${targetId}`);

      const serverSubscribed = typeof data?.subscribed === 'boolean' ? data.subscribed : nextSubscribed;
      const serverCount =
        typeof data?.subscriberCount === 'number' ? Math.max(0, data.subscriberCount) : nextCount;
      const serverPreference = serverSubscribed
        ? normalizePreference(data?.notificationPreference)
        : 'all';

      setSubscribed(serverSubscribed);
      setSubscriberCount(serverCount);
      setPreference(serverPreference);

      if (Array.isArray(data?.subscribedTo)) {
        updateUser({ subscribedTo: data.subscribedTo });
      }
      notifyParent(serverSubscribed, serverPreference, serverCount);
    } catch (err) {
      setSubscribed(prevSubscribed);
      setPreference(prevPreference);
      setSubscriberCount(prevCount);
      notifyParent(prevSubscribed, prevPreference, prevCount);
      setError(extractErrorMessage(err, 'Could not update subscription.'));
    } finally {
      setSubBusy(false);
    }
  };

  const handleSelectPreference = async nextPref => {
    if (!user) {
      navigate('/login', { state: { from: `${location.pathname}${location.search}` } });
      return;
    }
    if (!channelId || !subscribed || prefBusy) return;
    if (nextPref === preference) {
      setMenuOpen(false);
      return;
    }

    const prevPref = preference;
    setError('');
    setMenuOpen(false);
    setPreference(nextPref);
    setPrefBusy(true);
    notifyParent(true, nextPref, subscriberCount);

    try {
      const { data } = await api.patch(`/subscriptions/${encodeURIComponent(channelId)}/notifications`, {
        notificationPreference: nextPref
      });
      const serverPref = normalizePreference(data?.notificationPreference || nextPref);
      const serverCount =
        typeof data?.subscriberCount === 'number' ? Math.max(0, data.subscriberCount) : subscriberCount;
      setPreference(serverPref);
      setSubscriberCount(serverCount);
      notifyParent(true, serverPref, serverCount);
    } catch (err) {
      setPreference(prevPref);
      notifyParent(true, prevPref, subscriberCount);
      setError(extractErrorMessage(err, 'Could not update notification preference.'));
    } finally {
      setPrefBusy(false);
    }
  };

  return (
    <div
      ref={groupRef}
      className={`subscribe-control-group${compact ? ' is-compact' : ''}`}
    >
      <div className={`subscribe-pill-shell${subscribed ? ' is-subscribed' : ''}`}>
        <button
          type="button"
          className={`subscribe-main-btn${subscribed ? ' is-subscribed' : ''}`}
          onClick={handleToggleSubscribe}
          disabled={subBusy || !channelId}
        >
          {subscribed ? <Check size={15} /> : null}
          <span>{subBusy ? (subscribed ? 'Updating…' : 'Saving…') : subscribed ? 'Subscribed' : 'Subscribe'}</span>
          {!compact && (
            <span className="subscribe-count">{formatViews(subscriberCount)}</span>
          )}
        </button>

        {subscribed && (
          <button
            type="button"
            className="subscribe-bell-btn"
            aria-label="Notification preferences"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            disabled={prefBusy || subBusy}
            onClick={() => setMenuOpen(open => !open)}
          >
            <ActiveBellIcon size={15} />
            {!compact && <ChevronDown size={13} />}
          </button>
        )}
      </div>

      {subscribed && menuOpen && (
        <div className="bell-menu" role="menu" aria-label="Notification preferences">
          <div className="bell-menu-heading">Notifications</div>
          {NOTIFICATION_OPTIONS.map(({ value, label, description, Icon }) => {
            const selected = preference === value;
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`bell-menu-item${selected ? ' is-selected' : ''}`}
                onClick={() => handleSelectPreference(value)}
              >
                <span className="bell-menu-icon">
                  <Icon size={15} />
                </span>
                <span className="bell-menu-copy">
                  <strong>{label}</strong>
                  <small>{description}</small>
                </span>
                {selected && <Check size={14} className="bell-menu-check" />}
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div className="subscribe-control-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
