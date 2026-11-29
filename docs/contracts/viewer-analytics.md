# Domain API Contract — Catalog, Engagement, Library & Studio Analytics (Owner: Member C)

## Shared Conventions
- Uses Member A's `protect` middleware, Redis client (`server/src/config/redis.js`), and standardized error envelope.
- Member C exports modular routers (`catalogRoutes`, `libraryRoutes`, `analyticsRoutes`) for Member A to mount in `server/src/server.js`.

## Catalog Endpoints
- `GET /api/videos?q=&category=&sort=latest|popular|trending&cursor=&limit=12`
  - Response `200`: `{ videos: [...], nextCursor: string | null, total?: number }`
- `GET /api/channels/:channelId/videos?cursor=&limit=12` (consumed by Member A's `Channel.jsx`)
  - Response `200`: `{ videos: [...], nextCursor: string | null }`

## Engagement & Library Endpoints
- `POST /api/videos/:videoId/like` & `DELETE /api/videos/:videoId/like` (Bearer)
  - Response `200`: `{ liked: boolean, likeCount: number }`
- `GET /api/videos/:videoId/comments` -> `{ comments: [{ _id, body, parent, user, createdAt, replies: [...] }] }`
- `POST /api/videos/:videoId/comments` (Bearer) -> `{ comment }`
- `GET/POST /api/playlists`, `GET/PATCH/DELETE /api/playlists/:playlistId`, `POST/DELETE /api/playlists/:playlistId/videos/:videoId` (Bearer)
- `GET /api/history`, `PUT /api/history/:videoId` (`{ lastPositionSec }`), `DELETE /api/history/:videoId`, `DELETE /api/history` (Bearer)

## View Tracking, Watch Events & Studio Analytics
- `POST /api/videos/:videoId/view` -> `{ accepted: true, viewCount }` (Redis deduplicated/buffered)
- `POST /api/watch-events` -> `{ videoId, watchedSeconds, positionSec, durationSec }` -> `202` `{ recorded: true }`
- `GET /api/studio/analytics?range=7d|30d|90d|custom&from=&to=` (Bearer; consumed by Member A's `StudioAnalytics.jsx`)
  - Response `200`:
    ```json
    {
      "range": {
        "preset": "30d",
        "from": "2026-10-30T00:00:00.000Z",
        "to": "2026-11-29T23:59:59.999Z"
      },
      "summary": {
        "views": 0,
        "watchTimeSeconds": 0,
        "avgWatchDurationSeconds": 0,
        "avgRetentionPercent": 0,
        "likes": 0,
        "subscribersGained": 0
      },
      "timeseries": [
        { "date": "2026-11-28", "views": 0, "watchTimeSeconds": 0 }
      ],
      "retention": [
        { "bucket": "0-25%", "viewerPercent": 0 },
        { "bucket": "25-50%", "viewerPercent": 0 },
        { "bucket": "50-75%", "viewerPercent": 0 },
        { "bucket": "75-100%", "viewerPercent": 0 }
      ],
      "geography": [
        { "country": "IN", "views": 0, "watchTimeSeconds": 0 }
      ],
      "topVideos": [
        { "videoId": "67...", "title": "...", "views": 0, "watchTimeSeconds": 0, "avgRetentionPercent": 0 }
      ],
      "timestamp": "2026-11-29T16:00:00.000Z"
    }
    ```
