# Vyntra — Stream Beyond

Vyntra is a full-stack video discovery and creator platform. The current project includes a responsive React interface, an Express REST API, MongoDB persistence, user authentication, uploads, FFmpeg transcoding to HLS, adaptive playback, and creator analytics.

## Implemented features

- Home feed with featured videos, categories, search, and latest/popular sorting
- Registration, login, JWT sessions, and password hashing with bcrypt
- Video upload (MP4/MOV/WebM and other browser-recognized video MIME types; 500 MB maximum)
- Upload status tracking: `processing`, `ready`, or `failed`; upload confirmation and Creator Studio poll status
- A simple sequential in-process FIFO limits simultaneous FFmpeg jobs (not durable across restarts)
- FFmpeg transcodes each uploaded video into 360p, 480p, and 720p HLS playlists and segments
- Generates a thumbnail during processing
- HLS adaptive playback through hls.js; native HLS playback is used when supported
- Video watch page, view counter, likes, comments, creator subscription
- Subscription feed and Creator Studio with upload/view/like totals
- REST API validation, rate limiting, CORS, and centralized error handling

## Not implemented (do not claim these in the evaluation)

- Cloud storage/CDN, durable distributed processing queue, upload resume/chunking, or multi-server workers
- Live streaming, paid plans/payment processing, admin moderation dashboard, or download feature
- HLS processing runs through a sequential in-process queue in the API process and uses local disk; jobs are not durable across restarts. This is a college/demo implementation, not production architecture

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React 18, Vite, React Router, Axios, Lucide, CSS |
| API | Node.js, Express, REST, Multer |
| Database | MongoDB, Mongoose; optional local `mongodb-memory-server` fallback |
| Authentication | JWT, bcryptjs, Google Identity Services |
| Video pipeline | FFmpeg, HLS, hls.js |

## Requirements

- Node.js 20+ and npm
- FFmpeg installed and available in your terminal as `ffmpeg`
- MongoDB Atlas (recommended) or the project's local MongoDB-memory fallback

### Install FFmpeg on macOS

```bash
brew install ffmpeg
ffmpeg -version
```

## Run on macOS

Open Terminal in the extracted `vyntra` folder. Use two terminal tabs/windows.

### 1. Set up the backend

```bash
cd server
cp .env.example .env
```

Edit `server/.env` and use a MongoDB Atlas connection string (recommended):

```env
PORT=5001
MONGODB_URI=mongodb+srv://YOUR_USER:YOUR_PASSWORD@YOUR_CLUSTER.mongodb.net/vyntra
JWT_SECRET=replace_this_with_a_long_random_secret
CLIENT_URL=http://localhost:5173
GOOGLE_CLIENT_ID=your-google-oauth-client-id
```

For Google sign-in, create an OAuth 2.0 **Web application** client in Google Cloud Console and add `http://localhost:5173` as an authorized JavaScript origin. Put that client ID in both `server/.env` (`GOOGLE_CLIENT_ID`) and `client/.env` (`VITE_GOOGLE_CLIENT_ID`). With Docker Compose, set `GOOGLE_CLIENT_ID` in the root `.env` file before building. Restart the API and Vite after changing the environment files. The API verifies each Google ID token before creating or linking a Vyntra account; existing accounts with a matching verified email are linked.

If you do not configure a usable MongoDB URI, the server attempts to start a local persistent MongoDB-memory instance. Its first startup may need to download a MongoDB binary. For the evaluation, Atlas is the more predictable option.

Install and start:

```bash
npm install
npm run dev
```

The API should start on `http://localhost:5001`. Check the health endpoint:

`http://localhost:5001/api/health`

### 2. Set up the frontend (second terminal)

```bash
cd client
cp .env.example .env
npm install
npm run dev
```

Open the Vite URL, normally `http://localhost:5173`.

### 3. Seed optional demo data

Only run this on an empty/disposable development database. The seed script deletes existing users, videos, and comments before creating sample records.

From the project root:

```bash
npm run seed
```

Demo accounts:

- `alice@vyntra.io` / `password123`
- `bob@vyntra.io` / `password123`

Seeded sample videos use external sample-video URLs. Use your own small video file for the transcoding demo.

## Evaluation walkthrough (suggested 5–7 minutes)

1. **Home:** explain featured section, category filter, search, and latest/popular sorting.
2. **Authentication:** create an account or sign in with a demo account. Explain JWT and bcrypt.
3. **Upload:** select a small MP4, enter a title/category/tags, and publish. Explain the multipart request and 500 MB validation.
4. **Transcoding:** the API returns `processing`; FFmpeg creates three HLS renditions and a thumbnail. The upload success screen and Creator Studio poll the status endpoint; the video becomes playable once it changes to `ready`. This may take time depending on file length and your Mac.
5. **Watch:** play the generated HLS stream, explain the master playlist selects a rendition based on playback conditions, and demonstrate views, likes, comments, and subscribe.
6. **Creator Studio:** show your uploads and aggregate views/likes.
7. **Subscriptions:** follow a creator and show their videos in the subscription feed.

For a quick test, use a 10–30 second video rather than a large file.

## API endpoints

| Method | Endpoint | Purpose | Auth |
|---|---|---|---|
| GET | `/api/health` | Health check | No |
| POST | `/api/auth/register` | Register | No |
| POST | `/api/auth/login` | Login | No |
| GET | `/api/auth/me` | Current account | Yes |
| GET | `/api/auth/subscriptions` | Followed channels | Yes |
| POST | `/api/auth/subscribe/:channelId` | Follow/unfollow | Yes |
| GET | `/api/videos?q=&category=&sort=` | Browse/search | No |
| GET | `/api/videos/:id` | Video details/status | No |
| GET | `/api/videos/:id/comments` | Comments | No |
| POST | `/api/videos/:id/comments` | Add comment | Yes |
| POST | `/api/videos/:id/like` | Toggle like | Yes |
| POST | `/api/videos/:id/view` | Increment view count | No |
| POST | `/api/videos/upload` | Upload + queue local transcoding | Yes |
| GET | `/api/videos/mine` | Creator uploads | Yes |
| GET | `/api/videos/subscriptions` | Subscription feed | Yes |

## Project folders

```text
vyntra/
├── client/             React/Vite UI
│   └── src/pages/      Home, Watch, Upload, Studio, Auth, Subscriptions
├── server/             Express API
│   └── src/
│       ├── controllers/
│       ├── models/
│       ├── routes/
│       ├── middleware/
│       └── services/transcoder.js
└── server/uploads/     Local original files and generated HLS output (not committed)
```

## Troubleshooting

- **API won't start:** verify the MongoDB URI, network-access rules, and that the database user/password are correct. For an Atlas password containing special characters, URL-encode them.
- **Upload fails / transcoding fails:** run `ffmpeg -version`. Check that the file is a valid video and try a short MP4. Failed jobs appear as `failed` in Creator Studio.
- **Feed is empty:** upload a video or seed the development database.
- **Frontend cannot reach API:** verify `client/.env` is `VITE_API_URL=http://localhost:5001/api`, and that the backend is running.
- **Port in use:** stop the process using 5001 or 5173, or change the corresponding port configuration.

Keep `.env` files and `server/uploads/` out of Git. Never commit database credentials or JWT secrets.

## Evaluation requirement gap (from your provided Project 16 sheet)

The local demo implements the core upload-to-playable HLS path and interactive video platform basics. These advanced items remain future work and should not be claimed as complete: resumable/chunked upload, BullMQ + Redis durable workers/progress, direct-to-S3 multipart uploads, CloudFront/CDN and private origin, Redis view deduplication/batching, trending/recommendation aggregation, playback speed/captions/PiP/keyboard shortcuts, playlists/watch-later/history, channel analytics including retention/geography, and separated API/worker/cloud deployment.

The API currently exposes `GET /api/videos/:id/status` for processing state. The processing queue is sequential but in-memory.

## Evaluation UI additions

- HLS playback quality selector: Auto, 360p, 480p, 720p (manual quality options appear when HLS.js detects rendition levels).
- Creator Studio video deletion: only the owning account can delete; confirmation dialog; removes the video record, comments, original upload (for uploads created after this update), and generated HLS folder.
- Spotlight carousel: tap/click pagination dots, automatic rotation, and swipe left/right on touch screens.
- New VYNTRA+ visual identity with violet-to-cyan logo mark and accent theme.

Deletion is permanent. Existing legacy videos that were uploaded before `originalFileUrl` was added may not have their original upload file location saved; their HLS output is still removed.
