import { useCallback, useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Captions,
  Keyboard,
  MoreVertical,
  PictureInPicture2,
  RotateCcw,
  Settings2,
  Share2,
  ThumbsUp,
  Upload,
  X
} from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import SubscribeControl from '../components/SubscribeControl';
import { formatDuration, formatViews, timeAgo } from '../components/VideoCard';
import { usePlayerShortcuts } from '../features/player/usePlayerShortcuts';
import UpNextSidebar from '../features/player/UpNextSidebar';
import NestedComments from '../features/engagement/NestedComments';
import SaveToPlaylistMenu from '../features/library/SaveToPlaylistMenu';
import '../features/player/player.css';

function getSessionId() {
  try {
    let sid = sessionStorage.getItem('vyntra_watch_session');
    if (!sid) {
      sid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem('vyntra_watch_session', sid);
    }
    return sid;
  } catch {
    return 'anon-session';
  }
}

export default function Watch() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const playlistId = new URLSearchParams(location.search).get('playlist');

  const [video, setVideo] = useState(null);
  const [comments, setComments] = useState([]);
  const [error, setError] = useState('');
  const [commentError, setCommentError] = useState('');
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [copied, setCopied] = useState(false);

  const playerRef = useRef(null);
  const stageRef = useRef(null);
  const hlsRef = useRef(null);
  const feedbackTimerRef = useRef(null);
  const pendingWatchSecRef = useRef(0);
  const lastPlaybackTickRef = useRef(null);
  const lastHistorySaveRef = useRef(0);
  const resumeAppliedRef = useRef(false);

  const [qualityLevels, setQualityLevels] = useState([]);
  const [quality, setQuality] = useState('auto');
  const [activeLevelHeight, setActiveLevelHeight] = useState(null);
  const [decodedResolution, setDecodedResolution] = useState('');
  const [isHlsSource, setIsHlsSource] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [playerSettingsOpen, setPlayerSettingsOpen] = useState(false);

  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [captionsPopoverOpen, setCaptionsPopoverOpen] = useState(false);
  const [customCaptionUrl, setCustomCaptionUrl] = useState('');
  const [customCaptionName, setCustomCaptionName] = useState('');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isPiP, setIsPiP] = useState(false);
  const [hudToast, setHudToast] = useState('');
  const [resumedFromSec, setResumedFromSec] = useState(0);
  const [savedPositionSec, setSavedPositionSec] = useState(0);
  const [autoplayNext, setAutoplayNext] = useState(true);
  const [nextVideo, setNextVideo] = useState(null);

  const showFeedback = useCallback(text => {
    setHudToast(text);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setHudToast(''), 1300);
  }, []);

  const changePlaybackSpeed = value => {
    const speed = Number(value);
    setPlaybackSpeed(speed);
    if (playerRef.current) playerRef.current.playbackRate = speed;
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      if (customCaptionUrl && customCaptionUrl.startsWith('blob:')) {
        URL.revokeObjectURL(customCaptionUrl);
      }
    };
  }, [customCaptionUrl]);

  useEffect(() => {
    let alive = true;
    resumeAppliedRef.current = false;
    setResumedFromSec(0);
    setSavedPositionSec(0);
    setError('');
    setCommentError('');
    pendingWatchSecRef.current = 0;
    lastPlaybackTickRef.current = null;
    lastHistorySaveRef.current = 0;

    const historyRequest = user
      ? api.get(`/history/${id}`).catch(() => null)
      : Promise.resolve(null);

    Promise.all([api.get(`/videos/${id}`), api.get(`/videos/${id}/comments`), historyRequest])
      .then(([vRes, cRes, hRes]) => {
        if (!alive) return;
        const loadedVideo = vRes.data.video;
        setVideo(loadedVideo);
        setComments(cRes.data.comments || []);
        setLikeCount(loadedVideo.likeCount ?? loadedVideo.likes?.length ?? 0);
        setLiked(
          typeof loadedVideo.liked === 'boolean'
            ? loadedVideo.liked
            : Boolean(user && loadedVideo.likes?.some(uid => String(uid) === String(user.id)))
        );

        let localPos = 0;
        try {
          localPos = Number(localStorage.getItem(`vyntra_resume_${id}`)) || 0;
        } catch {
          localPos = 0;
        }
        const serverPos = Number(hRes?.data?.entry?.lastPositionSec) || 0;
        setSavedPositionSec(Math.max(serverPos, localPos));

        api.post(`/videos/${id}/view`).catch(() => {});
      })
      .catch(e => {
        if (alive) setError(e.response?.data?.message || 'Could not load this video.');
      });

    return () => {
      alive = false;
    };
  }, [id, user?.id]);

  // HLS & Source setup
  useEffect(() => {
    const element = playerRef.current;
    if (!element || !video?.videoUrl) return;
    const source = mediaUrl(video.videoUrl);
    const isHls = source.includes('.m3u8');
    setIsHlsSource(isHls);
    setQualityLevels([]);
    setQuality('auto');
    setActiveLevelHeight(null);
    setDecodedResolution('');
    setPlaybackSpeed(1);
    element.playbackRate = 1;

    const syncDecodedRes = () => {
      if (element.videoWidth && element.videoHeight) {
        setDecodedResolution(`${element.videoWidth}×${element.videoHeight}`);
      }
    };
    element.addEventListener('loadedmetadata', syncDecodedRes);
    element.addEventListener('resize', syncDecodedRes);

    if (isHls) {
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: false });
        hlsRef.current = hls;
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          setQualityLevels(
            hls.levels.map(level => ({
              height: level.height,
              label: level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)} kbps`
            }))
          );
          if (hls.currentLevel >= 0 && hls.levels[hls.currentLevel]?.height) {
            setActiveLevelHeight(hls.levels[hls.currentLevel].height);
          }
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
          const switched = hls.levels?.[data.level];
          if (switched?.height) setActiveLevelHeight(switched.height);
        });
        hls.loadSource(source);
        hls.attachMedia(element);
        return () => {
          element.removeEventListener('loadedmetadata', syncDecodedRes);
          element.removeEventListener('resize', syncDecodedRes);
          hls.destroy();
          hlsRef.current = null;
          setQualityLevels([]);
          setQuality('auto');
          setActiveLevelHeight(null);
          setDecodedResolution('');
          setIsHlsSource(false);
        };
      }
      if (element.canPlayType('application/vnd.apple.mpegurl')) {
        element.src = source;
        setQualityLevels([
          { height: 360, label: '360p' },
          { height: 480, label: '480p' },
          { height: 720, label: '720p' }
        ]);
      }
    } else {
      element.src = source;
    }
    return () => {
      element.removeEventListener('loadedmetadata', syncDecodedRes);
      element.removeEventListener('resize', syncDecodedRes);
    };
  }, [video?.videoUrl]);

  // Apply resume position once metadata is ready
  useEffect(() => {
    const element = playerRef.current;
    if (!element || !savedPositionSec || resumeAppliedRef.current) return;

    const applyResume = () => {
      if (resumeAppliedRef.current) return;
      const dur = Number.isFinite(element.duration) ? element.duration : video?.durationSec || 0;
      if (savedPositionSec > 5 && (!dur || savedPositionSec < dur - 5)) {
        element.currentTime = savedPositionSec;
        setResumedFromSec(Math.floor(savedPositionSec));
      }
      resumeAppliedRef.current = true;
    };

    if (element.readyState >= 1) {
      applyResume();
      return;
    }
    element.addEventListener('loadedmetadata', applyResume, { once: true });
    return () => element.removeEventListener('loadedmetadata', applyResume);
  }, [savedPositionSec, video?.durationSec, video?.videoUrl]);

  const persistResumePosition = useCallback(
    (positionSec, durationSec) => {
      if (!video?._id) return;
      const safePos = Math.max(0, Math.floor(positionSec || 0));
      const safeDur = Math.max(0, Math.floor(durationSec || video.durationSec || 0));
      try {
        localStorage.setItem(`vyntra_resume_${video._id}`, String(safePos));
      } catch {
        // ignore storage quota errors
      }
      if (user && safePos > 0) {
        api
          .put(`/history/${video._id}`, { lastPositionSec: safePos, durationSec: safeDur })
          .catch(() => {});
      }
    },
    [user, video?._id, video?.durationSec]
  );

  const dispatchWatchHeartbeat = useCallback(() => {
    const watchedSeconds = Math.round(pendingWatchSecRef.current);
    if (!video?._id || watchedSeconds < 1) return;
    pendingWatchSecRef.current = 0;

    const el = playerRef.current;
    const positionSec = Math.max(0, Math.round(el?.currentTime || 0));
    const durationSec = Math.max(
      0,
      Math.round((Number.isFinite(el?.duration) ? el.duration : video.durationSec) || 0)
    );

    api
      .post('/watch-events', {
        videoId: video._id,
        watchedSeconds,
        positionSec,
        durationSec,
        sessionId: getSessionId()
      })
      .catch(() => {});
  }, [video?._id, video?.durationSec]);

  // Playback progress, resume persistence & watch-event heartbeats
  useEffect(() => {
    const element = playerRef.current;
    if (!element || !video?._id) return;

    const onPlay = () => {
      lastPlaybackTickRef.current = Date.now();
    };

    const onTimeUpdate = () => {
      const now = Date.now();
      if (lastPlaybackTickRef.current && !element.paused) {
        const deltaSec = Math.min(5, Math.max(0, (now - lastPlaybackTickRef.current) / 1000));
        pendingWatchSecRef.current += deltaSec;
      }
      lastPlaybackTickRef.current = now;

      if (pendingWatchSecRef.current >= 15) {
        dispatchWatchHeartbeat();
      }
      if (now - lastHistorySaveRef.current >= 8000 && element.currentTime > 2) {
        lastHistorySaveRef.current = now;
        const dur = Number.isFinite(element.duration) ? element.duration : video.durationSec;
        persistResumePosition(element.currentTime, dur);
      }
    };

    const onPause = () => {
      lastPlaybackTickRef.current = null;
      dispatchWatchHeartbeat();
      const dur = Number.isFinite(element.duration) ? element.duration : video.durationSec;
      persistResumePosition(element.currentTime, dur);
    };

    const onEnded = () => {
      lastPlaybackTickRef.current = null;
      dispatchWatchHeartbeat();
      const dur = Number.isFinite(element.duration) ? element.duration : video.durationSec;
      persistResumePosition(dur || element.currentTime, dur);
      if (autoplayNext && nextVideo?._id) {
        navigate(`/watch/${nextVideo._id}${playlistId ? `?playlist=${playlistId}` : ''}`);
      }
    };

    const onEnterPiP = () => setIsPiP(true);
    const onLeavePiP = () => setIsPiP(false);

    element.addEventListener('play', onPlay);
    element.addEventListener('timeupdate', onTimeUpdate);
    element.addEventListener('pause', onPause);
    element.addEventListener('ended', onEnded);
    element.addEventListener('enterpictureinpicture', onEnterPiP);
    element.addEventListener('leavepictureinpicture', onLeavePiP);

    return () => {
      dispatchWatchHeartbeat();
      const dur = Number.isFinite(element.duration) ? element.duration : video.durationSec;
      if (element.currentTime > 2) {
        persistResumePosition(element.currentTime, dur);
      }
      element.removeEventListener('play', onPlay);
      element.removeEventListener('timeupdate', onTimeUpdate);
      element.removeEventListener('pause', onPause);
      element.removeEventListener('ended', onEnded);
      element.removeEventListener('enterpictureinpicture', onEnterPiP);
      element.removeEventListener('leavepictureinpicture', onLeavePiP);
    };
  }, [
    video?._id,
    video?.durationSec,
    autoplayNext,
    nextVideo?._id,
    playlistId,
    navigate,
    dispatchWatchHeartbeat,
    persistResumePosition
  ]);

  const suppliedCaptionUrl =
    video?.captionsUrl || video?.subtitles?.[0]?.url || customCaptionUrl || '';

  // Sync HTML5 TextTrack mode with captionsEnabled
  useEffect(() => {
    const element = playerRef.current;
    if (!element?.textTracks?.length) return;
    for (let i = 0; i < element.textTracks.length; i++) {
      element.textTracks[i].mode = captionsEnabled ? 'showing' : 'disabled';
    }
  }, [captionsEnabled, suppliedCaptionUrl]);

  const toggleCaptions = useCallback(() => {
    if (!suppliedCaptionUrl) {
      setCaptionsPopoverOpen(true);
      showFeedback('Load a WebVTT (.vtt) track');
      return;
    }
    setCaptionsEnabled(prev => {
      const next = !prev;
      showFeedback(next ? 'Captions On' : 'Captions Off');
      return next;
    });
  }, [suppliedCaptionUrl, showFeedback]);

  const pipSupported = typeof document !== 'undefined' && Boolean(document.pictureInPictureEnabled);

  const togglePiP = useCallback(async () => {
    const element = playerRef.current;
    if (!element || !pipSupported) {
      showFeedback('PiP unavailable');
      return;
    }
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        showFeedback('PiP Closed');
      } else {
        await element.requestPictureInPicture();
        showFeedback('Picture-in-Picture');
      }
    } catch {
      showFeedback('PiP unavailable');
    }
  }, [pipSupported, showFeedback]);

  usePlayerShortcuts({
    videoRef: playerRef,
    containerRef: stageRef,
    enabled: Boolean(video),
    onToggleCaptions: toggleCaptions,
    onTogglePiP: togglePiP,
    onToggleHelp: () => setShortcutsOpen(prev => !prev),
    onFeedback: showFeedback
  });

  const handleVttUpload = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (customCaptionUrl && customCaptionUrl.startsWith('blob:')) {
      URL.revokeObjectURL(customCaptionUrl);
    }
    const url = URL.createObjectURL(file);
    setCustomCaptionUrl(url);
    setCustomCaptionName(file.name);
    setCaptionsEnabled(true);
    setCaptionsPopoverOpen(false);
    showFeedback('Captions Loaded');
  };

  const changeQuality = value => {
    const normalized = String(value);
    setQuality(normalized);
    if (hlsRef.current) {
      if (normalized === 'auto') {
        hlsRef.current.currentLevel = -1;
        showFeedback('Quality: Auto');
      } else {
        const levelIndex = hlsRef.current.levels.findIndex(
          level => Number(level.height) === Number(normalized)
        );
        if (levelIndex >= 0) {
          hlsRef.current.currentLevel = levelIndex;
          setActiveLevelHeight(Number(normalized));
          showFeedback(`Quality: ${normalized}p`);
        }
      }
      return;
    }
    if (!video?.videoUrl?.includes('/hls/')) return;
    const element = playerRef.current;
    const currentTime = element?.currentTime || 0;
    const wasPlaying = element && !element.paused;
    const master = mediaUrl(video.videoUrl);
    const variant =
      value === 'auto' ? master : master.replace(/master\.m3u8(?:\?.*)?$/, `${value}p/index.m3u8`);
    if (element) {
      element.src = variant;
      element.load();
      element.addEventListener(
        'loadedmetadata',
        () => {
          element.currentTime = currentTime;
          if (wasPlaying) element.play().catch(() => {});
        },
        { once: true }
      );
    }
  };

  const like = async () => {
    if (!user) return navigate('/login');
    try {
      const { data } = liked
        ? await api.delete(`/videos/${id}/like`)
        : await api.post(`/videos/${id}/like`);
      setLiked(data.liked);
      setLikeCount(data.likeCount);
    } catch (e) {
      setError(e.response?.data?.message || 'Could not update like.');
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

  const postComment = async (commentBody, parentId = null) => {
    setCommentError('');
    try {
      const { data } = await api.post(`/videos/${id}/comments`, {
        body: commentBody,
        parent: parentId || null
      });
      return data.comment;
    } catch (e) {
      setCommentError(
        e.response?.data?.error?.message || e.response?.data?.message || 'Could not add comment.'
      );
      return null;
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

  const creatorChannelId = video.owner?.channelId || video.owner?._id;
  const creatorPath = creatorChannelId ? `/channel/${creatorChannelId}` : '/';

  return (
    <div className="page-wrap watch-page">
      <Link className="back-home" to="/">
        <ArrowLeft size={16} /> Back to explore
      </Link>

      <div className="watch-layout watch-layout-enhanced">
        <div className="watch-primary">
          <div className="player-stage" ref={stageRef}>
            {hudToast && <div className="player-hud-toast">{hudToast}</div>}

            {resumedFromSec > 0 && (
              <div className="player-resume-banner">
                <span>Resumed from {formatDuration(resumedFromSec)}</span>
                <button
                  type="button"
                  onClick={() => {
                    if (playerRef.current) playerRef.current.currentTime = 0;
                    setResumedFromSec(0);
                    persistResumePosition(0, video.durationSec);
                  }}
                >
                  <RotateCcw size={11} style={{ display: 'inline', marginRight: '4px' }} />
                  Start over
                </button>
              </div>
            )}

            <div className="player-shell">
              <video
                ref={playerRef}
                key={video._id}
                controls
                playsInline
                preload="metadata"
                crossOrigin="anonymous"
                poster={mediaUrl(video.thumbnailUrl)}
              >
                {suppliedCaptionUrl && (
                  <track
                    kind="captions"
                    src={
                      suppliedCaptionUrl.startsWith('blob:')
                        ? suppliedCaptionUrl
                        : mediaUrl(suppliedCaptionUrl)
                    }
                    srcLang="en"
                    label={customCaptionName || 'English (WebVTT)'}
                    default={captionsEnabled}
                  />
                )}
              </video>

              <div className="player-settings-menu">
                <button
                  type="button"
                  className="player-settings-trigger"
                  aria-label="Playback settings"
                  aria-expanded={playerSettingsOpen}
                  onClick={() => setPlayerSettingsOpen(open => !open)}
                >
                  <MoreVertical size={20} />
                </button>
                {playerSettingsOpen && (
                  <div className="player-settings-popover" role="menu">
                    <div className="player-settings-heading">
                      <Settings2 size={15} /> Playback settings
                    </div>
                    <div className="player-setting-row">
                      <label htmlFor="playback-speed">Speed</label>
                      <select
                        id="playback-speed"
                        value={playbackSpeed}
                        onChange={e => changePlaybackSpeed(e.target.value)}
                        aria-label="Playback speed"
                      >
                        <option value={0.25}>0.25×</option>
                        <option value={0.5}>0.5×</option>
                        <option value={0.75}>0.75×</option>
                        <option value={1}>Normal</option>
                        <option value={1.25}>1.25×</option>
                        <option value={1.5}>1.5×</option>
                        <option value={1.75}>1.75×</option>
                        <option value={2}>2×</option>
                      </select>
                    </div>
                    {isHlsSource && qualityLevels.length > 0 && (
                      <div className="player-setting-row">
                        <label htmlFor="video-quality">Quality</label>
                        <select
                          id="video-quality"
                          value={quality}
                          onChange={e => changeQuality(e.target.value)}
                        >
                          <option value="auto">Auto</option>
                          {qualityLevels.map(level => (
                            <option key={level.height} value={level.height}>
                              {level.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="player-enhancements-bar">
              <div className="player-enhancements-left">
                <button
                  type="button"
                  className={`player-tool-btn${captionsEnabled ? ' is-active' : ''}`}
                  onClick={toggleCaptions}
                  title="Toggle WebVTT captions (C)"
                >
                  <Captions size={15} />
                  <span>{captionsEnabled ? 'CC On' : 'Captions'}</span>
                </button>

                <button
                  type="button"
                  className="player-tool-btn"
                  onClick={() => {
                    setCaptionsPopoverOpen(o => !o);
                    setShortcutsOpen(false);
                  }}
                >
                  <Upload size={14} />
                  <span>{customCaptionName ? 'Change .vtt' : 'Load .vtt'}</span>
                </button>

                <button
                  type="button"
                  className={`player-tool-btn${isPiP ? ' is-active' : ''}`}
                  onClick={togglePiP}
                  disabled={!pipSupported}
                  title="Picture-in-Picture (P)"
                >
                  <PictureInPicture2 size={15} />
                  <span>{isPiP ? 'Exit PiP' : 'PiP'}</span>
                </button>
              </div>

              <div className="player-enhancements-right">
                {isHlsSource && qualityLevels.length > 0 && (
                  <div className="player-quality-pills" role="group" aria-label="Video resolution selector">
                    <button
                      type="button"
                      className={`player-quality-chip${String(quality) === 'auto' ? ' is-active' : ''}`}
                      onClick={() => changeQuality('auto')}
                      title="Adaptive bitrate (Auto)"
                    >
                      Auto{String(quality) === 'auto' && activeLevelHeight ? ` (${activeLevelHeight}p)` : ''}
                    </button>
                    {qualityLevels.map(level => (
                      <button
                        key={level.height}
                        type="button"
                        className={`player-quality-chip${String(quality) === String(level.height) ? ' is-active' : ''}`}
                        onClick={() => changeQuality(level.height)}
                        title={`Lock resolution to ${level.label}`}
                      >
                        {level.label}
                      </button>
                    ))}
                    {decodedResolution && (
                      <span className="player-res-readout" title="Active decoded video stream dimensions">
                        {decodedResolution}
                      </span>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  className={`player-tool-btn${shortcutsOpen ? ' is-active' : ''}`}
                  onClick={() => {
                    setShortcutsOpen(o => !o);
                    setCaptionsPopoverOpen(false);
                  }}
                  title="Keyboard shortcuts (?)"
                >
                  <Keyboard size={15} />
                  <span>Shortcuts</span>
                </button>
              </div>
            </div>

            {captionsPopoverOpen && (
              <div className="player-captions-popover" role="dialog" aria-label="WebVTT Captions">
                <div className="player-popover-head">
                  <span>WebVTT Captions</span>
                  <button type="button" onClick={() => setCaptionsPopoverOpen(false)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="caption-upload-row">
                  <span>
                    {suppliedCaptionUrl
                      ? `Loaded: ${customCaptionName || 'Creator WebVTT track'}`
                      : 'No WebVTT subtitle track attached to this video yet.'}
                  </span>
                  <label className="caption-file-label">
                    <Upload size={14} />
                    <span>Select .vtt subtitle file</span>
                    <input type="file" accept=".vtt,text/vtt" hidden onChange={handleVttUpload} />
                  </label>
                </div>
              </div>
            )}

            {shortcutsOpen && (
              <div className="player-shortcuts-popover" role="dialog" aria-label="Keyboard shortcuts">
                <div className="player-popover-head">
                  <span>Player Shortcuts</span>
                  <button type="button" onClick={() => setShortcutsOpen(false)}>
                    <X size={15} />
                  </button>
                </div>
                <div className="shortcuts-grid">
                  <div className="shortcut-row">
                    <span>Play / Pause</span>
                    <span>
                      <kbd>Space</kbd> / <kbd>K</kbd>
                    </span>
                  </div>
                  <div className="shortcut-row">
                    <span>Seek ±10 seconds</span>
                    <span>
                      <kbd>J</kbd> / <kbd>L</kbd>
                    </span>
                  </div>
                  <div className="shortcut-row">
                    <span>Seek ±5 seconds</span>
                    <span>
                      <kbd>←</kbd> / <kbd>→</kbd>
                    </span>
                  </div>
                  <div className="shortcut-row">
                    <span>Volume up / down</span>
                    <span>
                      <kbd>↑</kbd> / <kbd>↓</kbd>
                    </span>
                  </div>
                  <div className="shortcut-row">
                    <span>Mute / Unmute</span>
                    <kbd>M</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Fullscreen</span>
                    <kbd>F</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Toggle Captions</span>
                    <kbd>C</kbd>
                  </div>
                  <div className="shortcut-row">
                    <span>Picture-in-Picture</span>
                    <kbd>P</kbd>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="watch-category">
            {video.category} <span>·</span> {timeAgo(video.publishedAt || video.createdAt)}
          </div>
          <h1 className="watch-title">{video.title}</h1>

          <div className="watch-toolbar">
            <div className="watch-owner">
              <Link to={creatorPath} className="watch-creator-link">
                <div className="creator-avatar large" style={{ overflow: 'hidden' }}>
                  {video.owner?.avatarUrl ? (
                    <img
                      src={mediaUrl(video.owner.avatarUrl)}
                      alt={video.owner.name}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  ) : (
                    video.owner?.name?.charAt(0).toUpperCase() || 'V'
                  )}
                </div>
                <div>
                  <b>{video.owner?.name || 'Vyntra creator'}</b>
                  <small>{formatViews(video.viewCount)} views</small>
                </div>
              </Link>

              <SubscribeControl
                channelId={creatorChannelId}
                ownerId={video.owner?._id}
                initialSubscribed={Boolean(video.viewerSubscription?.subscribed)}
                initialPreference={video.viewerSubscription?.notificationPreference || 'all'}
                initialSubscriberCount={video.owner?.subscriberCount || 0}
              />
            </div>

            <div className="engagement">
              <button type="button" className={liked ? 'engaged' : ''} onClick={like}>
                <ThumbsUp size={16} />
                {likeCount}
              </button>
              <SaveToPlaylistMenu videoId={video._id} variant="toolbar" />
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

          <NestedComments
            comments={comments}
            setComments={setComments}
            user={user}
            onPostComment={postComment}
            error={commentError}
          />
        </div>

        <UpNextSidebar
          videoId={video._id}
          playlistId={playlistId}
          autoplayNext={autoplayNext}
          onToggleAutoplay={setAutoplayNext}
          onNextVideoResolved={setNextVideo}
        />
      </div>
    </div>
  );
}
