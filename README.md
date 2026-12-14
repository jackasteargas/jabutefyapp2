# Jabutefy

A full-stack social networking platform with real-time messaging, stories, groups, pages, marketplace, events, video/reels, and role-based moderation.

## Architecture Overview

- **Live Web & API Runtime (`server.ts` + `src/` + `api/index.ts`)**: Express + WebSockets (`ws`) + Vite + React 19 + TypeScript + Tailwind CSS v4 + TanStack Query + Zustand + Zod + React Hook Form, backed by **Supabase PostgreSQL** (Drizzle ORM) and **Cloudflare R2** object storage.
- **Android Mobile Client (`apps/android/`)**: React Native + Expo Router + TypeScript + `expo-secure-store` targeting the exact same REST & WebSocket backend API.
- **Database**: 41 normalized PostgreSQL tables defined in `src/db/schema.ts`, generated in `drizzle/`, and provided as a ready-to-run from-scratch SQL script in `supabase/schema.sql`.

## Documentation

- `PROJECT_STATUS.md` — Stack status & required credentials
- `docs/architecture.md` — System topology & security boundaries
- `docs/database.md` — Supabase PostgreSQL schema & indexing overview
- `docs/api.md` — REST & WebSocket API reference (live OpenAPI JSON at `/api/docs`)
- `docs/setup.md` — Environment variables & deployment guide
