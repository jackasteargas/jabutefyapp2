# API Reference

Live OpenAPI 3.0 JSON specification is served at `GET /api/docs`.

## Key Endpoints
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/firebase-sync`, `GET|PATCH|DELETE /api/auth/me`
- `GET /api/users/:username`, `GET /api/users/suggestions`, `GET /api/users/birthdays`
- `GET /api/friends`, `POST /api/friends/request`, `POST /api/friends/respond`, `DELETE /api/friends/:userId`
- `GET /api/posts/feed`, `POST /api/posts`, `PATCH|DELETE /api/posts/:id`, `POST /api/posts/:id/react`, `GET|POST /api/posts/:id/comments`
- `GET|POST /api/stories`, `POST /api/stories/:id/view`, `GET /api/stories/:id/viewers`
- `GET|POST /api/conversations`, `GET|POST /api/conversations/:id/messages`, `POST /api/conversations/:id/read`
- `GET|POST /api/groups`, `GET|POST /api/pages`, `GET|POST /api/marketplace`, `GET|POST /api/events`
- `GET /api/search`, `GET /api/notifications`, `POST /api/media/upload`, `POST /api/reports`
- `GET /api/admin/overview`, `GET|PATCH /api/admin/users`, `GET|PATCH /api/admin/reports`, `GET /api/admin/audit-logs`
- `WS /ws?token=<BearerToken>` — Real-time events (`message:new`, `message:read`, `typing`, `notification:new`).
