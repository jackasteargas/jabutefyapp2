# Setup & Configuration Guide

1. **PostgreSQL & Firebase Auth**: Managed by AI Studio Cloud SQL (`SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`) and `firebase-applet-config.json`.
2. **Optional Storage & Worker Credentials**: See `.env.example` for `R2_*`, `CLOUDFLARE_STREAM_API_TOKEN`, `SESSION_SECRET`, and `REDIS_URL`.
3. **Run Locally / Build**:
   - `npm install`
   - `npm run dev` (starts Express + WebSocket + Vite on port 3000)
   - `npm run build` (builds production web assets to `dist/`)
   - `npm test` (runs automated Vitest suite)
4. **Android App (`apps/android/`)**:
   - Set `EXPO_PUBLIC_API_URL` to your deployed HTTPS URL.
   - Run `npm install && npx expo start` inside `apps/android/`.
