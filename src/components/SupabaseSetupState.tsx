import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, FileCode2, Shield, Terminal } from 'lucide-react';
import { DEFAULT_ELECTION_DATE, DEFAULT_ELECTION_START_ISO } from '../lib/appConfig';
import { supabaseConfigStatus } from '../lib/supabase';
import { ElectionCountdown } from './ElectionCountdown';

export const SupabaseSetupState: React.FC = () => {
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const scheduledElection = {
    id: 'default-2027',
    environment: 'production' as const,
    election_year: 2027 as const,
    title: '2027 FCT General Elections',
    election_date: DEFAULT_ELECTION_DATE,
    live_start_at: DEFAULT_ELECTION_START_ISO,
    mode_override: 'auto' as const,
    is_enabled: true,
  };

  return (
    <div className="min-h-screen bg-[#F5F7F5] text-[#182C26] dark:bg-[#0D1915] dark:text-[#EDF4F0]">
      <header className="border-b border-[#D5E2DA] bg-white dark:border-[#233E34] dark:bg-[#13241E]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-4">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="FCT-ECC Emblem" className="h-9 w-9 shrink-0 rounded-lg" />
            <span className="text-lg font-bold tracking-tight whitespace-nowrap">
              FCT Election Command Centre
            </span>
          </div>
          <span className="text-xs font-medium text-[#4A645B] dark:text-[#9BB5AA]">
            Independent 2027 FCT Monitoring System · Not an official INEC platform
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-6 py-10">
        <ElectionCountdown
          election={scheduledElection}
          electionMode={nowTick >= new Date(DEFAULT_ELECTION_START_ISO) ? 'live' : 'pre_election'}
          now={nowTick}
          reportedCouncilCount={0}
          applicableCouncilCount={6}
        />

        <div className="rounded-xl border border-amber-300 bg-white p-6 dark:border-amber-700/60 dark:bg-[#13241E]">
          <div className="flex items-start gap-4">
            <div className="rounded-lg bg-amber-100 p-2.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[#182C26] dark:text-[#EDF4F0]">
                Supabase Database Configuration Required
              </h1>
              <p className="mt-1.5 text-sm leading-relaxed text-[#4A645B] dark:text-[#9BB5AA]">
                FCT Election Command Centre (FCT-ECC) requires an active Supabase PostgreSQL backend for persistent
                storage, Row Level Security, transactional cumulative result RPCs, and real-time updates. No mock
                database or fictional 2027 election figures are substituted when credentials are absent.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-3 border-t border-[#D5E2DA] pt-5 sm:grid-cols-2 dark:border-[#233E34]">
            <div className="rounded-lg border border-[#D5E2DA] bg-[#F5F7F5] p-3.5 dark:border-[#233E34] dark:bg-[#0D1915]">
              <div className="text-xs font-medium text-[#4A645B] dark:text-[#9BB5AA]">VITE_SUPABASE_URL</div>
              <div className="mt-1 font-mono text-sm font-semibold">
                {supabaseConfigStatus.isValidUrl ? (
                  <span className="text-[#008753]">Configured ({supabaseConfigStatus.urlPreview})</span>
                ) : (
                  <span className="text-red-600 dark:text-red-400">Missing or invalid URL</span>
                )}
              </div>
            </div>
            <div className="rounded-lg border border-[#D5E2DA] bg-[#F5F7F5] p-3.5 dark:border-[#233E34] dark:bg-[#0D1915]">
              <div className="text-xs font-medium text-[#4A645B] dark:text-[#9BB5AA]">VITE_SUPABASE_ANON_KEY</div>
              <div className="mt-1 font-mono text-sm font-semibold">
                {supabaseConfigStatus.hasAnonKey ? (
                  <span className="text-[#008753]">Configured</span>
                ) : (
                  <span className="text-red-600 dark:text-red-400">Missing public anon key</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <section className="rounded-xl border border-[#D5E2DA] bg-white p-6 dark:border-[#233E34] dark:bg-[#13241E]">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-[#064E3B] dark:text-[#10B981]">
              <Database className="h-4 w-4" />
              <span>1. Apply Supabase SQL Migrations</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#4A645B] dark:text-[#9BB5AA]">
              Open the SQL Editor in your Supabase project (or use the Supabase CLI) and execute the five migration
              files located in <code className="font-mono">supabase/migrations/</code> in exact order:
            </p>
            <ol className="mt-3 space-y-2 text-xs text-[#182C26] dark:text-[#EDF4F0]">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#008753]" />
                <span><code className="font-mono font-medium">001_schema.sql</code> — 25 normalised tables, triggers &amp; public views</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#008753]" />
                <span><code className="font-mono font-medium">002_rls_policies.sql</code> — Row Level Security &amp; Realtime scope</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#008753]" />
                <span><code className="font-mono font-medium">003_transactional_rpcs.sql</code> — Transactional submission, verification &amp; lock RPCs</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#008753]" />
                <span><code className="font-mono font-medium">004_seed_production_structure_and_demo.sql</code> — 6 FCT Councils &amp; isolated Practice Mode</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#008753]" />
                <span><code className="font-mono font-medium">005_audit_improvements.sql</code> — Approval queue, integrity guards, audit triggers &amp; Practice Mode seeding</span>
              </li>
            </ol>
          </section>

          <section className="rounded-xl border border-[#D5E2DA] bg-white p-6 dark:border-[#233E34] dark:bg-[#13241E]">
            <div className="flex items-center gap-2.5 text-sm font-semibold text-[#064E3B] dark:text-[#10B981]">
              <Terminal className="h-4 w-4" />
              <span>2. Set Environment Variables</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#4A645B] dark:text-[#9BB5AA]">
              Copy <code className="font-mono">.env.example</code> to <code className="font-mono">.env.local</code> (or
              set them in your hosting environment variables) and rebuild:
            </p>
            <pre className="mt-3 overflow-x-auto rounded-lg bg-[#182C26] p-3 font-mono text-xs text-[#EDF4F0]">
{`VITE_SUPABASE_URL="https://YOUR-REF.supabase.co"
VITE_SUPABASE_ANON_KEY="YOUR_PUBLIC_ANON_KEY"`}
            </pre>
            <div className="mt-3 flex items-start gap-2 text-xs text-[#4A645B] dark:text-[#9BB5AA]">
              <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#008753]" />
              <span>
                Keep your private Supabase administration key strictly in server-only environment variables (see <code className="font-mono">.env.example</code>) — never in any <code className="font-mono">VITE_</code> frontend variable.
              </span>
            </div>
          </section>
        </div>

        <section className="mt-6 rounded-xl border border-[#D5E2DA] bg-white p-6 dark:border-[#233E34] dark:bg-[#13241E]">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-[#064E3B] dark:text-[#10B981]">
            <FileCode2 className="h-4 w-4" />
            <span>3. Create Your First Super Administrator</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[#4A645B] dark:text-[#9BB5AA]">
            Once connected, click <strong>Staff Access</strong> (or visit <code className="font-mono">/manage</code>) to complete the secure one-time Initial Super Administrator Setup directly inside the app — or promote an existing Supabase Auth user once via SQL:
          </p>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-[#182C26] p-3 font-mono text-xs text-[#EDF4F0]">
{`UPDATE public.user_profiles
SET role_code = 'super_admin', approval_status = 'approved', is_active = TRUE, approved_at = NOW()
WHERE email = 'your-super-admin@organisation.org';`}
          </pre>
          <p className="mt-3 text-xs text-[#4A645B] dark:text-[#9BB5AA]">
            Full deployment, backup, recovery, and testing guides are included in{' '}
            <code className="font-mono">docs/SETUP.md</code>, <code className="font-mono">docs/DEPLOYMENT.md</code>,{' '}
            <code className="font-mono">docs/BACKUP_RECOVERY.md</code>, and{' '}
            <code className="font-mono">docs/TESTING_CHECKLIST.md</code>.
          </p>
        </section>
      </main>
    </div>
  );
};
