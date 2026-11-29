# Vyntra — Build & Evaluation Checklist

## Implemented in this project
- [x] React/Vite responsive home feed, category filters, search, latest/popular ordering
- [x] User registration/login, JWT authorization, password hashing
- [x] Protected multipart upload with video MIME check and 500 MB limit
- [x] MongoDB user/video/comment models
- [x] Upload state: processing → ready / failed
- [x] FFmpeg generates 360p, 480p, 720p HLS renditions and master playlist
- [x] FFmpeg thumbnail generation
- [x] HLS playback with hls.js and native-HLS fallback
- [x] Watch page, view count, like, comment, creator subscription
- [x] Subscription feed and Creator Studio stats
- [x] API health endpoint, rate limit, CORS, centralized error handler

## Still future work / production gaps
- [ ] Separate queue/worker (Redis + BullMQ) so transcoding survives API restarts
- [ ] Cloud object storage and CDN; local disk is not durable/scalable
- [ ] Chunked/resumable uploads and upload retry support
- [ ] Better job progress reporting and retry controls
- [ ] Watch history, playlists, moderation/admin tools, monetization
- [ ] Automated backend and browser tests

## Evaluation test checklist
- [ ] API health returns status ok
- [ ] Register/login/logout
- [ ] Upload a short test video and verify it transitions to ready
- [ ] Check generated HLS master and variant playlists/segments
- [ ] Browse/search/filter and play a video
- [ ] Verify views, like toggle, comment, and subscription
- [ ] Verify Creator Studio lists the upload
- [ ] Test upload rejection (non-video / over-size), empty states, and mobile layout

Do not report future-work items as implemented. For the class evaluation, disclose that transcoding is a local background task in the API process, not a cloud/queue-based production pipeline.
