# FCT Election Command Centre (FCT-ECC) — Deployment Guide

## Architecture
- **Frontend**: React + Vite + TypeScript SPA with PWA offline support.
- **Backend Server (`server.ts`)**: Express server serving the built app and secure `/api/admin/*` staff-management endpoints using the server-only `SUPABASE_SERVICE_ROLE_KEY`.
- **Database & Auth**: Supabase PostgreSQL + Supabase Auth + Supabase Realtime + Row Level Security + PostgreSQL RPCs.

## Required Environment Variables (Only 3)
Configure these in your hosting environment:
1. `VITE_SUPABASE_URL` — Your Supabase project URL.
2. `VITE_SUPABASE_ANON_KEY` — Your Supabase public anon key (safe for browser use with RLS).
3. `SUPABASE_SERVICE_ROLE_KEY` — **Server-only** key used strictly by `server.ts` for in-app staff account creation, password resets, and initial Super Administrator setup. **Never prefix with `VITE_` or expose to the browser.**

No other environment variables are required:
- The application URL is detected automatically from the current hosting domain.
- Staff sessions default to **Practice Mode** for safe initial testing.
- Staff inactivity timeout defaults to **30 minutes** (configurable under **Settings**).

## Build & Start Commands
- **Build command**: `npm run build`
- **Start command**: `npm start` (runs `node server.ts` on port `3000` or `process.env.PORT`)

## Supabase Auth URL Configuration
In **Supabase Dashboard → Authentication → URL Configuration**, set **Site URL** and **Redirect URLs** to your live deployed application URL.

## Pre-Election Security Verification
- Confirm all five SQL migrations (`001` through `005`) have been applied and RLS is enabled on all tables.
- Confirm `SUPABASE_SERVICE_ROLE_KEY` is only configured as a server-side variable and never appears in `VITE_*` variables or browser network payloads.
- Confirm public visitors on `/` only see `production` data and cannot read staff profiles, drafts, revisions, or audit logs.
