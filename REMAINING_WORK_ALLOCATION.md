# PROJECT 16 — Vyntra Video Streaming Platform
## Remaining Work Allocation & Conflict-Free Integration Plan

> **Repository Baseline Audited:** `origin/main` at commit `b187e75` (*"Integrated ffmpeg used for videos quality change"*).  
> **Already-Completed Work Removed:** All features verified as implemented in the current codebase have been removed from the task lists below so this document covers **only the remaining work**.

### Baseline Summary (Verified Implemented & Excluded)
The following core local-demo capabilities are already built in the repository and excluded from remaining task allocations:
- **Foundation & Auth:** Express server setup, CORS, rate limiting, MongoDB/embedded fallback connection, `/api/health`, `User` model, registration/login (`bcryptjs` + JWT), `protect` middleware, and frontend `AuthContext`, `Auth.jsx`, and Axios 401 session-expiry handling.
- **Upload & Local FFmpeg Core:** Multer single-request upload (`POST /api/videos/upload`), basic `Video` schema, `GET /api/videos/:id/status`, `DELETE /api/videos/:id`, `Upload.jsx` dropzone & metadata form, basic polling, and `server/src/services/transcoder.js` (FFmpeg 360p/480p/720p HLS + `master.m3u8` + `thumbnail.jpg` via an in-process queue).
- **Viewer & Basic Studio UI:** `Layout.jsx` shell/drawer, `Home.jsx` spotlight carousel, category chips, search, latest/popular sort, `/trending`, `Subscriptions.jsx`, `Studio.jsx` overview stats/list, and `Watch.jsx` (`hls.js` adaptive playback, quality selector, playback speed selector, flat comments, basic likes, basic subscribe toggle).

---

## 1. Remaining Work Allocation at a Glance (~68 Hours Remaining)

| Member | Remaining Ownership Area | Remaining Phase 1 | Remaining Phase 2 | Remaining Total |
| :--- | :--- | :--- | :--- | :--- |
| **Member A** | Env/Redis foundation, `Channel` & `Subscription` APIs, Channel/Bell/Studio Analytics UI, Auth/API Tests & Core Deployment | Backend — 11 h | Frontend & Ops — 11 h | **22 h** |
| **Member B** | S3 Multipart Upload, BullMQ + Redis Queue, Standalone FFmpeg Worker, CloudFront Signed Delivery & Uploader UI | Backend — 16 h | Frontend — 7 h | **23 h** |
| **Member C** | Player Upgrades (Captions/PiP/Resume/Shortcuts), Replies, Playlists/History UI & Catalog, Redis View Buffering, Watch Events & Analytics APIs | Frontend — 11 h | Backend — 12 h | **23 h** |
| **TOTAL** | **Three independent feature ownership lanes** | **38 h** | **30 h** | **68 h** |

---

## 2. Phase Order & Dependency Rationale

- **Member A — Backend & Shared Config First:** Shared environment validation, Redis client setup, `Channel` / `Subscription` contracts, and standardized error responses unlock clean integration for Member B (BullMQ Redis) and Member C (Redis view buffering & channel videos).
- **Member B — Backend Upload/Worker Pipeline First:** The frontend S3 multipart uploader and granular progress/retry UI depend on the exact `init`, `parts/sign`, `complete`, `abort`, and enhanced `status` JSON contracts.
- **Member C — Frontend Player & Library UI First:** Captions, PiP, keyboard shortcuts, nested reply UI, and playlist/history screens can be built against agreed JSON contracts while Member C completes the matching backend APIs, Redis buffering, and Studio analytics aggregation.

---

## 3. Working Rules & Core Scope Assumptions

- **Strict File Isolation:** Because the current codebase uses JavaScript (ESM) with shared `server.js`, `App.jsx`, `Layout.jsx`, `styles.css`, and `videoController.js`, **new features must be placed in domain-specific files** (see Section 7).
- **Feature-Scoped Stylesheets:** Do **not** add new feature CSS to `client/src/styles.css`. Each member puts styles in their own feature CSS file (`channels.css`, `studio.css`, `uploads.css`, `player.css`, `library.css`).
- **Contract-First JSON:** Publish agreed request/response shapes under `docs/contracts/` before cross-member integration.
- **Core Scope Exclusions (Unchanged):** Live RTMP, automatic speech-to-text captions, ML recommendations, Kubernetes/ECS orchestration, and push/email notifications remain out of scope. The player supports creator/supplied WebVTT captions, trending uses rule-based scoring, and audience geography is coarse/aggregated only when reliable header/IP data exists.

---

## 4. Member A — Identity, Channels, Subscriptions, Studio Analytics UI & Core Deployment

**Remaining Total: 22 Hours** (Phase 1 Backend: 11 h -> Phase 2 Frontend & Deployment: 11 h)

### Phase 1 — Backend (11 hours)
| Remaining Task / Deliverable | Hours |
| :--- | :---: |
| **Shared Env, Redis & Error Envelope:** Add startup env validation (`server/src/config/env.js`, removing hardcoded JWT secret fallback), shared Redis client (`server/src/config/redis.js`), standardized JSON error envelope in `errors.js`, and modular route mounting in `server.js` | 2 |
| **Channel Model & Profile APIs:** Create `Channel` model (`Channel.js`), `GET/PATCH /api/users/me`, and `GET/PATCH /api/channels/:channelId` (bio/handle/avatar metadata + channel ownership enforcement) | 3 |
| **Subscription Domain Upgrade:** Replace `User.subscribedTo` array usage with dedicated `Subscription` model (compound unique index `{ subscriber, channel }`), `POST/DELETE /api/subscriptions/:channelId`, atomic `subscriberCount` consistency, and `PATCH /api/subscriptions/:channelId/notifications` (bell preference) | 3 |
| **Validation, Auth Tests & Contract Docs:** Request validation middleware, automated tests for auth/channel/subscription ownership & duplicate rules, domain API contract docs (`docs/contracts/`), and production API `Dockerfile` / `.env.example` updates | 3 |
| **PHASE 1 REMAINING TOTAL** | **11** |

### Phase 2 — Frontend & Core Deployment (11 hours)
| Remaining Task / Deliverable | Hours |
| :--- | :---: |
| **Route Guards & Nav Integration:** Add `<ProtectedRoute>` wrapper, integrate new member routes (`/channel/:channelId`, `/settings`, `/playlists`, `/history`) in `App.jsx` and `Layout.jsx` without blocking parallel work | 2 |
| **Channel Profile & Edit Experience:** Public `/channel/:channelId` page (banner, avatar, bio, subscriber count, channel videos slot) and `/settings` channel/profile editor with avatar update | 4 |
| **Subscribe & Notification-Bell Component:** Build reusable `<SubscribeControl>` with notification-bell preference dropdown (`All` / `Personalized` / `None`), optimistic updates, loading state, and error rollback | 2 |
| **Creator Studio Analytics Dashboard UI:** Build analytics panel inside Studio consuming Member C's `GET /api/studio/analytics` (watch time, views over time, retention summary chart, coarse geography table, date-range picker with empty-state handling) | 3 |
| **PHASE 2 REMAINING TOTAL** | **11** |

---

## 5. Member B — S3 Multipart Upload, BullMQ Worker, CloudFront & Uploader UI

**Remaining Total: 23 Hours** (Phase 1 Backend: 16 h -> Phase 2 Frontend: 7 h)

### Phase 1 — Backend & Media Infra (16 hours)
| Remaining Task / Deliverable | Hours |
| :--- | :---: |
| **UploadSession & Video Schema Upgrade:** Create `UploadSession` model and extend `Video.js` with `durationSec`, `storageKey`, `hlsMasterUrl`, `renditions` metadata, `processingProgress` (`0–100`), and `processingStage` | 2 |
| **S3 Multipart Upload APIs:** Implement `POST /api/uploads/init`, `POST /api/uploads/:uploadId/parts/sign`, `POST /api/uploads/:uploadId/complete` (ordered part numbers/ETags verification), and `DELETE /api/uploads/:uploadId` (abort S3 multipart upload) | 4 |
| **BullMQ/Redis Queue & Status/Retry APIs:** Replace in-process `queueTail` with durable BullMQ + Redis queue (`transcodeQueue.js`), bounded concurrency, idempotent job IDs, exponential retry/backoff, enriched `GET /api/videos/:videoId/status` (`stage`, `progress`, safe failure message), and `POST /api/videos/:videoId/retry` | 4 |
| **Standalone FFmpeg + S3 Worker:** Extract processing into `workers/transcodeWorker.js`; add `ffprobe` source inspection (extract `durationSec`, skip unneeded upscaling), pull source from private S3, upload 360p/480p/720p HLS playlists/segments & thumbnail back to S3, temp cleanup | 3 |
| **Private S3, CloudFront OAC, Worker Dockerfile & Tests:** Configure private S3 origin, CloudFront Origin Access Control + cache policy (playlists vs immutable `.ts` segments), signed playback URLs/cookies, structured logs, `server/Dockerfile.worker` (Node + FFmpeg), and upload/transcode pipeline tests | 3 |
| **PHASE 1 REMAINING TOTAL** | **16** |

### Phase 2 — Frontend (7 hours)
| Remaining Task / Deliverable | Hours |
| :--- | :---: |
| **Browser-to-S3 Presigned Multipart Transfer:** Replace single-request Multer upload in `Upload.jsx` with file slicing, `init` + `parts/sign` calls, bounded concurrent direct-to-S3 `PUT`s, aggregate byte progress, part-level retry, and session resume | 4 |
| **Granular Processing-Status & Cancel/Retry UX:** Upgrade status panel (`ProcessingStatusPanel.jsx`) to display granular stages (`queued`, `probing`, `transcoding`, `uploading`, `ready`/`failed`), progress percentage bar, cancel active upload (`DELETE /api/uploads/:uploadId`), and retry failed upload/transcode | 2 |
| **Large-File E2E Smoke Test:** Automated/scripted end-to-end smoke test verifying a **100 MB** video uploads directly to S3, transcodes in BullMQ worker, and plays back via signed CloudFront HLS | 1 |
| **PHASE 2 REMAINING TOTAL** | **7** |

---

## 6. Member C — Viewer Player Upgrades, Engagement, Library & Analytics Backend

**Remaining Total: 23 Hours** (Phase 1 Frontend: 11 h -> Phase 2 Backend: 12 h)

### Phase 1 — Frontend (11 hours)
| Remaining Task / Deliverable | Hours |
| :--- | :---: |
| **Watch Player Enhancements:** Add playback resume position (auto-save & restore), WebVTT `<track>` captions toggle, Picture-in-Picture (PiP) toggle, keyboard shortcuts (`Space`/`K`, `J`/`L`, arrows, `M`, `F`, `C`), dynamic Up Next / related videos sidebar, and watch-event heartbeat dispatch | 5 |
| **Nested Comment Replies UI:** Add `Reply` button, inline reply composer, and collapsible nested reply threads on `Watch.jsx` (using existing `Comment.parent` field) | 2 |
| **Playlists, Watch Later & Watch History UI:** Build `"Save to Playlist"` / `"Watch Later"` popover menu on `VideoCard` & `Watch`, `/playlists`, `/playlists/:playlistId`, and `/history` screens (with item removal, clear history, and resume timestamps) | 3 |
| **Catalog Cursor Pagination & Responsive QA:** Add `"Load More"` / infinite cursor pagination to `Home.jsx`, link creator avatars/names on `VideoCard` & `Watch` to `/channel/:channelId`, and run responsive/loading/empty/error QA across all new viewer screens | 1 |
| **PHASE 1 REMAINING TOTAL** | **11** |

### Phase 2 — Backend (12 hours)
| Remaining Task / Deliverable | Hours |
| :--- | :---: |
| **Catalog API Upgrades:** Add cursor-based pagination (`cursor` / `nextCursor`) to `GET /api/videos`, dedicated `GET /api/channels/:channelId/videos`, related-videos query, and rule-based Trending aggregation (weighted recent views, likes, and recency decay) | 3 |
| **Duplicate-Safe Likes & Nested Comment Validation:** Add dedicated `Like` model with compound unique index (`{ user, video }`) to eliminate array bloat/race duplicates, plus parent-comment existence/same-video validation and `{ video, parent, createdAt }` index | 2 |
| **Playlist, Watch Later & Watch History APIs:** Create `Playlist` model (supporting user playlists + system `Watch Later`) and `WatchHistory` model (`{ user, video, lastPositionSec, watchedAt }` unique index), with full CRUD & resume-position endpoints | 3 |
| **Redis View Deduplication & Batched Persistence:** Create `VideoMetrics` model; replace direct MongoDB `$inc` on `POST /api/videos/:id/view` with Redis user/IP/session deduplication/debounce, Redis counter buffering, and scheduled batch flush into `VideoMetrics` / `Video.viewCount` | 2 |
| **Watch-Event Ingestion & Studio Analytics Aggregation:** Create `WatchEvent` model; implement `POST /api/watch-events` (watch seconds, playback segment, coarse geography when reliable) and `GET /api/studio/analytics` (date-range filter, total watch time, retention summary, coarse geo breakdown, empty-range handling) | 2 |
| **PHASE 2 REMAINING TOTAL** | **12** |

---

## 7. Remaining API, Data Model & Conflict-Free File Ownership

### Remaining API Endpoints to Implement / Upgrade

| Domain / Endpoint Family | Owner | Status & Contract Responsibility |
| :--- | :---: | :--- |
| `GET/PATCH /api/users/me`; `GET/PATCH /api/channels/:channelId` | **A** | **New** — Account & channel profile metadata, avatar metadata, ownership check |
| `POST/DELETE /api/subscriptions/:channelId`; `PATCH /api/subscriptions/:channelId/notifications` | **A** | **New** — Replaces `/api/auth/subscribe/:channelId` with unique `Subscription` doc & bell prefs |
| `POST /api/uploads/init`; `POST /api/uploads/:uploadId/parts/sign`; `POST /api/uploads/:uploadId/complete`; `DELETE /api/uploads/:uploadId` | **B** | **New** — Direct-to-S3 multipart lifecycle (`uploadId`, `videoId`, `storageKey`, part ETags) |
| `GET /api/videos/:videoId/status`; `POST /api/videos/:videoId/retry` | **B** | **Upgrade/New** — Adds granular `progress` (0–100), `stage`, safe failure reason, and job retry |
| `GET /api/videos` (cursor + trending); `GET /api/channels/:channelId/videos` | **C** | **Upgrade/New** — Cursor pagination (`nextCursor`), rule-based trending, channel video list |
| `POST/DELETE /api/videos/:videoId/like`; `GET/POST /api/videos/:videoId/comments` (nested) | **C** | **Upgrade** — Backed by unique `Like` collection & validated nested `parent` replies |
| `/api/playlists/**` (incl. Watch Later) & `/api/history/**` | **C** | **New** — Personal library CRUD, Watch Later toggle, watch history & resume timestamp |
| `POST /api/videos/:videoId/view`; `POST /api/watch-events`; `GET /api/studio/analytics` | **C** | **Upgrade/New** — Redis deduplicated view buffering, watch-event ingestion, Studio analytics |

### Remaining Data Models to Create / Extend

| Model / Collection | Owner | Status & Boundary |
| :--- | :---: | :--- |
| `Channel`, `Subscription` | **A** | **New** — Channel profile/stats, unique `{ subscriber, channel }` index & notification preference |
| `UploadSession` | **B** | **New** — Multipart `s3UploadId`, `storageKey`, status, part tracking, expiry |
| `Video` (extensions only) | **B** | **Extend** — Add `durationSec`, `storageKey`, `hlsMasterUrl`, `renditions[]`, `processingProgress`, `processingStage` |
| `Like`, `Playlist`, `WatchHistory` | **C** | **New** — Unique likes, user/Watch-Later playlists, resume-position watch history |
| `WatchEvent`, `VideoMetrics` | **C** | **New** — Raw watch-event telemetry and batched/aggregated video metrics |

### Conflict-Free Folder & File Map (Actual Vyntra JavaScript Repo)

| Repository Path | Owner | Conflict-Prevention Rule |
| :--- | :---: | :--- |
| `server/src/config/env.js`, `server/src/config/redis.js`, `server/src/middleware/validate.js` | **A** | Shared env, Redis client, and validation helpers |
| `server/src/server.js`, `server/src/middleware/errors.js` | **A** | **Single merge owner**; B and C export standalone router modules for A to mount |
| `server/src/models/Channel.js`, `Subscription.js`, `controllers/channelController.js`, `subscriptionController.js`, `routes/channelRoutes.js`, `subscriptionRoutes.js`, `userRoutes.js` | **A** | Isolated identity/channel/subscription domain |
| `client/src/App.jsx`, `client/src/components/Layout.jsx`, `client/src/components/ProtectedRoute.jsx` | **A** | **Single shell owner**; B and C supply lazy/page components and sidebar items via props/config |
| `client/src/pages/Channel.jsx`, `AccountSettings.jsx`, `client/src/components/SubscribeControl.jsx`, `client/src/features/studio/**` | **A** | Channel pages, subscribe/bell UI, Studio analytics dashboard (`Studio.jsx` + `studio.css`) |
| `server/Dockerfile`, `client/Dockerfile`, `docker-compose.yml`, `docs/contracts/**` | **A** | Shared deployment orchestration and domain contract registry |
| `server/src/models/UploadSession.js`, `Video.js`, `services/s3.js`, `cloudfront.js`, `transcodeQueue.js`, `transcoder.js`, `utils/logger.js` | **B** | Media storage keys, S3/CloudFront signing, BullMQ queue, `ffprobe`/FFmpeg helpers |
| `server/src/controllers/uploadController.js`, `routes/uploadRoutes.js`, `workers/transcodeWorker.js`, `server/Dockerfile.worker` | **B** | Isolated upload routes & standalone transcoding worker |
| `client/src/features/uploads/**`, `client/src/pages/Upload.jsx` | **B** | Chunked S3 uploader, `<ProcessingStatusPanel>`, `uploads.css` |
| `server/src/models/Like.js`, `Playlist.js`, `WatchHistory.js`, `WatchEvent.js`, `VideoMetrics.js` | **C** | Isolated engagement, library, and analytics schemas |
| `server/src/controllers/catalogController.js`, `engagementController.js`, `libraryController.js`, `analyticsController.js` + matching `routes/*.js` + `workers/metricsFlushJob.js` | **C** | Do **not** mix into B's `uploadRoutes.js`; C owns catalog/engagement/library/analytics routes & Redis flush worker |
| `client/src/features/player/**`, `engagement/**`, `library/**`, `pages/Playlists.jsx`, `PlaylistDetail.jsx`, `History.jsx`, `Watch.jsx`, `Home.jsx` | **C** | Player controls (captions, PiP, resume, shortcuts), nested replies, library pages, pagination (`player.css`, `library.css`) |

> **Critical Git Rule:** Never edit `server/src/controllers/videoController.js` concurrently between B and C. Member B moves upload/status/retry endpoints to `uploadController.js`/`uploadRoutes.js` and keeps `Video.js` ownership; Member C moves new catalog/engagement/analytics endpoints into `catalogController.js` / `engagementController.js` / `analyticsController.js`.

---

## 8. Remaining Execution Sequence (4-Week Sprint Plan)

| Sprint / Week | Member A | Member B | Member C | Team Sync Checkpoint |
| :---: | :--- | :--- | :--- | :--- |
| **Week 1** | `env.js`, `redis.js`, standardized error envelope, `Channel` & `Subscription` models + APIs, API contracts | `UploadSession` & `Video` schema extensions, S3 multipart `init`/`sign`/`complete`/`abort` APIs | Player upgrades (PiP, WebVTT captions, keyboard shortcuts, resume state), nested replies UI | Freeze JSON contracts (`docs/contracts/`); verify Redis & S3 credentials locally |
| **Week 2** | Auth/Channel/Subscription validation & unit tests, `<ProtectedRoute>`, Channel profile/edit UI | BullMQ queue, standalone `transcodeWorker.js` (`ffprobe` + S3 I/O), enriched status & retry endpoint | Playlists, Watch Later & Watch History UI + `Home.jsx` cursor pagination; `Like`, `Playlist`, `WatchHistory` APIs | Local upload -> BullMQ -> S3 HLS transcode working; Channel & Library screens wired |
| **Week 3** | `<SubscribeControl>` (bell prefs) + Studio Analytics UI (`GET /api/studio/analytics`) | CloudFront OAC + signed HLS playback, frontend chunked S3 uploader + cancel/retry/progress UI | Catalog cursor pagination & rule-based trending, Redis view deduplication/batch flush, `WatchEvent` & `studio/analytics` APIs | Full end-to-end flow: browser -> S3 -> BullMQ -> CloudFront HLS -> Watch events -> Studio Analytics |
| **Week 4** | Dockerfiles/Compose, `.env.example`, API & Frontend deploy checks, regression fixes | Worker deployment (`Dockerfile.worker`), 100 MB upload E2E smoke test, retry/OAC fixes | Production analytics & player QA, responsive layout fixes across new pages | Deploy API, Frontend & Worker as separate units; complete remaining evaluation checklist |

---

## 9. Remaining Definition of Done Checklist

- [ ] A creator can view and edit their channel profile, avatar metadata, and notification-bell subscription preferences backed by unique `Channel` and `Subscription` records.
- [ ] A **100 MB** video uploads directly from the browser to private S3 via presigned multipart transfer with bounded concurrency, progress, cancel, and retry/resume (without passing file bytes through Express).
- [ ] Upload completion enqueues an idempotent BullMQ job on Redis; a standalone FFmpeg worker inspects the source (`ffprobe`), builds HLS renditions + thumbnail in S3, reports granular stage/progress (`0–100%`), and safely retries failed jobs.
- [ ] S3 remains private; HLS master playlists, variant playlists, and `.ts` segments stream through CloudFront Origin Access Control with signed playback authorization.
- [ ] The Watch player supports resume playback position, supplied WebVTT captions, Picture-in-Picture (PiP), keyboard shortcuts, and dynamic Up Next recommendations.
- [ ] Viewers can post nested comment replies, save videos to custom playlists / Watch Later, browse Watch History, and paginate catalog/channel/trending feeds via cursors.
- [ ] View tracking is deduplicated/debounced and buffered in Redis, then flushed in batches to `VideoMetrics` rather than issuing one MongoDB write per page load.
- [ ] `POST /api/watch-events` and `GET /api/studio/analytics` power the Creator Studio analytics dashboard (watch time, retention summaries, coarse geography, empty date-range handling).
- [ ] API, frontend, and transcoding worker run and deploy as separate units (`Dockerfile`s, documented `.env.example`, startup env validation, structured logs, and `/api/health`).
