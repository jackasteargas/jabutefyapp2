# Project Status

## Completed in Live Environment

- **Milestone 1 (Inspection, Architecture & Docs)**: Completed repository inspection, architecture design, documentation (`docs/`), and `.env.example`.
- **Milestone 2 (Database & Auth)**: Provisioned Cloud SQL PostgreSQL (`europe-west2`), applied 31 normalized tables (`src/db/schema.ts`), verified schema in `information_schema.columns`, and configured Firebase Auth (Google Sign-In) + scrypt/HMAC email/username auth with rate limiting.
- **Milestone 3 (Responsive Web Shell)**: Built 3-column desktop layout, collapsible tablet view, and thumb-friendly mobile navigation with light/dark theme support.
- **Milestone 4 (Profiles, Friendships, Posts, Media, Reactions, Comments)**: Implemented full profile tabs, friend request lifecycle, blocking, multi-media uploads (`/api/media/*`), 7 reactions, threaded comments, sharing, saving, hiding, and reporting.
- **Milestone 5 (News Feed, Stories, Search)**: Implemented relationship/recency/engagement feed ranking, 24-hour stories with viewer tracking & cleanup, and permission-aware global search.
- **Milestone 6 (Real-Time Messaging & Notifications)**: Implemented WebSocket server (`/ws`) with PostgreSQL message persistence, read receipts, typing indicators, online presence, and real-time notifications.
- **Milestone 7 & 8 (Groups, Pages, Marketplace, Events, Settings)**: Implemented public/private groups with approval workflows, pages with real DB insights, inquiry-based marketplace, events with RSVPs, and backend-enforced privacy settings.
- **Milestone 9 (Admin Dashboard & Moderation)**: Implemented protected `/api/admin/*` endpoints, real database statistics, user suspension/restoration, content removal, report resolution, sponsored content configuration, and immutable `audit_logs`.
- **Milestone 10 (Android Mobile App Scaffold)**: Created `apps/android/` Expo Router + TypeScript client targeting the same `/api/*` and `/ws` backend.
- **Milestone 11 (Tests & Build Verification)**: Added automated unit tests (`tests/auth-privacy.test.ts`), verified TypeScript (`npm run lint`), Vite production build (`npm run build`), and test execution.

## External Services Requiring Credentials (Outside AI Studio Preview)

- **Cloudflare R2 & Stream**: Configure `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `CLOUDFLARE_STREAM_API_TOKEN` for external CDN/video transcoding; local validated vault + PostgreSQL metadata runs out of the box in preview.
- **Python / Django + Redis + Celery**: This AI Studio container runs Node.js (`tsx` + Express) on port 3000 without `pip`, `docker`, or `redis-server`. To run a Python/Django/Celery worker tier externally, deploy alongside PostgreSQL and Redis using the documented API contract in `/api/docs`.
- **Expo Android Build & Push**: Configure `EXPO_PUBLIC_API_URL` and Firebase Android FCM credentials (`google-services.json`) in `apps/android/` before building an APK/AAB with EAS.
