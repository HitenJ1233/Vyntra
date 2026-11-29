# Domain API Contract — Uploads, Transcoding & Media Delivery (Owner: Member B)

## Shared Conventions
- Uses Member A's `protect` auth middleware (`req.user`) and standardized error envelope (`{ message, error: { code, message, details }, timestamp }`).
- Member B exports `uploadRoutes` (`server/src/routes/uploadRoutes.js`) for Member A to mount at `/api/uploads` in `server/src/server.js`.

## Multipart S3 Upload Lifecycle
- `POST /api/uploads/init` (Bearer)
  - Body: `{ fileName, contentType, sizeBytes, title, description?, category?, tags? }`
  - Response `201`:
    ```json
    {
      "uploadId": "upl_...",
      "videoId": "67...",
      "storageKey": "raw/67.../source.mp4",
      "partSizeBytes": 10485760,
      "totalParts": 10
    }
    ```
- `POST /api/uploads/:uploadId/parts/sign` (Bearer, owner)
  - Body: `{ partNumbers: [1, 2, 3] }`
  - Response `200`: `{ parts: [{ partNumber: 1, url: "https://..." }] }`
- `POST /api/uploads/:uploadId/complete` (Bearer, owner)
  - Body: `{ parts: [{ partNumber: 1, etag: "\"...\"" }] }`
  - Response `202`: `{ message: "Upload completed. Transcoding queued.", video, jobId }`
- `DELETE /api/uploads/:uploadId` (Bearer, owner)
  - Aborts multipart upload in S3 and cleans up pending session.
  - Response `200`: `{ message: "Upload aborted.", uploadId }`

## Processing Status & Retry
- `GET /api/videos/:videoId/status`
  - Response `200`:
    ```json
    {
      "videoId": "67...",
      "status": "queued | processing | ready | failed",
      "stage": "queued | probing | transcoding_360p | transcoding_480p | transcoding_720p | packaging | uploading | ready | failed",
      "progress": 65,
      "error": "",
      "video": {
        "_id": "67...",
        "title": "...",
        "videoUrl": "https://cdn.example.com/hls/67.../master.m3u8",
        "thumbnailUrl": "https://cdn.example.com/hls/67.../thumbnail.jpg",
        "durationSec": 124,
        "renditions": [{ "name": "360p", "width": 640, "height": 360, "bandwidth": 800000 }]
      }
    }
    ```
- `POST /api/videos/:videoId/retry` (Bearer, owner, when `status === "failed"`)
  - Response `202`: `{ message: "Transcode job re-queued.", status: "queued", jobId }`
