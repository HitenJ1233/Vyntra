# Member A Implementation Plan — Identity, Channels, Subscriptions, Studio Analytics UI & Core Deployment

**Goal:** Complete all remaining Member A deliverables from [REMAINING_WORK_ALLOCATION.md](../../REMAINING_WORK_ALLOCATION.md) on branch `ishant` without conflicting with Member B or Member C files, keeping full backward compatibility with the running Vyntra app.

**Architecture:**
- **Backend Foundation:** Add Zod-backed startup env validation (`server/src/config/env.js`), resilient Redis client (`server/src/config/redis.js`), standardized `{ message, error: { code, message, details }, timestamp }` error envelope (`server/src/middleware/errors.js`), and reusable request validation middleware (`server/src/middleware/validate.js`).
- **Identity, Channel & Subscription Domains:** Add `Channel` and `Subscription` Mongoose models with compound unique `{ subscriber, channel }` index and atomic `subscriberCount` consistency, seamless ID resolution (`Channel._id`, owner `User._id`, or `@handle`), `GET/PATCH /api/users/me`, `GET/PATCH /api/channels/:channelId`, `POST /api/channels/:channelId/avatar`, and `GET/POST/DELETE /api/subscriptions/:channelId` + `PATCH /api/subscriptions/:channelId/notifications`.
- **Frontend & Deployment:** Add `<ProtectedRoute>`, `<SubscribeControl>` (bell dropdown + optimistic rollback), `/channel/:channelId`, `/settings`, and `<StudioAnalytics>` inside `Studio.jsx` using feature-scoped CSS (`channels.css`, `studio.css`), plus Dockerfiles, Nginx SPA config, `docker-compose.yml`, and domain API contracts under `docs/contracts/`.

---

## Sub-Tasks & Verification Gates

1. **Contracts & Config Foundation**
   - Files: `docs/contracts/*.md`, `server/src/config/env.js`, `server/src/config/redis.js`, `server/src/middleware/errors.js`, `server/src/middleware/validate.js`
   - Verify: Unit tests for `env.js` production/dev validation, standardized error responses, and graceful Redis handling when `REDIS_URL` is absent.
2. **Channel & Subscription Backend (TDD)**
   - Files: `server/src/models/Channel.js`, `server/src/models/Subscription.js`, `server/src/services/channelService.js`, `server/src/controllers/userController.js`, `server/src/controllers/channelController.js`, `server/src/controllers/subscriptionController.js`, `server/src/routes/userRoutes.js`, `server/src/routes/channelRoutes.js`, `server/src/routes/subscriptionRoutes.js`, `server/tests/authChannel.test.js`
   - Verify: Failing tests first -> implementation -> passing `node --test` integration tests against in-memory MongoDB.
3. **Frontend Shell, Channel Pages, Bell Control & Studio Analytics**
   - Files: `client/src/components/ProtectedRoute.jsx`, `client/src/components/SubscribeControl.jsx`, `client/src/pages/Channel.jsx`, `client/src/pages/AccountSettings.jsx`, `client/src/features/channels/channels.css`, `client/src/features/studio/StudioAnalytics.jsx`, `client/src/features/studio/studio.css`, `client/src/App.jsx`, `client/src/components/Layout.jsx`, `client/src/pages/Studio.jsx`
   - Verify: `npm run build` in `client/`, plus live browser verification on local dev servers.
4. **Central Wiring & Deployment Config**
   - Files: `server/src/server.js`, `server/src/controllers/authController.js`, `server/package.json`, `server/Dockerfile`, `client/Dockerfile`, `client/nginx.conf`, `docker-compose.yml`, `server/.env.example`, `client/.env.example`
   - Verify: Full test suite, Vite production build, API health check, live API + UI smoke run, and clean git diff check on `ishant`.
