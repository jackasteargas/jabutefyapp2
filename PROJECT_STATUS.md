# Project Status

## Live Production Stack

- **Database (Supabase PostgreSQL)**: 41 normalized tables defined in `src/db/schema.ts` and `supabase/schema.sql`, synchronized via `drizzle/0000_sparkling_stryfe.sql` and auto-bootstrapped cleanly on startup (`src/server/adminSchemaBootstrap.ts`). All development mock data and mock routes have been permanently removed.
- **Object Storage (Cloudflare R2)**: Direct presigned `PUT` uploads (`/api/media/presign` -> R2 -> `/api/media/complete`), server-side streaming uploads (`/api/media/upload`), HTTP 206 byte-range R2 streaming (`/api/media/file/*`), and automatic R2 object cleanup when posts or accounts are deleted.
- **Authentication**: Local email/username (`scrypt` password hashing + `HMAC-SHA256` `HttpOnly` session cookies & Bearer tokens) plus optional Supabase Auth Google OAuth (`/api/auth/supabase-sync`).
- **Features**: Home feed, Stories with viewer tracking & direct replies, Reels & Watch video player, Real-time Messaging & Notifications, Groups, Pages, Marketplace, Events, Admin Moderation Dashboard, and Capacitor Android APK/AAB packaging (`capacitor.config.ts`).

## Required Environment Variables

- **Supabase PostgreSQL**: `DATABASE_URL` (plus optional `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`)
- **Cloudflare R2**: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` (and optional `R2_PUBLIC_URL`)
- **Security**: `SESSION_SECRET` (recommended >= 32 chars)
