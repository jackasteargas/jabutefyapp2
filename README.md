# Kith Social Network

A full-stack, PostgreSQL-backed social networking platform with real-time messaging, stories, groups, pages, marketplace, events, and role-based moderation.

## Architecture Overview

- **Live Web & API Runtime (`server.ts` + `src/`)**: Express + WebSockets (`ws`) + Vite + React 19 + TypeScript + Tailwind CSS v4 + TanStack Query + Zustand + Zod + React Hook Form, backed by **Cloud SQL PostgreSQL** (Drizzle ORM) and **Firebase Authentication**.
- **Android Mobile Client (`apps/android/`)**: React Native + Expo Router + TypeScript + TanStack Query + `expo-secure-store` targeting the exact same REST & WebSocket backend API.
- **Database**: 31 normalized PostgreSQL tables defined in `src/db/schema.ts` and synchronized via Drizzle Kit (`src/db/drizzle.config.ts`).

## Documentation

- `PROJECT_STATUS.md` — Milestone completion & external configuration requirements
- `docs/architecture.md` — System topology & security boundaries
- `docs/database.md` — PostgreSQL schema & indexing overview
- `docs/api.md` — REST & WebSocket API reference (live OpenAPI JSON at `/api/docs`)
- `docs/setup.md` — Environment variables & deployment guide
