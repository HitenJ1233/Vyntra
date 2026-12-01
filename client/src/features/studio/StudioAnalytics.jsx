import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Calendar,
  Clock,
  Eye,
  Globe,
  Info,
  TrendingUp
} from 'lucide-react';
import api from '../../lib/api';
import './studio.css';

const RANGE_PRESETS = [
  { key: '7d', label: '7d' },
  { key: '30d', label: '30d' },
  { key: '90d', label: '90d' },
  { key: 'custom', label: 'Custom' }
];

const DEFAULT_RETENTION = [
  { bucket: '0-25%', viewerPercent: 0 },
  { bucket: '25-50%', viewerPercent: 0 },
  { bucket: '50-75%', viewerPercent: 0 },
  { bucket: '75-100%', viewerPercent: 0 }
];

let regionDisplayNames = null;
try {
  regionDisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });
} catch {
  regionDisplayNames = null;
}

function toDateInputValue(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function defaultCustomDates() {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - 29);
  return {
    from: toDateInputValue(start),
    to: toDateInputValue(end)
  };
}

function formatWatchTime(rawSeconds = 0) {
  const total = Math.max(0, Math.round(Number(rawSeconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${secs}s`;
}

function formatCount(value = 0) {
  return new Intl.NumberFormat('en').format(Math.max(0, Math.round(Number(value) || 0)));
}

function formatPercent(value = 0) {
  const clamped = Math.min(100, Math.max(0, Number(value) || 0));
  return `${clamped.toFixed(1)}%`;
}

function formatShortDate(rawDate) {
  if (!rawDate) return '';
  const parsed = new Date(`${rawDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return String(rawDate);
  return parsed.toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

function formatCountry(code) {
  if (!code) return 'Unknown';
  const upper = String(code).trim().toUpperCase();
  if (upper === 'UNKNOWN' || upper === 'ZZ') return 'Unknown';
  if (regionDisplayNames && /^[A-Z]{2}$/.test(upper)) {
    try {
      const label = regionDisplayNames.of(upper);
      if (label && label !== upper) return `${label} (${upper})`;
    } catch {
      // fall through
    }
  }
  return code;
}

function extractErrorMessage(err, fallback) {
  return err?.response?.data?.error?.message || err?.response?.data?.message || fallback;
}

export default function StudioAnalytics() {
  const gradientId = useId();
  const initialCustom = useMemo(() => defaultCustomDates(), []);

  const [range, setRange] = useState('30d');
  const [customFrom, setCustomFrom] = useState(initialCustom.from);
  const [customTo, setCustomTo] = useState(initialCustom.to);
  const [chartMetric, setChartMetric] = useState('views');
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [error, setError] = useState('');

  const customRangeInvalid =
    range === 'custom' && (!customFrom || !customTo || customFrom > customTo);

  const fetchAnalytics = useCallback(async () => {
    if (range === 'custom' && (!customFrom || !customTo || customFrom > customTo)) {
      return;
    }

    setLoading(true);
    setError('');
    setUnavailable(false);
    setHoveredIdx(null);

    try {
      const params = { range };
      if (range === 'custom') {
        params.from = customFrom;
        params.to = customTo;
      }
      const { data } = await api.get('/studio/analytics', { params });
      setAnalytics(data);
    } catch (err) {
      if (err?.response?.status === 404) {
        setUnavailable(true);
        setAnalytics(null);
      } else {
        setError(extractErrorMessage(err, 'Could not load studio analytics.'));
      }
    } finally {
      setLoading(false);
    }
  }, [range, customFrom, customTo]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const handlePresetClick = preset => {
    if (preset === 'custom' && (!customFrom || !customTo)) {
      const defaults = defaultCustomDates();
      setCustomFrom(defaults.from);
      setCustomTo(defaults.to);
    }
    setRange(preset);
  };

  if (unavailable) {
    return (
      <section className="studio-analytics" aria-label="Creator analytics">
        <div className="analytics-notice" role="status">
          <span className="analytics-notice-icon">
            <Info size={18} />
          </span>
          <div>
            <strong>Analytics endpoint pending</strong>
            <p>
              Detailed watch-time &amp; retention analytics will activate once the analytics API is connected.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const summary = analytics?.summary || {};
  const timeseries = Array.isArray(analytics?.timeseries) ? analytics.timeseries : [];
  const retention =
    Array.isArray(analytics?.retention) && analytics.retention.length > 0
      ? analytics.retention
      : DEFAULT_RETENTION;
  const geography = Array.isArray(analytics?.geography) ? analytics.geography : [];
  const topVideos = Array.isArray(analytics?.topVideos) ? analytics.topVideos : [];

  const hasActivity =
    (Number(summary.views) || 0) > 0 ||
    (Number(summary.watchTimeSeconds) || 0) > 0 ||
    topVideos.length > 0 ||
    timeseries.some(
      pt => (Number(pt?.views) || 0) > 0 || (Number(pt?.watchTimeSeconds) || 0) > 0
    );

  const metricKey = chartMetric === 'watchTimeSeconds' ? 'watchTimeSeconds' : 'views';
  const maxBarValue = Math.max(
    1,
    ...timeseries.map(pt => Math.max(0, Number(pt?.[metricKey]) || 0))
  );

  const activePoint =
    hoveredIdx !== null && timeseries[hoveredIdx]
      ? timeseries[hoveredIdx]
      : timeseries[timeseries.length - 1] || null;

  const svgWidth = 680;
  const svgHeight = 210;
  const padX = 12;
  const padTop = 16;
  const padBottom = 10;
  const plotW = svgWidth - padX * 2;
  const plotH = svgHeight - padTop - padBottom;
  const slotW = plotW / Math.max(1, timeseries.length);
  const barW = Math.max(3, Math.min(28, slotW * 0.65));

  return (
    <section className="studio-analytics" aria-label="Creator analytics">
      <div className="analytics-toolbar">
        <div className="analytics-toolbar-title">
          <div className="eyebrow muted">
            <BarChart3 size={13} /> AUDIENCE ANALYTICS
          </div>
          <h2>Watch time &amp; retention</h2>
        </div>

        <div className="analytics-toolbar-controls">
          <div className="analytics-range-pills" role="group" aria-label="Date range">
            {RANGE_PRESETS.map(preset => (
              <button
                key={preset.key}
                type="button"
                className={`analytics-range-btn${range === preset.key ? ' is-active' : ''}`}
                onClick={() => handlePresetClick(preset.key)}
              >
                {preset.key === 'custom' && <Calendar size={12} />}
                <span>{preset.label}</span>
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="analytics-custom-dates">
              <label>
                <span>From</span>
                <input
                  type="date"
                  value={customFrom}
                  max={customTo || undefined}
                  onChange={e => setCustomFrom(e.target.value)}
                />
              </label>
              <label>
                <span>To</span>
                <input
                  type="date"
                  value={customTo}
                  min={customFrom || undefined}
                  onChange={e => setCustomTo(e.target.value)}
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {customRangeInvalid && (
        <div className="analytics-notice is-warning" role="alert">
          <span className="analytics-notice-icon">
            <AlertCircle size={17} />
          </span>
          <div>
            <strong>Invalid custom date range</strong>
            <p>Select both a start date and end date where the start date is not after the end date.</p>
          </div>
        </div>
      )}

      {loading ? (
        <div className="analytics-loading">
          <div className="analytics-kpi-grid" aria-hidden="true">
            {[0, 1, 2, 3].map(idx => (
              <div key={idx} className="analytics-kpi-skeleton" />
            ))}
          </div>
          <div className="analytics-loading-bar">
            <div className="loader" />
            <span>Loading watch-time &amp; retention analytics…</span>
          </div>
        </div>
      ) : error ? (
        <div className="analytics-notice is-error" role="alert">
          <span className="analytics-notice-icon">
            <AlertCircle size={18} />
          </span>
          <div className="analytics-notice-body">
            <strong>Could not load analytics</strong>
            <p>{error}</p>
          </div>
          <button type="button" className="outline-button" onClick={fetchAnalytics}>
            Retry
          </button>
        </div>
      ) : !analytics || !hasActivity ? (
        <div className="analytics-empty-range">
          <div className="empty-icon">
            <BarChart3 size={22} />
          </div>
          <h3>No analytics activity for this range</h3>
          <p>
            No views or watch events were recorded during the selected window. Try switching to a wider date range.
          </p>
          <div className="analytics-empty-actions">
            {range !== '30d' && (
              <button
                type="button"
                className="outline-button"
                onClick={() => handlePresetClick('30d')}
              >
                View last 30 days
              </button>
            )}
            {range !== '90d' && (
              <button
                type="button"
                className="primary-button"
                onClick={() => handlePresetClick('90d')}
              >
                View last 90 days
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="analytics-kpi-grid">
            <article className="analytics-kpi-card">
              <span>
                <Eye size={14} /> PERIOD VIEWS
              </span>
              <strong>{formatCount(summary.views)}</strong>
              <small>
                {typeof summary.likes === 'number'
                  ? `${formatCount(summary.likes)} likes in range`
                  : 'Total plays in period'}
              </small>
            </article>

            <article className="analytics-kpi-card">
              <span>
                <Clock size={14} /> TOTAL WATCH TIME
              </span>
              <strong>{formatWatchTime(summary.watchTimeSeconds)}</strong>
              <small>
                {typeof summary.subscribersGained === 'number'
                  ? `+${formatCount(summary.subscribersGained)} subscribers gained`
                  : 'Cumulative viewer time'}
              </small>
            </article>

            <article className="analytics-kpi-card">
              <span>
                <Activity size={14} /> AVG WATCH DURATION
              </span>
              <strong>{formatWatchTime(summary.avgWatchDurationSeconds)}</strong>
              <small>Average session length</small>
            </article>

            <article className="analytics-kpi-card">
              <span>
                <TrendingUp size={14} /> AVG RETENTION
              </span>
              <strong>{formatPercent(summary.avgRetentionPercent)}</strong>
              <small>Average completion rate</small>
            </article>
          </div>

          <div className="analytics-visual-grid">
            <div className="analytics-chart-card">
              <div className="analytics-card-head">
                <div>
                  <h3>Daily performance</h3>
                  {activePoint ? (
                    <p className="analytics-chart-readout">
                      <span>{formatShortDate(activePoint.date)}</span>
                      <span>·</span>
                      <strong>{formatCount(activePoint.views)} views</strong>
                      <span>·</span>
                      <strong>{formatWatchTime(activePoint.watchTimeSeconds)}</strong>
                    </p>
                  ) : (
                    <p className="analytics-chart-readout">Views and watch time by date</p>
                  )}
                </div>

                <div className="analytics-metric-toggle" role="group" aria-label="Chart metric">
                  <button
                    type="button"
                    className={chartMetric === 'views' ? 'is-active' : ''}
                    onClick={() => setChartMetric('views')}
                  >
                    Views
                  </button>
                  <button
                    type="button"
                    className={chartMetric === 'watchTimeSeconds' ? 'is-active' : ''}
                    onClick={() => setChartMetric('watchTimeSeconds')}
                  >
                    Watch time
                  </button>
                </div>
              </div>

              {timeseries.length === 0 ? (
                <div className="analytics-card-empty">No daily series points for this range.</div>
              ) : (
                <>
                  <div className="analytics-svg-wrap">
                    <svg
                      viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                      role="img"
                      aria-label="Timeseries performance bar chart"
                    >
                      <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#ff333d" />
                          <stop offset="100%" stopColor="#990008" />
                        </linearGradient>
                      </defs>

                      {[0, 0.5, 1].map(ratio => {
                        const y = padTop + plotH * (1 - ratio);
                        return (
                          <line
                            key={ratio}
                            x1={padX}
                            x2={svgWidth - padX}
                            y1={y}
                            y2={y}
                            className="analytics-grid-line"
                          />
                        );
                      })}

                      {timeseries.map((point, idx) => {
                        const rawVal = Math.max(0, Number(point?.[metricKey]) || 0);
                        const barH = rawVal > 0 ? Math.max(4, (rawVal / maxBarValue) * plotH) : 2;
                        const x = padX + idx * slotW + (slotW - barW) / 2;
                        const y = padTop + plotH - barH;
                        const isHovered = hoveredIdx === idx;

                        return (
                          <g
                            key={point.date || idx}
                            onMouseEnter={() => setHoveredIdx(idx)}
                            onMouseLeave={() => setHoveredIdx(null)}
                          >
                            <rect
                              x={padX + idx * slotW}
                              y={padTop}
                              width={slotW}
                              height={plotH}
                              fill="transparent"
                            />
                            <rect
                              x={x}
                              y={y}
                              width={barW}
                              height={barH}
                              rx={Math.min(4, barW / 2)}
                              fill={`url(#${gradientId})`}
                              opacity={
                                hoveredIdx === null
                                  ? rawVal > 0
                                    ? 0.9
                                    : 0.25
                                  : isHovered
                                    ? 1
                                    : 0.45
                              }
                            >
                              <title>
                                {`${point.date}: ${formatCount(point.views)} views, ${formatWatchTime(point.watchTimeSeconds)}`}
                              </title>
                            </rect>
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  <div className="analytics-axis-labels">
                    <span>{formatShortDate(timeseries[0]?.date)}</span>
                    {timeseries.length >= 5 && (
                      <span>
                        {formatShortDate(timeseries[Math.floor(timeseries.length / 2)]?.date)}
                      </span>
                    )}
                    {timeseries.length > 1 && (
                      <span>{formatShortDate(timeseries[timeseries.length - 1]?.date)}</span>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="retention-bars">
              <div className="analytics-card-head">
                <div>
                  <h3>Audience retention</h3>
                  <p className="analytics-chart-readout">Share of viewers reaching each quartile</p>
                </div>
              </div>

              <div className="retention-bars-list">
                {retention.map(item => {
                  const pct = Math.min(100, Math.max(0, Number(item?.viewerPercent) || 0));
                  return (
                    <div className="retention-bar-row" key={item.bucket}>
                      <div className="retention-bar-meta">
                        <span>{item.bucket}</span>
                        <strong>{pct.toFixed(1)}%</strong>
                      </div>
                      <div className="retention-bar-track">
                        <div
                          className="retention-bar-fill"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="analytics-tables-grid">
            <div className="analytics-table-wrap">
              <div className="analytics-table-head">
                <h3>
                  <Globe size={15} /> Audience geography
                </h3>
              </div>
              {geography.length === 0 ? (
                <div className="analytics-card-empty">
                  No geographic breakdown for this range.
                </div>
              ) : (
                <div className="analytics-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Country</th>
                        <th>Views</th>
                        <th>Watch time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {geography.map((row, idx) => (
                        <tr key={`${row.country}-${idx}`}>
                          <td>{formatCountry(row.country)}</td>
                          <td>{formatCount(row.views)}</td>
                          <td>{formatWatchTime(row.watchTimeSeconds)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="analytics-table-wrap">
              <div className="analytics-table-head">
                <h3>
                  <TrendingUp size={15} /> Top performing videos
                </h3>
              </div>
              {topVideos.length === 0 ? (
                <div className="analytics-card-empty">
                  No video performance data for this range.
                </div>
              ) : (
                <div className="analytics-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Video</th>
                        <th>Views</th>
                        <th>Watch time</th>
                        <th>Avg retention</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topVideos.map((video, idx) => (
                        <tr key={video.videoId || idx}>
                          <td className="analytics-video-title-cell">
                            {video.videoId ? (
                              <Link to={`/watch/${video.videoId}`}>
                                {video.title || 'Untitled video'}
                              </Link>
                            ) : (
                              <span>{video.title || 'Untitled video'}</span>
                            )}
                          </td>
                          <td>{formatCount(video.views)}</td>
                          <td>{formatWatchTime(video.watchTimeSeconds)}</td>
                          <td>{formatPercent(video.avgRetentionPercent)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
