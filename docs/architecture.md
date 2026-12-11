# System Architecture

1. **Client Layer**:
   - Web SPA (`src/`) built with React 19, TypeScript, Tailwind CSS v4, TanStack Query, Zustand, React Hook Form, and Zod.
   - Mobile client (`apps/android/`) built with Expo Router, React Native, TypeScript, and `expo-secure-store`.
2. **Application & Real-Time Layer (`server.ts`, `src/server/`)**:
   - Express REST API under `/api/*` validating all payloads with Zod and enforcing server-side authorization (`requireAuth`, `requireAdmin`, privacy & block checks).
   - WebSocket server (`ws`) mounted at `/ws` authenticating via Bearer tokens and pushing live chat messages, typing indicators, read receipts, and notifications.
3. **Persistence Layer (`src/db/`)**:
   - Managed Cloud SQL PostgreSQL database via `pg.Pool` (Object Method) and Drizzle ORM.
   - Local validated media vault (`uploads/`) indexed in `media_assets` with optional Cloudflare R2 environment hooks.
