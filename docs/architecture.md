# System Architecture

1. **Client Layer**:
   - Web SPA (`src/`) built with React 19, TypeScript, Tailwind CSS v4, TanStack Query, Zustand, React Hook Form, and Zod.
   - Mobile app (`capacitor.config.ts` -> `android/`) wrapped with Capacitor 9, using `src/lib/mobileRuntime.ts` (`VITE_API_BASE_URL`) and `src/hooks/useCapacitorNative.ts` (superseding legacy `apps/android/`).
2. **Application & Real-Time Layer (`server.ts`, `src/server/`, `api/index.ts`)**:
   - Express REST API under `/api/*` validating all payloads with Zod and enforcing server-side authorization (`requireAuth`, `requireAdmin`, privacy & block checks).
   - WebSocket server (`ws`) mounted at `/ws` plus optional Supabase Realtime broadcast for cross-instance notifications and live messaging.
3. **Persistence & Storage Layer (`src/db/`, `src/server/storage.ts`, `supabase/schema.sql`)**:
   - Supabase PostgreSQL database via `pg.Pool` (SSL-enabled) and Drizzle ORM across 41 tables.
   - Cloudflare R2 object storage via AWS S3-compatible presigned `PUT` uploads, server-side streaming uploads, object deletion cleanup, and HTTP 206 byte-range streaming.
