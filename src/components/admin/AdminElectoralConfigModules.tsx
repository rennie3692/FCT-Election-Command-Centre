import React, { useMemo, useState } from 'react';
import { Check, Lock, Pencil, Plus, Save, X } from 'lucide-react';
import { formatUserFriendlyError } from '../../lib/feedback';
import { getSupabaseClient } from '../../lib/supabase';
import type { ContestCategory, DashboardSnapshot } from '../../types/election';
import { PartyLogo } from '../CivicPrimitives';

interface ConfigProps {
  moduleId: string;
  snapshot: DashboardSnapshot;
  onRefresh: () => Promise<void>;
  onNotice: (type: 'success' | 'error', text: string) => void;
  hideScheduleCard?: boolean;
}

export const AdminElectoralConfigModules: React.FC<ConfigProps> = ({
  moduleId,
  snapshot,
  onRefresh,
  onNotice,
  hideScheduleCard = false,
}) => {
  const env = snapshot.environment;
  const [busy, setBusy] = useState(false);

  // Election Config state
  const [electionTitle, setElectionTitle] = useState(snapshot.election?.title ?? '2027 FCT General Elections');
  const [electionDate, setElectionDate] = useState(snapshot.election?.election_date ?? '');
  const [modeOverride, setModeOverride] = useState(snapshot.election?.mode_override ?? 'auto');

  // Optional Contest (Chairmanship / Ward Councillorship) creation state
  const [optCategory, setOptCategory] = useState<'area_council_chairmanship' | 'area_council_councillorship'>(
    'area_council_chairmanship'
  );
  const [optCouncilId, setOptCouncilId] = useState(snapshot.areaCouncils[0]?.id ?? '');
  const [optWardName, setOptWardName] = useState('');
  const [optTitle, setOptTitle] = useState('');

  // Constituency creation state
  const [constCode, setConstCode] = useState('');
  const [constName, setConstName] = useState('');
  const [constCategory, setConstCategory] = useState<ContestCategory>('area_council_councillorship');

  // Political Party creation state
  const [partyName, setPartyName] = useState('');
  const [partyAbbr, setPartyAbbr] = useState('');
  const [partyLogo, setPartyLogo] = useState('');
  const [partyColor, setPartyColor] = useState('#008753');
  const [partyBallotOrder, setPartyBallotOrder] = useState(String((snapshot.parties.length || 0) + 1));

  // Candidate creation state
  const [candContestId, setCandContestId] = useState(snapshot.contests[0]?.id ?? '');
  const [candPartyId, setCandPartyId] = useState(snapshot.parties[0]?.id ?? '');
  const [candName, setCandName] = useState('');
  const [candRunningMate, setCandRunningMate] = useState('');

  // Registered voters state
  const [rvCouncilId, setRvCouncilId] = useState(snapshot.areaCouncils[0]?.id ?? '');
  const [rvCount, setRvCount] = useState('0');
  const [rvSource, setRvSource] = useState('');

  // Inline editing for Political Parties
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [editPartyName, setEditPartyName] = useState('');
  const [editPartyAbbr, setEditPartyAbbr] = useState('');
  const [editPartyLogo, setEditPartyLogo] = useState('');
  const [editPartyColor, setEditPartyColor] = useState('#007A4D');
  const [editPartyOrder, setEditPartyOrder] = useState('1');

  // Inline editing for Candidates
  const [editingCandId, setEditingCandId] = useState<string | null>(null);
  const [editCandName, setEditCandName] = useState('');
  const [editCandRunningMate, setEditCandRunningMate] = useState('');

  // Protect candidates, parties, and contest councils that already have submitted results
  const { usedPartyIds, usedCandidateIds, usedContestCouncilKeys } = useMemo(() => {
    const pSet = new Set<string>();
    const cSet = new Set<string>();
    const ccSet = new Set<string>();
    for (const res of snapshot.currentResults) {
      ccSet.add(`${res.contest_id}:${res.area_council_id}`);
      for (const pv of res.party_votes ?? []) {
        if (pv.party_id) pSet.add(pv.party_id);
        if (pv.candidate_id) cSet.add(pv.candidate_id);
      }
    }
    return { usedPartyIds: pSet, usedCandidateIds: cSet, usedContestCouncilKeys: ccSet };
  }, [snapshot.currentResults]);

  const runDb = async (fn: () => Promise<void>, successText: string) => {
    setBusy(true);
    try {
      await fn();
      await onRefresh();
      onNotice('success', successText);
    } catch (err) {
      onNotice('error', formatUserFriendlyError(err, 'Unable to save changes. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (moduleId === 'elections') {
    return (
      <div className="space-y-6">
        {!hideScheduleCard && (
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">2027 Election Schedule</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Set the 2027 election date and display mode. Final Results Mode turns on automatically once all active races have official declarations.
          </p>
          <div className="mt-5 grid gap-4 md:grid-cols-3">
            <div>
              <label className="block text-sm font-medium text-[var(--text-primary)]">Election Title</label>
              <input
                type="text"
                value={electionTitle}
                onChange={(e) => setElectionTitle(e.target.value)}
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[var(--text-primary)]">Election Date (2027)</label>
              <input
                type="date"
                min="2027-01-01"
                max="2027-12-31"
                value={electionDate}
                onChange={(e) => setElectionDate(e.target.value)}
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[var(--text-primary)]">Display Mode</label>
              <select
                value={modeOverride}
                onChange={(e) => setModeOverride(e.target.value as 'auto' | 'pre_election' | 'live' | 'final')}
                className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-sm text-[var(--text-primary)]"
              >
                <option value="auto">Automatic (recommended)</option>
                <option value="pre_election">Pre-Election</option>
                <option value="live">Live Election Day</option>
              </select>
            </div>
          </div>
          <button
            type="button"
            disabled={busy || !snapshot.election}
            onClick={() =>
              void runDb(async () => {
                const sb = getSupabaseClient();
                const { error } = await sb
                  .from('elections')
                  .update({
                    title: electionTitle.trim(),
                    election_date: electionDate || null,
                    mode_override: modeOverride,
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', snapshot.election!.id);
                if (error) throw new Error(error.message);
              }, '2027 election schedule saved.')
            }
            className="mt-5 inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#008753] px-5 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            Save Schedule
          </button>
        </section>
        )}

        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h3 className="text-base font-bold text-[var(--text-primary)]">Active Elections, Contests &amp; Area Council Assignments</h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Enable or disable contests and manage which Area Councils participate. Area Councils with submitted results cannot be removed.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2 pr-3">Election</th>
                  <th className="py-2 pr-3">Assigned Area Councils</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {snapshot.contests.map((c) => {
                  const assignedIds = new Set(
                    snapshot.contestGeoAssignments
                      .filter((g) => g.contest_id === c.id)
                      .map((g) => g.area_council_id)
                  );
                  return (
                    <tr key={c.id}>
                      <td className="py-3 pr-3">
                        <div className="font-medium text-[var(--text-primary)]">{c.title}</div>
                        <div className="text-xs capitalize text-[var(--text-muted)]">
                          {c.category.replace(/_/g, ' ')}
                          {c.ward_name ? ` · ${c.ward_name}` : ''}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <div className="flex flex-wrap gap-1.5">
                          {snapshot.areaCouncils.map((ac) => {
                            const isAssigned = assignedIds.has(ac.id);
                            const hasResults = usedContestCouncilKeys.has(`${c.id}:${ac.id}`);
                            return (
                              <button
                                key={ac.id}
                                type="button"
                                disabled={busy || (isAssigned && hasResults)}
                                title={
                                  isAssigned && hasResults
                                    ? `${ac.short_name} already has submitted results and cannot be unassigned`
                                    : isAssigned
                                      ? `Remove ${ac.short_name} from ${c.title}`
                                      : `Assign ${ac.short_name} to ${c.title}`
                                }
                                onClick={() =>
                                  void runDb(async () => {
                                    const sb = getSupabaseClient();
                                    if (isAssigned) {
                                      const { error } = await sb
                                        .from('contest_geographical_assignments')
                                        .delete()
                                        .eq('environment', env)
                                        .eq('contest_id', c.id)
                                        .eq('area_council_id', ac.id);
                                      if (error) throw new Error(error.message);
                                    } else {
                                      const { error } = await sb
                                        .from('contest_geographical_assignments')
                                        .insert({
                                          environment: env,
                                          contest_id: c.id,
                                          area_council_id: ac.id,
                                        });
                                      if (error) throw new Error(error.message);
                                    }
                                  }, `Updated Area Council assignment for ${c.title}.`)
                                }
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-60 ${
                                  isAssigned
                                    ? 'border-[#007A4D] bg-[#F4FAF6] text-[#064E3B]'
                                    : 'border-[#DCE6E1] bg-white text-[#4C635B] hover:border-[#007A4D]/50'
                                }`}
                              >
                                {isAssigned && hasResults && <Lock className="h-3 w-3" aria-hidden="true" />}
                                <span>{ac.short_name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-xs font-semibold">
                        {c.is_enabled ? 'Enabled' : 'Disabled'}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runDb(async () => {
                              const sb = getSupabaseClient();
                              const { error } = await sb
                                .from('electoral_contests')
                                .update({ is_enabled: !c.is_enabled, updated_at: new Date().toISOString() })
                                .eq('id', c.id);
                              if (error) throw new Error(error.message);
                            }, `"${c.title}" ${c.is_enabled ? 'disabled' : 'enabled'}.`)
                          }
                          className="min-h-[38px] rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-muted)]"
                        >
                          {c.is_enabled ? 'Disable' : 'Enable'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Add Optional Chairmanship or Distinct Ward Councillorship Contest */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h3 className="text-base font-bold text-[var(--text-primary)]">Add Optional Area Council Election</h3>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Add an Area Council Chairmanship race (joint Chairman &amp; Vice-Chairman ticket) or a Ward Councillorship race.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <select
              value={optCategory}
              onChange={(e) =>
                setOptCategory(e.target.value as 'area_council_chairmanship' | 'area_council_councillorship')
              }
              className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
            >
              <option value="area_council_chairmanship">Chairmanship (Joint Ticket)</option>
              <option value="area_council_councillorship">Ward Councillorship</option>
            </select>
            <select
              value={optCouncilId}
              onChange={(e) => setOptCouncilId(e.target.value)}
              className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
            >
              {snapshot.areaCouncils.map((ac) => (
                <option key={ac.id} value={ac.id}>
                  {ac.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={optWardName}
              disabled={optCategory !== 'area_council_councillorship'}
              onChange={(e) => setOptWardName(e.target.value)}
              placeholder="Ward name (for Councillorship)"
              className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)] disabled:opacity-45"
            />
            <input
              type="text"
              value={optTitle}
              onChange={(e) => setOptTitle(e.target.value)}
              placeholder="Election title"
              className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
            />
          </div>
          <button
            type="button"
            disabled={
              busy ||
              !snapshot.election ||
              !optTitle.trim() ||
              (optCategory === 'area_council_councillorship' && !optWardName.trim())
            }
            onClick={() =>
              void runDb(async () => {
                const sb = getSupabaseClient();
                const council = snapshot.areaCouncils.find((c) => c.id === optCouncilId);
                const code = `FCT-OPT-${council?.code ?? 'AC'}-${Date.now().toString().slice(-5)}`;
                const { data: cData, error: cErr } = await sb
                  .from('constituencies')
                  .insert({
                    environment: env,
                    code,
                    name: optTitle.trim(),
                    category: optCategory,
                    area_council_id: optCouncilId,
                    ward_name: optCategory === 'area_council_councillorship' ? optWardName.trim() : null,
                  })
                  .select()
                  .single();
                if (cErr || !cData) throw new Error(cErr?.message ?? 'Failed to create constituency.');

                const { data: ctData, error: ctErr } = await sb
                  .from('electoral_contests')
                  .insert({
                    environment: env,
                    election_id: snapshot.election!.id,
                    constituency_id: cData.id,
                    category: optCategory,
                    title: optTitle.trim(),
                    ward_name: optCategory === 'area_council_councillorship' ? optWardName.trim() : null,
                    is_enabled: true,
                    is_optional: true,
                    display_order: snapshot.contests.length + 10,
                  })
                  .select()
                  .single();
                if (ctErr || !ctData) throw new Error(ctErr?.message ?? 'Failed to create contest.');

                const { error: gErr } = await sb.from('contest_geographical_assignments').insert({
                  environment: env,
                  contest_id: ctData.id,
                  area_council_id: optCouncilId,
                });
                if (gErr) throw new Error(gErr.message);

                setOptTitle('');
                setOptWardName('');
              }, 'Optional Area Council election added.')
            }
            className="mt-4 inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#064E3B] px-5 text-sm font-semibold text-white hover:bg-[#008753] disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Add Election
          </button>
        </section>
      </div>
    );
  }

  if (moduleId === 'constituencies') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Constituencies</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          <input
            type="text"
            value={constCode}
            onChange={(e) => setConstCode(e.target.value)}
            placeholder="Code (e.g., FCT-WARD-01)"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          />
          <input
            type="text"
            value={constName}
            onChange={(e) => setConstName(e.target.value)}
            placeholder="Constituency name"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          />
          <select
            value={constCategory}
            onChange={(e) => setConstCategory(e.target.value as ContestCategory)}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            <option value="presidential">Presidential</option>
            <option value="senatorial">Senatorial</option>
            <option value="house_of_reps">House of Representatives</option>
            <option value="area_council_chairmanship">Area Council Chairmanship</option>
            <option value="area_council_councillorship">Area Council Councillorship</option>
          </select>
          <button
            type="button"
            disabled={busy || !constCode.trim() || !constName.trim()}
            onClick={() =>
              void runDb(async () => {
                const sb = getSupabaseClient();
                const { error } = await sb.from('constituencies').insert({
                  environment: env,
                  code: constCode.trim().toUpperCase(),
                  name: constName.trim(),
                  category: constCategory,
                });
                if (error) throw new Error(error.message);
                setConstCode('');
                setConstName('');
              }, 'Constituency added.')
            }
            className="min-h-[44px] rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            Add Constituency
          </button>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <th className="py-2 pr-3">Code</th>
                <th className="py-2 pr-3">Name</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {snapshot.constituencies.map((c) => (
                <tr key={c.id}>
                  <td className="font-data py-2.5 pr-3 text-xs font-semibold">{c.code}</td>
                  <td className="py-2.5 pr-3 text-[var(--text-primary)]">{c.name}</td>
                  <td className="py-2.5 pr-3 text-xs capitalize text-[var(--text-secondary)]">
                    {c.category.replace(/_/g, ' ')}
                  </td>
                  <td className="py-2.5 text-xs">{c.is_active ? 'Active' : 'Inactive'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  if (moduleId === 'area_councils') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Area Councils</h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          All vote submissions are entered at the Area Council level across these six FCT councils.
        </p>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <th className="py-2 pr-3">Order</th>
                <th className="py-2 pr-3">Code</th>
                <th className="py-2 pr-3">Official Name</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {snapshot.areaCouncils.map((ac) => (
                <tr key={ac.id}>
                  <td className="font-data py-3 pr-3">{ac.display_order}</td>
                  <td className="font-data py-3 pr-3 text-xs font-semibold">{ac.code}</td>
                  <td className="py-3 pr-3 font-medium text-[var(--text-primary)]">{ac.name}</td>
                  <td className="py-3 pr-3 text-xs font-semibold">{ac.is_active ? 'Active' : 'Inactive'}</td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runDb(async () => {
                          const sb = getSupabaseClient();
                          const { error } = await sb
                            .from('area_councils')
                            .update({ is_active: !ac.is_active, updated_at: new Date().toISOString() })
                            .eq('id', ac.id);
                          if (error) throw new Error(error.message);
                        }, `Updated ${ac.name}.`)
                      }
                      className="min-h-[38px] rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-muted)]"
                    >
                      {ac.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  if (moduleId === 'parties') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Political Parties</h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Every participating party is shown separately in official ballot order.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <input
            type="text"
            value={partyName}
            onChange={(e) => setPartyName(e.target.value)}
            placeholder="Full party name"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)] lg:col-span-2"
          />
          <input
            type="text"
            value={partyAbbr}
            onChange={(e) => setPartyAbbr(e.target.value)}
            placeholder="Abbreviation (e.g., APC)"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          />
          <input
            type="url"
            value={partyLogo}
            onChange={(e) => setPartyLogo(e.target.value)}
            placeholder="Logo URL (optional)"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          />
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={partyColor}
              onChange={(e) => setPartyColor(e.target.value)}
              className="h-11 w-12 cursor-pointer rounded-lg border border-[var(--border-strong)]"
              aria-label="Party colour"
            />
            <input
              type="number"
              min={1}
              value={partyBallotOrder}
              onChange={(e) => setPartyBallotOrder(e.target.value)}
              placeholder="Order"
              className="font-data min-h-[44px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
            />
          </div>
          <button
            type="button"
            disabled={busy || !partyName.trim() || !partyAbbr.trim()}
            onClick={() =>
              void runDb(async () => {
                const sb = getSupabaseClient();
                const { error } = await sb.from('political_parties').insert({
                  environment: env,
                  name: partyName.trim(),
                  abbreviation: partyAbbr.trim().toUpperCase(),
                  logo_url: partyLogo.trim() || null,
                  color_hex: partyColor,
                  ballot_order: Math.max(1, parseInt(partyBallotOrder, 10) || 1),
                  is_active: true,
                });
                if (error) throw new Error(error.message);
                setPartyName('');
                setPartyAbbr('');
                setPartyLogo('');
                setPartyBallotOrder(String(snapshot.parties.length + 2));
              }, 'Political party added.')
            }
            className="min-h-[44px] rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            Add Party
          </button>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <th className="py-2 pr-3">Ballot #</th>
                <th className="py-2 pr-3">Party</th>
                <th className="py-2 pr-3">Abbreviation</th>
                <th className="py-2 pr-3">Colour</th>
                <th className="py-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {snapshot.parties.map((p) => {
                const isEditing = editingPartyId === p.id;
                const hasVotes = usedPartyIds.has(p.id);
                if (isEditing) {
                  return (
                    <tr key={p.id} className="bg-[#F7FAF8]">
                      <td className="py-2.5 pr-2">
                        <input
                          type="number"
                          min={1}
                          value={editPartyOrder}
                          onChange={(e) => setEditPartyOrder(e.target.value)}
                          className="font-data min-h-[38px] w-16 rounded-lg border border-[#C2D4CB] bg-white px-2 text-xs"
                        />
                      </td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="text"
                          value={editPartyName}
                          onChange={(e) => setEditPartyName(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-[#C2D4CB] bg-white px-2.5 text-xs"
                        />
                        <input
                          type="url"
                          value={editPartyLogo}
                          onChange={(e) => setEditPartyLogo(e.target.value)}
                          placeholder="Logo URL (optional)"
                          className="mt-1.5 min-h-[34px] w-full rounded-lg border border-[#C2D4CB] bg-white px-2.5 text-xs"
                        />
                      </td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="text"
                          value={editPartyAbbr}
                          onChange={(e) => setEditPartyAbbr(e.target.value)}
                          className="font-data min-h-[38px] w-20 rounded-lg border border-[#C2D4CB] bg-white px-2 text-xs uppercase"
                        />
                      </td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="color"
                          value={editPartyColor}
                          onChange={(e) => setEditPartyColor(e.target.value)}
                          className="h-9 w-10 cursor-pointer rounded border border-[#C2D4CB]"
                        />
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy || !editPartyName.trim() || !editPartyAbbr.trim()}
                            onClick={() =>
                              void runDb(async () => {
                                const sb = getSupabaseClient();
                                const { error } = await sb
                                  .from('political_parties')
                                  .update({
                                    name: editPartyName.trim(),
                                    abbreviation: editPartyAbbr.trim().toUpperCase(),
                                    logo_url: editPartyLogo.trim() || null,
                                    color_hex: editPartyColor,
                                    ballot_order: Math.max(1, parseInt(editPartyOrder, 10) || p.ballot_order),
                                    updated_at: new Date().toISOString(),
                                  })
                                  .eq('id', p.id);
                                if (error) throw new Error(error.message);
                                setEditingPartyId(null);
                              }, `Saved changes to ${editPartyAbbr.trim().toUpperCase()}.`)
                            }
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#007A4D] px-2.5 text-xs font-medium text-white hover:bg-[#064E3B]"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPartyId(null)}
                            className="inline-flex min-h-[36px] items-center rounded-lg border border-[#DCE6E1] bg-white px-2 text-xs text-[#4C635B]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={p.id}>
                    <td className="font-data py-3 pr-3 font-bold">{p.ballot_order}</td>
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2.5">
                        <PartyLogo
                          abbreviation={p.abbreviation}
                          name={p.name}
                          logoUrl={p.logo_url}
                          colorHex={p.color_hex}
                          size="sm"
                        />
                        <div>
                          <span className="font-medium text-[var(--text-primary)]">{p.name}</span>
                          {hasVotes && (
                            <span className="ml-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#4C635B]">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              Has recorded results
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="font-data py-3 pr-3 text-xs font-semibold">{p.abbreviation}</td>
                    <td className="font-data py-3 pr-3 text-xs text-[var(--text-muted)]">{p.color_hex}</td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setEditingPartyId(p.id);
                            setEditPartyName(p.name);
                            setEditPartyAbbr(p.abbreviation);
                            setEditPartyLogo(p.logo_url ?? '');
                            setEditPartyColor(p.color_hex);
                            setEditPartyOrder(String(p.ballot_order));
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--border-strong)] px-2.5 text-xs font-medium hover:bg-[var(--surface-muted)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy || (p.is_active && hasVotes)}
                          title={
                            p.is_active && hasVotes
                              ? 'Cannot deactivate a party that already has recorded election votes'
                              : undefined
                          }
                          onClick={() =>
                            void runDb(async () => {
                              const sb = getSupabaseClient();
                              const { error } = await sb
                                .from('political_parties')
                                .update({ is_active: !p.is_active, updated_at: new Date().toISOString() })
                                .eq('id', p.id);
                              if (error) throw new Error(error.message);
                            }, `Updated ${p.abbreviation}.`)
                          }
                          className="min-h-[38px] rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50"
                        >
                          {p.is_active ? 'Active' : 'Inactive'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  if (moduleId === 'candidates') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Candidates</h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Register candidates for each election and manage their eligibility.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={candContestId || snapshot.contests[0]?.id || ''}
            onChange={(e) => setCandContestId(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            {snapshot.contests.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <select
            value={candPartyId || snapshot.parties[0]?.id || ''}
            onChange={(e) => setCandPartyId(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            {snapshot.parties.map((p) => (
              <option key={p.id} value={p.id}>
                #{p.ballot_order} {p.abbreviation}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={candName}
            onChange={(e) => setCandName(e.target.value)}
            placeholder="Candidate full name"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          />
          <input
            type="text"
            value={candRunningMate}
            onChange={(e) => setCandRunningMate(e.target.value)}
            placeholder="Running mate (optional)"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          />
          <button
            type="button"
            disabled={busy || !candName.trim() || !snapshot.parties.length || !snapshot.contests.length}
            onClick={() =>
              void runDb(async () => {
                const sb = getSupabaseClient();
                const { error } = await sb.from('candidates').insert({
                  environment: env,
                  contest_id: candContestId || snapshot.contests[0].id,
                  party_id: candPartyId || snapshot.parties[0].id,
                  full_name: candName.trim(),
                  running_mate_name: candRunningMate.trim() || null,
                  is_eligible: true,
                  is_active: true,
                });
                if (error) throw new Error(error.message);
                setCandName('');
                setCandRunningMate('');
              }, 'Candidate added.')
            }
            className="min-h-[44px] rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            Add Candidate
          </button>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <th className="py-2 pr-3">Election</th>
                <th className="py-2 pr-3">Party</th>
                <th className="py-2 pr-3">Candidate</th>
                <th className="py-2 pr-3">Running Mate</th>
                <th className="py-2 text-right">Eligibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {snapshot.candidates.map((cand) => {
                const ct = snapshot.contests.find((c) => c.id === cand.contest_id);
                const pt = snapshot.parties.find((p) => p.id === cand.party_id);
                const isEditing = editingCandId === cand.id;
                const hasVotes = usedCandidateIds.has(cand.id);

                if (isEditing) {
                  return (
                    <tr key={cand.id} className="bg-[#F7FAF8]">
                      <td className="py-2.5 pr-2 text-xs text-[#4C635B]">{ct?.title ?? cand.contest_id}</td>
                      <td className="font-data py-2.5 pr-2 text-xs font-semibold">{pt?.abbreviation ?? '—'}</td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="text"
                          value={editCandName}
                          onChange={(e) => setEditCandName(e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-[#C2D4CB] bg-white px-2.5 text-xs"
                        />
                      </td>
                      <td className="py-2.5 pr-2">
                        <input
                          type="text"
                          value={editCandRunningMate}
                          onChange={(e) => setEditCandRunningMate(e.target.value)}
                          placeholder="Running mate (optional)"
                          className="min-h-[38px] w-full rounded-lg border border-[#C2D4CB] bg-white px-2.5 text-xs"
                        />
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy || !editCandName.trim()}
                            onClick={() =>
                              void runDb(async () => {
                                const sb = getSupabaseClient();
                                const { error } = await sb
                                  .from('candidates')
                                  .update({
                                    full_name: editCandName.trim(),
                                    running_mate_name: editCandRunningMate.trim() || null,
                                    updated_at: new Date().toISOString(),
                                  })
                                  .eq('id', cand.id);
                                if (error) throw new Error(error.message);
                                setEditingCandId(null);
                              }, `Saved changes for ${editCandName.trim()}.`)
                            }
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#007A4D] px-2.5 text-xs font-medium text-white hover:bg-[#064E3B]"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCandId(null)}
                            className="inline-flex min-h-[36px] items-center rounded-lg border border-[#DCE6E1] bg-white px-2 text-xs text-[#4C635B]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={cand.id}>
                    <td className="py-3 pr-3 text-xs text-[var(--text-secondary)]">
                      {ct?.title ?? cand.contest_id}
                    </td>
                    <td className="font-data py-3 pr-3 text-xs font-semibold">{pt?.abbreviation ?? '—'}</td>
                    <td className="py-3 pr-3">
                      <span className="font-medium text-[var(--text-primary)]">{cand.full_name}</span>
                      {hasVotes && (
                        <span className="ml-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#4C635B]">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Has votes
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-xs text-[var(--text-muted)]">{cand.running_mate_name ?? '—'}</td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setEditingCandId(cand.id);
                            setEditCandName(cand.full_name);
                            setEditCandRunningMate(cand.running_mate_name ?? '');
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--border-strong)] px-2.5 text-xs font-medium hover:bg-[var(--surface-muted)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy || (cand.is_eligible && hasVotes)}
                          title={
                            cand.is_eligible && hasVotes
                              ? 'Cannot mark ineligible once election votes have been recorded for this candidate'
                              : undefined
                          }
                          onClick={() =>
                            void runDb(async () => {
                              const sb = getSupabaseClient();
                              const { error } = await sb
                                .from('candidates')
                                .update({ is_eligible: !cand.is_eligible, updated_at: new Date().toISOString() })
                                .eq('id', cand.id);
                              if (error) throw new Error(error.message);
                            }, `Updated eligibility for ${cand.full_name}.`)
                          }
                          className="min-h-[38px] rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold hover:bg-[var(--surface-muted)] disabled:opacity-50"
                        >
                          {cand.is_eligible ? 'Eligible' : 'Ineligible'}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  // Registered Voter Statistics
  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
      <h2 className="text-lg font-bold text-[var(--text-primary)]">Registered Voters</h2>
      <p className="mt-1 text-sm text-[var(--text-muted)]">
        Enter official registered voter counts for each Area Council. These preload automatically when officers submit results.
      </p>
      <div className="mt-5 grid gap-3 sm:grid-cols-4">
        <select
          value={rvCouncilId}
          onChange={(e) => setRvCouncilId(e.target.value)}
          className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
        >
          {snapshot.areaCouncils.map((ac) => (
            <option key={ac.id} value={ac.id}>
              {ac.name}
            </option>
          ))}
        </select>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={rvCount}
          onChange={(e) => setRvCount(e.target.value.replace(/[^0-9]/g, ''))}
          placeholder="Registered voters"
          className="font-data min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-base text-[var(--text-primary)]"
        />
        <input
          type="text"
          value={rvSource}
          onChange={(e) => setRvSource(e.target.value)}
          placeholder="Source note (optional)"
          className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
        />
        <button
          type="button"
          disabled={busy || !snapshot.election}
          onClick={() =>
            void runDb(async () => {
              const sb = getSupabaseClient();
              const { error } = await sb.from('registered_voter_statistics').upsert(
                {
                  environment: env,
                  election_id: snapshot.election!.id,
                  area_council_id: rvCouncilId,
                  registered_voters: Math.max(0, parseInt(rvCount, 10) || 0),
                  source_note: rvSource.trim() || null,
                  updated_at: new Date().toISOString(),
                },
                { onConflict: 'environment,election_id,area_council_id' }
              );
              if (error) throw new Error(error.message);
            }, 'Registered voter count saved.')
          }
          className="min-h-[44px] rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
        >
          Save Count
        </button>
      </div>

      <div className="mt-6 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
              <th className="py-2 pr-3">Area Council</th>
              <th className="py-2 pr-3 text-right">Registered Voters</th>
              <th className="py-2 pr-3">Source Note</th>
              <th className="py-2">Updated</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {snapshot.areaCouncils.map((ac) => {
              const stat = snapshot.registeredVoters.find((r) => r.area_council_id === ac.id);
              return (
                <tr key={ac.id}>
                  <td className="py-3 pr-3 font-medium text-[var(--text-primary)]">{ac.name}</td>
                  <td className="font-data py-3 pr-3 text-right font-bold text-[var(--text-primary)]">
                    {stat ? stat.registered_voters.toLocaleString('en-NG') : 'Not set'}
                  </td>
                  <td className="py-3 pr-3 text-xs text-[var(--text-muted)]">{stat?.source_note ?? '—'}</td>
                  <td className="font-data py-3 text-xs text-[var(--text-muted)]">
                    {stat ? new Date(stat.updated_at).toLocaleString('en-NG') : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
