import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  Database,
  Flag,
  FlaskConical,
  History,
  MapPin,
  Save,
  Settings,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { AdminWorkspaceData } from '../../lib/api';
import { buildWatIsoTimestamp, extractWatDateAndTime, formatWatDateTime } from '../../lib/fctGeography';
import { formatUserFriendlyError } from '../../lib/feedback';
import { getSupabaseClient } from '../../lib/supabase';
import type { AppEnvironment, DashboardSnapshot } from '../../types/election';
import { AdminElectoralConfigModules } from '../admin/AdminElectoralConfigModules';
import { AdminGovernanceModules } from '../admin/AdminGovernanceModules';

interface ManageSettingsViewProps {
  snapshot: DashboardSnapshot;
  adminData: AdminWorkspaceData;
  onRefresh: () => Promise<void>;
  onSwitchEnvironment: (env: AppEnvironment) => void;
}

type SettingsSectionId =
  | 'schedule'
  | 'parties'
  | 'candidates'
  | 'voters'
  | 'demo_mode'
  | 'incidents_admin'
  | 'area_councils'
  | 'constituencies'
  | 'audit'
  | 'settings'
  | 'database_backups';

const ELECTORAL_SECTIONS = new Set<SettingsSectionId>([
  'parties',
  'candidates',
  'voters',
  'area_councils',
  'constituencies',
]);

export const ManageSettingsView: React.FC<ManageSettingsViewProps> = ({
  snapshot,
  adminData,
  onRefresh,
  onSwitchEnvironment,
}) => {
  const { isSuperAdmin } = useAuth();
  const [activeSection, setActiveSection] = useState<SettingsSectionId>('schedule');
  const [showMoreTools, setShowMoreTools] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Election Date & Time (WAT, UTC+1) configuration
  const initialWat = extractWatDateAndTime(snapshot.election);
  const [electionTitle, setElectionTitle] = useState(snapshot.election?.title ?? '2027 FCT General Elections');
  const [electionDate, setElectionDate] = useState(initialWat.date);
  const [electionTimeWat, setElectionTimeWat] = useState(initialWat.time);
  const [phaseMode, setPhaseMode] = useState<'auto' | 'pre_election' | 'live' | 'final'>(
    snapshot.election?.mode_override ?? 'auto'
  );
  const [savingSchedule, setSavingSchedule] = useState(false);

  useEffect(() => {
    const nextWat = extractWatDateAndTime(snapshot.election);
    setElectionTitle(snapshot.election?.title ?? '2027 FCT General Elections');
    setElectionDate(nextWat.date);
    setElectionTimeWat(nextWat.time);
    setPhaseMode(snapshot.election?.mode_override ?? 'auto');
  }, [
    snapshot.election?.id,
    snapshot.election?.title,
    snapshot.election?.election_date,
    snapshot.election?.live_start_at,
    snapshot.election?.mode_override,
  ]);

  const primarySections: Array<{
    id: SettingsSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'schedule', label: 'Election date and phase', icon: Calendar },
    { id: 'parties', label: 'Political parties', icon: Flag },
    { id: 'candidates', label: 'Candidates', icon: Vote },
    { id: 'voters', label: 'Registered voters', icon: Users },
  ];

  const advancedSections: Array<{
    id: SettingsSectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'demo_mode', label: 'Practice mode', icon: FlaskConical },
    { id: 'incidents_admin', label: 'Incidents', icon: AlertTriangle },
    { id: 'area_councils', label: 'Area councils', icon: Building2 },
    { id: 'constituencies', label: 'Constituencies', icon: MapPin },
    { id: 'audit', label: 'Audit logs', icon: History },
    { id: 'settings', label: 'General settings', icon: Settings },
    ...(isSuperAdmin ? [{ id: 'database_backups' as SettingsSectionId, label: 'Database backups', icon: Database }] : []),
  ];

  const handleSaveSchedule = async () => {
    if (!snapshot.election) return;
    setSavingSchedule(true);
    setNotice(null);
    try {
      const sb = getSupabaseClient();
      const liveStartIso = electionDate ? buildWatIsoTimestamp(electionDate, electionTimeWat) : null;
      const { error } = await sb
        .from('elections')
        .update({
          title: electionTitle.trim() || '2027 FCT General Elections',
          election_date: electionDate || null,
          live_start_at: liveStartIso,
          mode_override: phaseMode,
          updated_at: new Date().toISOString(),
        })
        .eq('id', snapshot.election.id);

      if (error) throw new Error(error.message);
      await onRefresh();
      setNotice({
        type: 'success',
        text: electionDate
          ? 'Election date, Nigerian time (WAT), and phase settings saved.'
          : 'Election schedule cleared. Public dashboard will display "Election date to be announced."',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Unable to save election schedule. Please try again.'),
      });
    } finally {
      setSavingSchedule(false);
    }
  };

  const previewIso = electionDate ? buildWatIsoTimestamp(electionDate, electionTimeWat) : null;
  const previewDate = previewIso ? new Date(previewIso) : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#11211C]">Settings</h1>
        <p className="mt-1 text-sm leading-relaxed text-[#4C635B]">
          Configure the 2027 election date, political parties, candidates, and registered voter figures.
        </p>
      </div>

      {/* Primary Settings Navigation (Clean buttons, zero sidebar clutter) */}
      <div className="space-y-3 border-b border-[#E2EAE5] pb-5">
        <div className="flex flex-wrap gap-2">
          {primarySections.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setNotice(null);
                  setActiveSection(item.id);
                }}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#007A4D] bg-[#007A4D] text-white'
                    : 'border-[#DCE6E1] bg-white text-[#2B423B] hover:border-[#007A4D]/50 hover:bg-[#F7FAF8]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span
                    className={`font-data rounded-md px-1.5 py-0.5 text-xs font-semibold ${
                      active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setShowMoreTools((v) => !v)}
            aria-expanded={showMoreTools}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE6E1] bg-[#F7FAF8] px-4 py-2 text-sm font-medium text-[#4C635B] hover:text-[#11211C]"
          >
            <span>More admin tools</span>
            {showMoreTools ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>

        {showMoreTools && (
          <div className="flex flex-wrap gap-2 pt-1">
            {advancedSections.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setNotice(null);
                    setActiveSection(item.id);
                  }}
                  className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#064E3B] bg-[#064E3B] text-white'
                      : 'border-[#DCE6E1] bg-white text-[#4C635B] hover:border-[#007A4D]/50 hover:text-[#11211C]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium ${
            notice.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-[#007A4D]/30 bg-[#F4FAF6] text-[#064E3B]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="shrink-0 rounded-lg p-1 opacity-75 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {activeSection === 'schedule' ? (
        <div className="space-y-6">
          <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-[#11211C]">Election countdown and phase settings</h2>
              <p className="mt-1 text-sm leading-relaxed text-[#4C635B]">
                Set the official 2027 election date and poll opening time in Nigerian time (WAT, UTC+1). Leave the date blank if not yet officially announced.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="set-title" className="block text-sm font-medium text-[#11211C]">
                  Public dashboard title
                </label>
                <input
                  id="set-title"
                  type="text"
                  value={electionTitle}
                  onChange={(e) => setElectionTitle(e.target.value)}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C]"
                />
              </div>

              <div>
                <label htmlFor="set-date" className="block text-sm font-medium text-[#11211C]">
                  Election date (2027)
                </label>
                <input
                  id="set-date"
                  type="date"
                  min="2027-01-01"
                  max="2027-12-31"
                  value={electionDate}
                  onChange={(e) => setElectionDate(e.target.value)}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C]"
                />
              </div>

              <div>
                <label htmlFor="set-time" className="block text-sm font-medium text-[#11211C]">
                  Poll opening time (Nigerian time, WAT UTC+1)
                </label>
                <input
                  id="set-time"
                  type="time"
                  value={electionTimeWat}
                  onChange={(e) => setElectionTimeWat(e.target.value)}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C]"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="set-phase" className="block text-sm font-medium text-[#11211C]">
                  Election phase
                </label>
                <select
                  id="set-phase"
                  value={phaseMode}
                  onChange={(e) => setPhaseMode(e.target.value as 'auto' | 'pre_election' | 'live' | 'final')}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-[#C2D4CB] bg-white px-4 text-base text-[#11211C]"
                >
                  <option value="auto">Automatic — Switch to election day mode when countdown reaches zero</option>
                  <option value="pre_election">Pre-election mode — Show countdown and preparation status</option>
                  <option value="live">Election day mode — Show live reporting and approved results</option>
                  <option value="final">Final results mode — Confirm official declarations are complete</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2EAE5] bg-[#F7FAF8] px-4 py-3 text-sm text-[#2B423B]">
              {previewDate && !Number.isNaN(previewDate.getTime()) ? (
                <span>
                  Countdown target: <strong className="font-semibold">{formatWatDateTime(previewDate)}</strong>
                </span>
              ) : (
                <span>
                  No date set — the public dashboard will display <strong className="font-semibold">“Election date to be announced.”</strong>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={savingSchedule || !snapshot.election}
                onClick={() => void handleSaveSchedule()}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#007A4D] px-6 text-sm font-medium text-white hover:bg-[#064E3B] disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>{savingSchedule ? 'Saving...' : 'Save election schedule'}</span>
              </button>

              {electionDate && (
                <button
                  type="button"
                  disabled={savingSchedule}
                  onClick={() => {
                    setElectionDate('');
                    setElectionTimeWat('08:00');
                  }}
                  className="min-h-[48px] rounded-xl border border-[#C2D4CB] bg-white px-4 text-sm font-medium text-[#4C635B] hover:text-[#11211C]"
                >
                  Clear date
                </button>
              )}
            </div>
          </section>

          {/* Also include active contest toggle & optional Area Council races right below */}
          <AdminElectoralConfigModules
            moduleId="elections"
            snapshot={snapshot}
            onRefresh={onRefresh}
            onNotice={(type, text) => setNotice({ type, text })}
            hideScheduleCard
          />
        </div>
      ) : ELECTORAL_SECTIONS.has(activeSection) ? (
        <AdminElectoralConfigModules
          moduleId={activeSection}
          snapshot={snapshot}
          onRefresh={onRefresh}
          onNotice={(type, text) => setNotice({ type, text })}
        />
      ) : (
        <AdminGovernanceModules
          moduleId={activeSection}
          snapshot={snapshot}
          adminData={adminData}
          onSwitchEnvironment={onSwitchEnvironment}
          onRefresh={onRefresh}
          onNotice={(type, text) => setNotice({ type, text })}
        />
      )}
    </div>
  );
};
