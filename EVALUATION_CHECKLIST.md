# Vyntra evaluation checklist — Project 16

## Working in this demo build
- [x] React/Vite UI with home, search, categories, trending/popular, watch, auth, upload, subscriptions, Creator Studio
- [x] JWT auth and bcrypt password hashing
- [x] Upload original video via multipart upload (single request; max 500 MB)
- [x] API marks new upload as `processing`
- [x] In-process sequential processing queue (prevents concurrent FFmpeg jobs from overwhelming this demo)
- [x] FFmpeg generates HLS 360p / 480p / 720p playlists and segments, master playlist, thumbnail
- [x] `GET /api/videos/:id/status` status endpoint
- [x] Upload screen and Studio poll processing status
- [x] HLS.js player, likes, comments, views, subscriptions

## Not complete relative to the assignment sheet
- [ ] Chunked/resumable uploads; currently a single multipart request
- [ ] BullMQ + Redis durable job queue and real progress events
- [ ] S3 multipart direct upload / CloudFront CDN / origin protection
- [ ] Redis deduplicated and batched view counting
- [ ] Full recommendations/trending aggregation
- [ ] Playlists, watch later, watch history, nested comment UI
- [ ] Playback speed, captions, PiP, keyboard shortcuts
- [ ] Retention chart, audience geography, watch-time analytics
- [ ] Separate API, worker and storage deployment; worker Dockerfile

The project is suitable as a local college demonstration of the core upload-to-HLS-stream path, but do not present the unchecked items as implemented.
