# FCT Election Command Centre (FCT-ECC) — Setup Guide

## Overview
FCT-ECC is an independently operated election monitoring platform for the 2027 elections across the six Area Councils of the Federal Capital Territory (AMAC, Bwari, Gwagwalada, Kuje, Kwali, and Abaji). It is **not** an official platform of INEC.

## Built-In Defaults (No Environment Variables Needed)
- **Initial testing environment**: **Practice Mode** is enabled by default inside `/manage` so staff can test safely with fictional data before switching to Live Election. The public dashboard (`/`) always stays locked to live production data.
- **Application URL**: Automatically detected from the current hosting environment (`window.location.origin` in the browser and request headers on the backend).
- **Staff inactivity timeout**: **30 minutes** by default (adjustable anytime under **Settings**).

## Step 1: Apply Supabase SQL Migrations
Open your Supabase Dashboard → **SQL Editor** and run these five files in exact order:
1. `supabase/migrations/001_schema.sql`
2. `supabase/migrations/002_rls_policies.sql`
3. `supabase/migrations/003_transactional_rpcs.sql`
4. `supabase/migrations/004_seed_production_structure_and_demo.sql`
5. `supabase/migrations/005_audit_improvements.sql`

## Step 2: Set Only the Required Supabase Credentials
Copy `.env.example` to `.env.local` (or set them in your hosting provider's environment settings):

```env
# Public Supabase connection (browser-safe with Row Level Security)
VITE_SUPABASE_URL="https://YOUR-PROJECT-REF.supabase.co"
VITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_PUBLIC_ANON_KEY"

# Server-only secret (NEVER prefix with VITE_ or place in frontend code)
SUPABASE_SERVICE_ROLE_KEY="YOUR_SUPABASE_SERVICE_ROLE_KEY"
```

## Step 3: Install & Run
```bash
npm install
npm run dev
```
The server runs on port `3000`.

## Step 4: Create Your First Super Administrator
Open **Staff Access** (or visit `/manage`) and complete the secure one-time **Initial Super Administrator Setup** form directly inside the app. Once created, you can add and manage all other staff accounts under **Manage Staff**.
