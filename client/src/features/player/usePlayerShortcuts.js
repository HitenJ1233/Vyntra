import { useEffect } from 'react';

/**
 * Attaches YouTube-style keyboard shortcuts to the active video element on Watch.
 * Shortcuts: Space/K (play/pause), J/L (-10s/+10s), Left/Right (-5s/+5s),
 * Up/Down (volume), M (mute), F (fullscreen), C (captions), P (PiP), ? (help).
 */
export function usePlayerShortcuts({
  videoRef,
  containerRef,
  enabled = true,
  onToggleCaptions,
  onTogglePiP,
  onToggleHelp,
  onFeedback
}) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = e => {
      const target = e.target;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const video = videoRef.current;
      if (!video) return;

      const key = e.key;
      const lower = key.toLowerCase();

      if (key === ' ' || lower === 'k') {
        e.preventDefault();
        if (video.paused) {
          video.play().catch(() => {});
          onFeedback?.('Play');
        } else {
          video.pause();
          onFeedback?.('Paused');
        }
        return;
      }

      if (lower === 'j') {
        e.preventDefault();
        video.currentTime = Math.max(0, (video.currentTime || 0) - 10);
        onFeedback?.('-10s');
        return;
      }

      if (lower === 'l') {
        e.preventDefault();
        const max = Number.isFinite(video.duration) ? video.duration : Infinity;
        video.currentTime = Math.min(max, (video.currentTime || 0) + 10);
        onFeedback?.('+10s');
        return;
      }

      if (key === 'ArrowLeft') {
        e.preventDefault();
        video.currentTime = Math.max(0, (video.currentTime || 0) - 5);
        onFeedback?.('-5s');
        return;
      }

      if (key === 'ArrowRight') {
        e.preventDefault();
        const max = Number.isFinite(video.duration) ? video.duration : Infinity;
        video.currentTime = Math.min(max, (video.currentTime || 0) + 5);
        onFeedback?.('+5s');
        return;
      }

      if (key === 'ArrowUp') {
        e.preventDefault();
        video.muted = false;
        video.volume = Math.min(1, Number((video.volume + 0.05).toFixed(2)));
        onFeedback?.(`Volume ${Math.round(video.volume * 100)}%`);
        return;
      }

      if (key === 'ArrowDown') {
        e.preventDefault();
        video.volume = Math.max(0, Number((video.volume - 0.05).toFixed(2)));
        onFeedback?.(`Volume ${Math.round(video.volume * 100)}%`);
        return;
      }

      if (lower === 'm') {
        e.preventDefault();
        video.muted = !video.muted;
        onFeedback?.(video.muted ? 'Muted' : 'Unmuted');
        return;
      }

      if (lower === 'f') {
        e.preventDefault();
        const host = containerRef?.current || video;
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
        } else {
          host.requestFullscreen?.().catch(() => {
            video.webkitEnterFullscreen?.();
          });
        }
        return;
      }

      if (lower === 'c') {
        e.preventDefault();
        onToggleCaptions?.();
        return;
      }

      if (lower === 'p') {
        e.preventDefault();
        onTogglePiP?.();
        return;
      }

      if (key === '?') {
        e.preventDefault();
        onToggleHelp?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [videoRef, containerRef, enabled, onToggleCaptions, onTogglePiP, onToggleHelp, onFeedback]);
}
