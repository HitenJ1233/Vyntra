import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, SlidersHorizontal, X } from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { uploadVideoThumbnail } from '../features/uploads/multipartUploader';
import ThumbnailPicker from './ThumbnailPicker';
import '../features/uploads/thumbnailPicker.css';

const BASE_CATEGORIES = ['Technology', 'Gaming', 'Music', 'Education', 'Lifestyle', 'Travel', 'Comedy', 'Other'];

/**
 * Accessible Studio modal for editing an uploaded video's details (title, description,
 * category, tags) and/or changing its thumbnail (video snap or custom image).
 */
export default function VideoEditModal({ video, initialTab = 'details', onClose, onSaved }) {
  const dialogRef = useRef(null);
  const openerRef = useRef(null);
  const savingRef = useRef(false);
  const onCloseRef = useRef(onClose);

  const [activeTab, setActiveTab] = useState(initialTab);
  const initialForm = useMemo(
    () => ({
      title: video?.title || '',
      description: video?.description || '',
      category: video?.category || 'Other',
      tags: Array.isArray(video?.tags) ? video.tags.join(', ') : ''
    }),
    [video?._id, video?.title, video?.description, video?.category, video?.tags]
  );

  const [form, setForm] = useState(initialForm);
  const [thumbSelection, setThumbSelection] = useState({
    mode: video?.videoUrl && video.status === 'ready' ? 'snap' : 'upload',
    blob: null,
    previewUrl: '',
    fileName: '',
    timestampSec: 0
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  savingRef.current = saving;
  onCloseRef.current = onClose;

  useEffect(() => {
    openerRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusFirst = dialogRef.current?.querySelector(
      'input:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])'
    );
    focusFirst?.focus();

    const handleKeyDown = e => {
      if (e.key === 'Escape' && !savingRef.current) {
        onCloseRef.current?.();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;

      const focusable = Array.from(
        dialogRef.current.querySelectorAll(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
      if (openerRef.current && typeof openerRef.current.focus === 'function') {
        openerRef.current.focus();
      }
    };
  }, []);

  const categories = useMemo(() => {
    if (form.category && !BASE_CATEGORIES.includes(form.category)) {
      return [form.category, ...BASE_CATEGORIES];
    }
    return BASE_CATEGORIES;
  }, [form.category]);

  const detailsChanged =
    form.title.trim() !== initialForm.title.trim() ||
    form.description !== initialForm.description ||
    form.category !== initialForm.category ||
    form.tags.trim() !== initialForm.tags.trim();

  const hasPendingChanges = detailsChanged || Boolean(thumbSelection.blob);

  const handleSave = async e => {
    e?.preventDefault();
    if (!video?._id || !hasPendingChanges) return;

    if (detailsChanged && !form.title.trim()) {
      setActiveTab('details');
      setError('A video title is required.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      let updatedVideo = { ...video };

      if (detailsChanged) {
        const { data } = await api.patch(`/videos/${video._id}`, {
          title: form.title.trim(),
          description: form.description,
          category: form.category,
          tags: form.tags
        });
        if (data?.video) updatedVideo = { ...updatedVideo, ...data.video };
      }

      if (thumbSelection.blob) {
        const thumbRes = await uploadVideoThumbnail({
          videoId: video._id,
          fileOrBlob: thumbSelection.blob,
          fileName: thumbSelection.fileName
        });
        updatedVideo = {
          ...updatedVideo,
          thumbnailUrl: thumbRes.thumbnailUrl,
          thumbnailKey: thumbRes.video?.thumbnailKey || updatedVideo.thumbnailKey
        };
      }

      onSaved?.(updatedVideo);
      onClose?.();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          err.message ||
          'Could not save video changes.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="thumb-modal-backdrop"
      onClick={e => {
        if (e.target === e.currentTarget && !saving) onClose?.();
      }}
    >
      <div
        ref={dialogRef}
        className="thumb-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="video-edit-modal-title"
      >
        <div className="thumb-modal-head">
          <div>
            <div className="eyebrow muted">CREATOR STUDIO / EDIT VIDEO</div>
            <h2 id="video-edit-modal-title">Edit video &amp; thumbnail</h2>
            <p className="thumb-modal-sub">{video?.title}</p>
          </div>
          <button
            type="button"
            className="thumb-modal-close"
            aria-label="Close edit video dialog"
            disabled={saving}
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </div>

        <div className="edit-modal-tabs" role="tablist" aria-label="Edit video sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'details'}
            className={`thumb-mode-tab${activeTab === 'details' ? ' is-active' : ''}`}
            disabled={saving}
            onClick={() => setActiveTab('details')}
          >
            <SlidersHorizontal size={14} aria-hidden="true" /> Video details
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'thumbnail'}
            className={`thumb-mode-tab${activeTab === 'thumbnail' ? ' is-active' : ''}`}
            disabled={saving}
            onClick={() => setActiveTab('thumbnail')}
          >
            <Camera size={14} aria-hidden="true" /> Thumbnail
          </button>
        </div>

        {activeTab === 'details' ? (
          <form id="studio-video-edit-form" className="edit-details-form" onSubmit={handleSave}>
            <label className="field-label">
              Title <span>Required</span>
              <input
                name="title"
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
                required
                maxLength={120}
                disabled={saving}
                placeholder="Give your video a clear title…"
              />
            </label>
            <label className="field-label">
              Description
              <textarea
                name="description"
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                maxLength={3000}
                rows={4}
                disabled={saving}
                placeholder="Tell viewers what this video covers…"
              />
            </label>
            <div className="form-two-col">
              <label className="field-label">
                Category
                <select
                  name="category"
                  value={form.category}
                  onChange={e => setForm({ ...form, category: e.target.value })}
                  disabled={saving}
                >
                  {categories.map(c => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field-label">
                Tags <span>Comma separated</span>
                <input
                  name="tags"
                  value={form.tags}
                  onChange={e => setForm({ ...form, tags: e.target.value })}
                  disabled={saving}
                  placeholder="react, design, tutorial…"
                />
              </label>
            </div>
          </form>
        ) : (
          <ThumbnailPicker
            videoSrc={video?.status === 'ready' ? mediaUrl(video.videoUrl) : ''}
            initialThumbnailUrl={mediaUrl(video?.thumbnailUrl)}
            allowAutoMode={false}
            value={thumbSelection}
            onChange={setThumbSelection}
            disabled={saving}
          />
        )}

        {error && (
          <div className="form-error" role="alert" aria-live="polite">
            {error}
          </div>
        )}

        <div className="thumb-modal-footer">
          <button type="button" className="outline-button" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={saving || !hasPendingChanges}
            onClick={handleSave}
          >
            <Check size={16} /> {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </div>
  );
}
