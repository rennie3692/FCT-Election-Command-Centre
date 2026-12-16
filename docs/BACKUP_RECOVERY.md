# FCT Election Command Centre (FCT-ECC) — Backup & Recovery Procedures

## Important Distinction: Application Export vs Managed Database Backup
1. **Application-Data Export (Built-In, Super Administrator Only)**
   - Available inside **Administration → Database Backups**.
   - Calls `public.export_application_backup()` RPC and downloads a structured JSON file containing all production electoral tables, relationships, and `schema_version`.
   - **Strictly excludes** authentication passwords, password hashes, JWT tokens, and private keys.
   - Intended for portable electoral archiving, independent audit inspection, and logical table recovery.

2. **Full Managed PostgreSQL Physical / WAL Backup**
   - Automated daily physical backups and Point-in-Time Recovery (PITR) are **only** provided by Supabase on paid Pro/Enterprise plans.
   - **On Supabase Free Tier**, automated managed backups are NOT enabled. Operators MUST run scheduled external `pg_dump` backups before and throughout election day.

## Recommended Free-Tier Backup Schedule
Run logical `pg_dump` snapshots from a secured operations workstation (using your direct PostgreSQL connection string stored securely outside the frontend repository):

```bash
# Pre-election configuration backup
pg_dump --format=custom --no-owner --no-privileges \
  --schema=public \
  --file="fct-ecc-pre-election-$(date +%Y%m%d-%H%M).dump" \
  "postgresql://postgres:[DB_PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres"

# Hourly election-day snapshot (run via cron or manual ops checklist)
pg_dump --format=custom --no-owner --no-privileges \
  --schema=public \
  --file="fct-ecc-live-$(date +%Y%m%d-%H%M).dump" \
  "postgresql://postgres:[DB_PASSWORD]@db.[PROJECT-REF].supabase.co:5432/postgres"
```
Store encrypted copies in at least two independent offline/cloud storage locations.

## Recovery & Restoration Procedure
### Scenario A: Full PostgreSQL Restore from `.dump`
1. Provision a clean Supabase PostgreSQL project.
2. Apply `001_schema.sql`, `002_rls_policies.sql`, and `003_transactional_rpcs.sql`.
3. Restore the `public` schema data using `pg_restore`:
   ```bash
   pg_restore --data-only --no-owner --no-privileges --disable-triggers \
     --dbname="postgresql://postgres:[DB_PASSWORD]@db.[NEW-REF].supabase.co:5432/postgres" \
     fct-ecc-live-YYYYMMDD-HHMM.dump
   ```
4. Re-create staff authentication accounts in Supabase Auth (`auth.users`) or restore via Supabase Support if restoring across projects, and verify `user_profiles` links.
5. Update `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Cloudflare Pages and redeploy.

### Scenario B: Logical Verification / Recovery from Application-Data JSON Export
1. Verify `schema_version` in the exported JSON matches `application_settings.schema_version`.
2. Re-apply migrations `001`–`003` on the target PostgreSQL instance.
3. Import tables in foreign-key dependency order: `area_councils` → `elections` → `constituencies` → `electoral_contests` → `contest_geographical_assignments` → `political_parties` → `candidates` → `registered_voter_statistics` → `result_submissions` → `submission_party_votes` → `official_declarations` → `current_accepted_results` → `result_revisions` → `result_conflicts` → `correction_requests` → `incident_reports` → `audit_logs` → `application_settings`.
4. Verify all aggregate totals against the last exported PDF/Excel summary reports before reopening public access.
