# Domain API Contract — Auth, Users, Channels & Subscriptions (Owner: Member A)

## Standard Conventions (Platform-Wide)

### Error Envelope
All non-2xx API responses use this JSON shape (preserving top-level `message` for existing UI compatibility):
```json
{
  "message": "Human-readable error summary",
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable error summary",
    "details": [
      { "field": "handle", "message": "Handle must be 3-40 lowercase alphanumeric/hyphen chars" }
    ]
  },
  "timestamp": "2026-11-29T16:00:00.000Z"
}
```
Common codes: `BAD_REQUEST`, `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`.

### Timestamps & Cursor Convention
- All API timestamps are ISO-8601 UTC strings.
- Cursor pagination endpoints use `?cursor=<opaqueOrIsoId>&limit=<1..48>` and return `nextCursor: string | null`.

---

## Auth Endpoints (Implemented Baseline)
- `POST /api/auth/register` -> `201` `{ token, user }`
- `POST /api/auth/login` -> `200` `{ token, user }`
- `GET /api/auth/me` (Bearer) -> `200` `{ user }`

`user` summary shape:
```json
{
  "id": "67...",
  "name": "Alice Cooper",
  "email": "alice@vyntra.io",
  "avatarUrl": "/uploads/avatars/...",
  "channelId": "67...",
  "handle": "alice-cooper",
  "subscribedTo": ["67..."]
}
```

## Account & Channel Endpoints
- `GET /api/users/me` (Bearer) -> `200` `{ user, channel }`
- `PATCH /api/users/me` (Bearer)
  - Body: `{ name?, avatarUrl?, avatarMeta? }`
  - Response `200`: `{ user, channel }`
- `GET /api/channels/:channelId` (Optional Bearer; accepts `Channel._id`, owner `User._id`, or `@handle`)
  - Response `200`:
    ```json
    {
      "channel": {
        "id": "67...",
        "ownerId": "67...",
        "name": "Alice Cooper",
        "handle": "alice-cooper",
        "description": "...",
        "avatarUrl": "...",
        "avatarMeta": { "url": "...", "key": "", "mimeType": "image/png", "sizeBytes": 12345 },
        "bannerUrl": "...",
        "links": [{ "label": "Website", "url": "https://..." }],
        "subscriberCount": 42,
        "createdAt": "...",
        "updatedAt": "..."
      },
      "viewerSubscription": {
        "subscribed": true,
        "notificationPreference": "all"
      }
    }
    ```
- `PATCH /api/channels/:channelId` (Bearer, owner only)
  - Body: `{ name?, handle?, description?, avatarUrl?, avatarMeta?, bannerUrl?, links? }`
  - Response `200`: `{ channel }`
- `POST /api/channels/:channelId/avatar` (Bearer, owner only, `multipart/form-data` field `avatar`, image <= 5 MB)
  - Response `200`: `{ channel, avatarUrl }`

## Subscription Endpoints
- `GET /api/subscriptions` (Bearer) -> `200` `{ subscriptions: [{ id, channel, notificationPreference, createdAt }], channels: [...] }`
- `POST /api/subscriptions/:channelId` (Bearer, cannot subscribe to own channel)
  - Body (optional): `{ notificationPreference?: "all" | "personalized" | "none" }`
  - Response `200/201`: `{ subscribed: true, notificationPreference: "all", subscriberCount: 43, subscribedTo: ["..."] }`
- `DELETE /api/subscriptions/:channelId` (Bearer)
  - Response `200`: `{ subscribed: false, notificationPreference: null, subscriberCount: 42, subscribedTo: ["..."] }`
- `PATCH /api/subscriptions/:channelId/notifications` (Bearer)
  - Body: `{ notificationPreference: "all" | "personalized" | "none" }`
  - Response `200`: `{ subscribed: true, notificationPreference: "personalized", subscriberCount: 42 }`
