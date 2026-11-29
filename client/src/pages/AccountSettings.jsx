import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Link2,
  Plus,
  Save,
  Trash2,
  Upload,
  UserRound
} from 'lucide-react';
import api, { mediaUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import '../features/channels/channels.css';

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_LINKS = 3;
const HANDLE_REGEX = /^[a-z0-9][a-z0-9_-]{1,38}[a-z0-9]$/;

function extractApiError(err, fallback) {
  const details = err?.response?.data?.error?.details;
  const fieldMap = {};
  if (Array.isArray(details)) {
    details.forEach(item => {
      if (item?.field && item?.message && !fieldMap[item.field]) {
        fieldMap[item.field] = item.message;
      }
    });
  }
  const message =
    err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
  return { message, fieldMap };
}

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export default function AccountSettings() {
  const { updateUser } = useAuth();
  const fileInputRef = useRef(null);
  const previewObjectUrlRef = useRef('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [channel, setChannel] = useState(null);
  const [accountEmail, setAccountEmail] = useState('');
  const [initialUserName, setInitialUserName] = useState('');
  const [initialChannelName, setInitialChannelName] = useState('');

  const [form, setForm] = useState({
    userName: '',
    channelName: '',
    handle: '',
    description: '',
    avatarUrl: '',
    bannerUrl: '',
    links: []
  });

  const [localAvatarPreview, setLocalAvatarPreview] = useState('');
  const [avatarPreviewFailed, setAvatarPreviewFailed] = useState(false);
  const [bannerPreviewFailed, setBannerPreviewFailed] = useState(false);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [success, setSuccess] = useState('');

  const revokePreviewObjectUrl = () => {
    if (previewObjectUrlRef.current) {
      URL.revokeObjectURL(previewObjectUrlRef.current);
      previewObjectUrlRef.current = '';
    }
  };

  const fetchAccount = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const { data } = await api.get('/users/me');
      const me = data?.user || {};
      const ch = data?.channel || {};

      setChannel(ch);
      setAccountEmail(me.email || '');
      setInitialUserName(me.name || '');
      setInitialChannelName(ch.name || me.name || '');

      const links = Array.isArray(ch.links)
        ? ch.links.slice(0, MAX_LINKS).map(item => ({
            label: item?.label || '',
            url: item?.url || ''
          }))
        : [];

      setForm({
        userName: me.name || '',
        channelName: ch.name || me.name || '',
        handle: ch.handle || me.handle || '',
        description: ch.description || '',
        avatarUrl: ch.avatarUrl || me.avatarUrl || '',
        bannerUrl: ch.bannerUrl || '',
        links
      });
      setAvatarPreviewFailed(false);
      setBannerPreviewFailed(false);
    } catch (err) {
      const { message } = extractApiError(err, 'Could not load your account and channel settings.');
      setLoadError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAccount();
    return () => revokePreviewObjectUrl();
  }, [fetchAccount]);

  const updateField = (name, value) => {
    setForm(prev => ({ ...prev, [name]: value }));
    setFieldErrors(prev => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
    if (name === 'avatarUrl') {
      setAvatarPreviewFailed(false);
      setLocalAvatarPreview('');
      revokePreviewObjectUrl();
    }
    if (name === 'bannerUrl') {
      setBannerPreviewFailed(false);
    }
    if (success) setSuccess('');
  };

  const handleLinkChange = (index, key, value) => {
    setForm(prev => {
      const nextLinks = prev.links.map((item, i) =>
        i === index ? { ...item, [key]: value } : item
      );
      return { ...prev, links: nextLinks };
    });
    setFieldErrors(prev => {
      if (!prev.links) return prev;
      const next = { ...prev };
      delete next.links;
      return next;
    });
    if (success) setSuccess('');
  };

  const addLinkRow = () => {
    setForm(prev => {
      if (prev.links.length >= MAX_LINKS) return prev;
      return { ...prev, links: [...prev.links, { label: '', url: '' }] };
    });
  };

  const removeLinkRow = index => {
    setForm(prev => ({
      ...prev,
      links: prev.links.filter((_, i) => i !== index)
    }));
    setFieldErrors(prev => {
      if (!prev.links) return prev;
      const next = { ...prev };
      delete next.links;
      return next;
    });
  };

  const handleAvatarFileChange = async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !channel?.id) return;

    setError('');
    setSuccess('');

    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, WebP, or GIF).');
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError('Avatar image must be 5 MB or smaller.');
      return;
    }

    revokePreviewObjectUrl();
    const objectUrl = URL.createObjectURL(file);
    previewObjectUrlRef.current = objectUrl;
    setLocalAvatarPreview(objectUrl);
    setAvatarPreviewFailed(false);
    setUploadingAvatar(true);

    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const { data } = await api.post(
        `/channels/${encodeURIComponent(channel.id)}/avatar`,
        formData
      );
      const uploadedUrl = data?.avatarUrl || data?.channel?.avatarUrl || '';
      if (data?.channel) setChannel(data.channel);
      setForm(prev => ({ ...prev, avatarUrl: uploadedUrl }));
      updateUser({ avatarUrl: uploadedUrl });
      setSuccess('Avatar image uploaded and applied.');
    } catch (err) {
      const { message } = extractApiError(err, 'Could not upload avatar image.');
      setError(message);
    } finally {
      setUploadingAvatar(false);
      setLocalAvatarPreview('');
      revokePreviewObjectUrl();
    }
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (!channel?.id || saving) return;

    setError('');
    setSuccess('');
    const nextFieldErrors = {};

    const trimmedUserName = form.userName.trim();
    const trimmedChannelName = form.channelName.trim();
    const normalizedHandle = form.handle.trim().toLowerCase().replace(/^@+/, '');
    const trimmedAvatarUrl = form.avatarUrl.trim();
    const trimmedBannerUrl = form.bannerUrl.trim();

    if (!trimmedUserName) {
      nextFieldErrors.userName = 'Account name is required.';
    }
    if (!trimmedChannelName) {
      nextFieldErrors.name = 'Channel name is required.';
    }
    if (!HANDLE_REGEX.test(normalizedHandle)) {
      nextFieldErrors.handle =
        'Handle must be 3-40 lowercase letters, numbers, hyphens, or underscores.';
    }

    const cleanedLinks = [];
    for (const row of form.links) {
      const label = (row.label || '').trim();
      const url = (row.url || '').trim();
      if (!label && !url) continue;
      if (!label || !url) {
        nextFieldErrors.links = 'Each link requires both a label and a URL.';
        break;
      }
      if (!isValidHttpUrl(url)) {
        nextFieldErrors.links = 'Link URLs must start with https:// or http://.';
        break;
      }
      cleanedLinks.push({ label, url });
    }

    if (Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setError('Please fix the highlighted fields before saving.');
      return;
    }

    setFieldErrors({});
    setSaving(true);

    try {
      const userNameChanged = trimmedUserName !== initialUserName;
      const channelNameChanged = trimmedChannelName !== initialChannelName;

      let updatedUser = null;
      if (userNameChanged) {
        const { data: userRes } = await api.patch('/users/me', {
          name: trimmedUserName
        });
        updatedUser = userRes?.user || null;
        if (userRes?.channel) setChannel(userRes.channel);
        setInitialUserName(updatedUser?.name || trimmedUserName);
      }

      const channelPayload = {
        handle: normalizedHandle,
        description: form.description.trim(),
        avatarUrl: trimmedAvatarUrl,
        bannerUrl: trimmedBannerUrl,
        links: cleanedLinks
      };
      if (channelNameChanged || !userNameChanged) {
        channelPayload.name = trimmedChannelName;
      }

      const { data: chRes } = await api.patch(
        `/channels/${encodeURIComponent(channel.id)}`,
        channelPayload
      );
      const updatedChannel = chRes?.channel || { ...channel, ...channelPayload };
      setChannel(updatedChannel);

      const resolvedName = updatedChannel.name ?? updatedUser?.name ?? trimmedChannelName;
      const syncedUserName = channelNameChanged
        ? resolvedName
        : (updatedUser?.name ?? trimmedUserName);
      setInitialUserName(syncedUserName);
      setInitialChannelName(resolvedName);

      setForm(prev => ({
        ...prev,
        userName: syncedUserName,
        channelName: resolvedName,
        handle: updatedChannel.handle ?? normalizedHandle,
        description: updatedChannel.description ?? prev.description,
        avatarUrl: updatedChannel.avatarUrl ?? trimmedAvatarUrl,
        bannerUrl: updatedChannel.bannerUrl ?? trimmedBannerUrl,
        links: Array.isArray(updatedChannel.links)
          ? updatedChannel.links.slice(0, MAX_LINKS)
          : cleanedLinks
      }));

      updateUser({
        name: syncedUserName,
        avatarUrl: updatedChannel.avatarUrl ?? trimmedAvatarUrl,
        handle: updatedChannel.handle ?? normalizedHandle,
        channelId: updatedChannel.id ?? channel.id
      });

      setSuccess('Channel and account settings saved.');
    } catch (err) {
      const { message, fieldMap } = extractApiError(
        err,
        'Could not save your settings. Please try again.'
      );
      setFieldErrors(fieldMap);
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="page-wrap settings-page">
        <div className="empty-state">
          <div className="loader" />
          <p>Loading your channel settings…</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="page-wrap settings-page">
        <div className="empty-state">
          <h3>Settings unavailable</h3>
          <p>{loadError}</p>
          <button type="button" className="primary-button" onClick={fetchAccount}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  const resolvedAvatarSrc =
    localAvatarPreview ||
    (form.avatarUrl && !avatarPreviewFailed ? mediaUrl(form.avatarUrl) : '');
  const resolvedBannerSrc =
    form.bannerUrl && !bannerPreviewFailed ? mediaUrl(form.bannerUrl) : '';
  const channelRouteId = channel?.id || channel?.handle;

  return (
    <div className="page-wrap settings-page">
      <div className="settings-header">
        <div>
          <div className="eyebrow muted">ACCOUNT &amp; CHANNEL</div>
          <h1>
            Customize <span>your identity.</span>
          </h1>
          <p>
            Manage your creator profile, channel handle, artwork, and external links.
          </p>
        </div>
        {channelRouteId && (
          <Link to={`/channel/${channelRouteId}`} className="outline-button">
            <span>View public channel</span>
            <ArrowUpRight size={15} />
          </Link>
        )}
      </div>

      <div className="settings-grid">
        <aside className="settings-sidebar">
          <div className="avatar-upload-card">
            <div className="avatar-upload-banner">
              {resolvedBannerSrc ? (
                <img
                  src={resolvedBannerSrc}
                  alt="Channel banner preview"
                  onError={() => setBannerPreviewFailed(true)}
                />
              ) : (
                <div className="avatar-upload-banner-fallback" />
              )}
            </div>

            <div className="avatar-upload-body">
              <div className="avatar-preview-circle">
                {resolvedAvatarSrc ? (
                  <img
                    src={resolvedAvatarSrc}
                    alt={form.channelName || form.userName || 'Channel avatar'}
                    onError={() => setAvatarPreviewFailed(true)}
                  />
                ) : (
                  <span>
                    {(form.channelName || form.userName || 'V').charAt(0).toUpperCase()}
                  </span>
                )}
              </div>

              <div className="avatar-upload-meta">
                <strong>{form.channelName || 'Your Channel'}</strong>
                <small>
                  @{form.handle ? form.handle.replace(/^@+/, '') : 'handle'}
                </small>
                {accountEmail && (
                  <span className="avatar-account-email">{accountEmail}</span>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="avatar-file-input"
                onChange={handleAvatarFileChange}
              />

              <button
                type="button"
                className="outline-button avatar-upload-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingAvatar || !channel?.id}
              >
                <Upload size={15} />
                <span>{uploadingAvatar ? 'Uploading avatar…' : 'Upload avatar image'}</span>
              </button>
              <small className="avatar-upload-hint">
                PNG, JPG, WebP, or GIF up to 5 MB.
              </small>
            </div>
          </div>
        </aside>

        <form className="settings-form-card" onSubmit={handleSubmit} noValidate>
          <div className="settings-section-block">
            <div className="settings-block-title">
              <UserRound size={16} />
              <h2>Profile &amp; Channel Details</h2>
            </div>

            <div className="settings-two-col">
              <label className="field-label">
                <span>ACCOUNT NAME</span>
                <input
                  type="text"
                  value={form.userName}
                  onChange={e => updateField('userName', e.target.value)}
                  placeholder="Your display name"
                  maxLength={60}
                  required
                />
                {fieldErrors.userName && (
                  <em className="settings-field-error">{fieldErrors.userName}</em>
                )}
              </label>

              <label className="field-label">
                <span>CHANNEL NAME</span>
                <input
                  type="text"
                  value={form.channelName}
                  onChange={e => updateField('channelName', e.target.value)}
                  placeholder="Public channel title"
                  maxLength={80}
                  required
                />
                {fieldErrors.name && (
                  <em className="settings-field-error">{fieldErrors.name}</em>
                )}
              </label>
            </div>

            <label className="field-label">
              <span>CHANNEL HANDLE</span>
              <div className="settings-handle-input">
                <span className="settings-handle-prefix">@</span>
                <input
                  type="text"
                  value={form.handle}
                  onChange={e =>
                    updateField('handle', e.target.value.replace(/^@+/, '').toLowerCase())
                  }
                  placeholder="your-channel-handle"
                  maxLength={40}
                  required
                />
              </div>
              {fieldErrors.handle && (
                <em className="settings-field-error">{fieldErrors.handle}</em>
              )}
            </label>

            <label className="field-label">
              <span>CHANNEL BIO / DESCRIPTION</span>
              <textarea
                value={form.description}
                onChange={e => updateField('description', e.target.value)}
                placeholder="Tell viewers what your channel is about…"
                maxLength={2000}
                rows={4}
              />
              {fieldErrors.description && (
                <em className="settings-field-error">{fieldErrors.description}</em>
              )}
            </label>
          </div>

          <div className="settings-section-block">
            <div className="settings-block-title">
              <ImageIcon size={16} />
              <h2>Artwork URLs</h2>
            </div>

            <div className="settings-two-col">
              <label className="field-label">
                <span>AVATAR URL (OPTIONAL)</span>
                <input
                  type="text"
                  value={form.avatarUrl}
                  onChange={e => updateField('avatarUrl', e.target.value)}
                  placeholder="https://... or /uploads/avatars/..."
                />
                {fieldErrors.avatarUrl && (
                  <em className="settings-field-error">{fieldErrors.avatarUrl}</em>
                )}
              </label>

              <label className="field-label">
                <span>BANNER URL (OPTIONAL)</span>
                <input
                  type="text"
                  value={form.bannerUrl}
                  onChange={e => updateField('bannerUrl', e.target.value)}
                  placeholder="https://..."
                />
                {fieldErrors.bannerUrl && (
                  <em className="settings-field-error">{fieldErrors.bannerUrl}</em>
                )}
              </label>
            </div>
          </div>

          <div className="settings-section-block">
            <div className="settings-block-head">
              <div className="settings-block-title">
                <Link2 size={16} />
                <h2>External Links ({form.links.length}/{MAX_LINKS})</h2>
              </div>
              {form.links.length < MAX_LINKS && (
                <button
                  type="button"
                  className="outline-button settings-add-link-btn"
                  onClick={addLinkRow}
                >
                  <Plus size={14} /> Add link
                </button>
              )}
            </div>

            {form.links.length === 0 ? (
              <p className="settings-muted-note">
                Add up to 3 external links (website, social profile, or portfolio) to show on your channel page.
              </p>
            ) : (
              <div className="settings-links-list">
                {form.links.map((item, idx) => (
                  <div className="settings-link-row" key={idx}>
                    <input
                      type="text"
                      value={item.label}
                      onChange={e => handleLinkChange(idx, 'label', e.target.value)}
                      placeholder="Label (e.g. Website)"
                      maxLength={40}
                      aria-label={`Link ${idx + 1} label`}
                    />
                    <input
                      type="url"
                      value={item.url}
                      onChange={e => handleLinkChange(idx, 'url', e.target.value)}
                      placeholder="https://example.com"
                      aria-label={`Link ${idx + 1} URL`}
                    />
                    <button
                      type="button"
                      className="settings-remove-link-btn"
                      onClick={() => removeLinkRow(idx)}
                      aria-label={`Remove link ${idx + 1}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {fieldErrors.links && (
              <em className="settings-field-error">{fieldErrors.links}</em>
            )}
          </div>

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          {success && (
            <div className="settings-success" role="status">
              <CheckCircle2 size={16} />
              <span>{success}</span>
              {channelRouteId && (
                <Link to={`/channel/${channelRouteId}`} className="settings-success-link">
                  View public channel <ExternalLink size={13} />
                </Link>
              )}
            </div>
          )}

          <div className="settings-submit-row">
            <button
              type="submit"
              className="primary-button"
              disabled={saving || uploadingAvatar || !channel?.id}
            >
              <Save size={15} />
              <span>{saving ? 'Saving changes…' : 'Save changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
