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
4. **Android APK / AAB (`capacitor.config.ts` -> `android/`) — Live Auto-Updating Setup**:
   - Do **not** build from the legacy `apps/android/` directory. Use Capacitor at the repository root.
   - Create `.env.production` in the repository root with your publicly reachable live jabutefy URL (or `http://10.0.2.2:3000` for Android Emulator / `http://<YOUR_PC_LAN_IP>:3000` when testing locally with `npm run dev`):
     - `CAPACITOR_SERVER_URL=https://your-live-domain.com`
     - `VITE_API_BASE_URL=https://your-live-domain.com`
     - Do **not** use private `ais-dev-*.run.app` or `ais-pre-*.run.app` preview URLs inside an APK (they require Google browser sign-in).
   - Run `npm install && npm run cap:sync` (builds `dist/` and syncs `capacitor.config.json` + `offline.html` into `android/`).
   - If `android/` has not been created yet, run `npx cap add android` once before `npm run cap:sync`.
   - Build APK/AAB from `android/`:
     - Debug APK: `cd android && ./gradlew assembleDebug`
     - Play Store AAB: `cd android && ./gradlew bundleRelease`
   - Once installed with `CAPACITOR_SERVER_URL` pointing at your live domain, future web updates deployed to your server load automatically on launch without rebuilding the APK.
   - **In-App Google Sign-In**: Add `com.jabutefy.app://auth` to your Supabase Authentication **Redirect URLs**, and ensure `android/app/src/main/AndroidManifest.xml` has an `<intent-filter>` for scheme `com.jabutefy.app` (host `auth`) so the in-app Google sheet returns cleanly into the app.
