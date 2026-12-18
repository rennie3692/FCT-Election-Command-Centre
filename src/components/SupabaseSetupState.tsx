import React from 'react';
import { AlertTriangle, CheckCircle2, Database, FileCode2, Shield, Terminal } from 'lucide-react';
import { supabaseConfigStatus } from '../lib/supabase';
import { ElectionCountdown } from './ElectionCountdown';

export const SupabaseSetupState: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F5F7F6] text-[#202B26]">
      <header className="border-b border-[#E2E8E4] bg-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="" className="h-7 w-7 shrink-0 rounded" />
            <div className="leading-tight">
              <div className="text-[15px] font-semibold tracking-tight text-[#123C2D] whitespace-nowrap">
                FCT Election Command Centre
              </div>
              <div className="text-[11px] text-[#66736D]">2027 General Elections</div>
            </div>
          </div>
          <span className="hidden rounded border border-[#E2E8E4] bg-[#F5F7F6] px-2 py-0.5 text-[11px] font-medium text-[#66736D] sm:inline">
            Setup required
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6">
        <ElectionCountdown
          election={null}
          electionMode="pre_election"
          now={new Date()}
          reportedCouncilCount={0}
          applicableCouncilCount={6}
        />

        <div className="rounded-lg border border-[#B45309]/35 bg-white p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B45309]" aria-hidden="true" />
            <div>
              <h1 className="text-[17px] font-semibold text-[#202B26]">
                Database configuration required
              </h1>
              <p className="mt-1 text-[13px] leading-relaxed text-[#66736D]">
                Connect a Supabase PostgreSQL project for persistent storage, Row Level Security, and real-time election updates. No placeholder figures are shown when database credentials are absent.
              </p>
            </div>
          </div>

          <div className="mt-4 grid gap-3 border-t border-[#E2E8E4] pt-4 sm:grid-cols-2">
            <div className="rounded-md border border-[#E2E8E4] bg-[#F5F7F6] p-3">
              <div className="text-[12px] font-medium text-[#66736D]">VITE_SUPABASE_URL</div>
              <div className="mt-1 font-mono text-[13px] font-medium">
                {supabaseConfigStatus.isValidUrl ? (
                  <span className="text-[#247A52]">Configured ({supabaseConfigStatus.urlPreview})</span>
                ) : (
                  <span className="text-[#DC2626]">Missing or invalid URL</span>
                )}
              </div>
            </div>
            <div className="rounded-md border border-[#E2E8E4] bg-[#F5F7F6] p-3">
              <div className="text-[12px] font-medium text-[#66736D]">VITE_SUPABASE_ANON_KEY</div>
              <div className="mt-1 font-mono text-[13px] font-medium">
                {supabaseConfigStatus.hasAnonKey ? (
                  <span className="text-[#247A52]">Configured</span>
                ) : (
                  <span className="text-[#DC2626]">Missing public anon key</span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="rounded-lg border border-[#E2E8E4] bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[#123C2D]">
              <Database className="h-4 w-4" aria-hidden="true" />
              <span>1. Apply SQL migrations</span>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#66736D]">
              Run the six migration files in <code className="font-mono">supabase/migrations/</code> in order:
            </p>
            <ol className="mt-2.5 space-y-1.5 text-[12px] text-[#202B26]">
              {[
                '001_schema.sql',
                '002_rls_policies.sql',
                '003_transactional_rpcs.sql',
                '004_seed_production_structure_and_demo.sql',
                '005_audit_improvements.sql',
                '006_simplified_self_registration.sql',
              ].map((file) => (
                <li key={file} className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#247A52]" aria-hidden="true" />
                  <code className="font-mono">{file}</code>
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-lg border border-[#E2E8E4] bg-white p-4 sm:p-5">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[#123C2D]">
              <Terminal className="h-4 w-4" aria-hidden="true" />
              <span>2. Configure environment variables</span>
            </div>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#66736D]">
              Add the public client variables to <code className="font-mono">.env.local</code> or your host:
            </p>
            <pre className="mt-2.5 overflow-x-auto rounded-md bg-[#123C2D] p-3 font-mono text-[12px] text-white">
{`VITE_SUPABASE_URL="https://YOUR-REF.supabase.co"
VITE_SUPABASE_ANON_KEY="YOUR_PUBLIC_ANON_KEY"`}
            </pre>
            <div className="mt-2.5 flex items-start gap-2 text-[12px] text-[#66736D]">
              <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#123C2D]" aria-hidden="true" />
              <span>
                Keep your private Supabase administration key strictly in server-only environment variables (see{' '}
                <code className="font-mono">.env.example</code>).
              </span>
            </div>
          </section>
        </div>

        <section className="rounded-lg border border-[#E2E8E4] bg-white p-4 sm:p-5">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[#123C2D]">
            <FileCode2 className="h-4 w-4" aria-hidden="true" />
            <span>3. Initial administrator setup</span>
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-[#66736D]">
            Once connected, select <strong>Staff Login</strong> (or visit <code className="font-mono">/manage</code>) to complete the one-time Super Administrator setup directly inside the app.
          </p>
        </section>
      </main>
    </div>
  );
};
