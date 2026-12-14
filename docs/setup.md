# Setup & Configuration Guide

1. **Supabase PostgreSQL Database**:
   - Create a Supabase project and copy the PostgreSQL connection string (`DATABASE_URL`).
   - Run `supabase/schema.sql` in the **Supabase SQL Editor** (or `npx drizzle-kit push --config=src/db/drizzle.config.ts`) to create all 41 tables from scratch. The API server also auto-bootstraps missing tables on startup via `src/server/adminSchemaBootstrap.ts`.
   - Optionally set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` for Google OAuth sign-in and Supabase Realtime broadcasts.
2. **Cloudflare R2 Object Storage**:
   - Create a Cloudflare R2 bucket and generate an R2 API Token (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`).
   - Set `R2_PUBLIC_URL` for direct public CDN delivery (recommended), or leave it blank to stream directly through `/api/media/file/*` with HTTP 206 byte ranges.
   - To enable direct browser uploads (>4.5MB on Vercel), add a CORS rule to your R2 bucket allowing `PUT` and `GET` from your app origin.
3. **Run Locally / Build**:
   - `npm install`
   - `npm run dev` (starts Express + WebSocket + Vite on port 3000)
   - `npm run build` (builds production web assets to `dist/`)
   - `npm test` (runs automated Vitest suite)
4. **Android App (`apps/android/`)**:
   - Set `EXPO_PUBLIC_API_URL` to your deployed HTTPS URL.
   - Run `npm install && npx expo start` inside `apps/android/`.
