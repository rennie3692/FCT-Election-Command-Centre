import React, { useState } from 'react';
import { Database, Download, RotateCcw, Save, Shield, Sparkles, UserCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  activateBackupOfficerRpc,
  exportApplicationBackupRpc,
  manageStaffAccountRpc,
  resetDemoEnvironmentRpc,
  seedDemoPracticeResultsRpc,
  setUserPermissionOverrideRpc,
  type AdminWorkspaceData,
} from '../../lib/api';
import { formatUserFriendlyError } from '../../lib/feedback';
import { getSupabaseClient } from '../../lib/supabase';
import type { AppEnvironment, DashboardSnapshot, UserRoleCode } from '../../types/election';
import { ConfirmDialog } from '../CivicPrimitives';

interface GovProps {
  moduleId: string;
  snapshot: DashboardSnapshot;
  adminData: AdminWorkspaceData;
  onSwitchEnvironment: (env: AppEnvironment) => void;
  onRefresh: () => Promise<void>;
  onNotice: (type: 'success' | 'error', text: string) => void;
}

const ROLE_LABELS: Record<string, string> = {
  public_viewer: 'Public Viewer',
  data_entry_officer: 'Data Entry Officer',
  admin: 'Administrator',
  super_admin: 'Super Administrator',
};

export const AdminGovernanceModules: React.FC<GovProps> = ({
  moduleId,
  snapshot,
  adminData,
  onSwitchEnvironment,
  onRefresh,
  onNotice,
}) => {
  const { isSuperAdmin } = useAuth();
  const env = snapshot.environment;
  const [busy, setBusy] = useState(false);

  // Assignment form
  const [assignUserId, setAssignUserId] = useState(adminData.staffProfiles[0]?.id ?? '');
  const [assignCouncilId, setAssignCouncilId] = useState(snapshot.areaCouncils[0]?.id ?? '');
  const [assignType, setAssignType] = useState<'primary' | 'backup'>('primary');

  // Backup activation form
  const [backupUserId, setBackupUserId] = useState('');
  const [backupCouncilId, setBackupCouncilId] = useState(snapshot.areaCouncils[0]?.id ?? '');
  const [backupReason, setBackupReason] = useState('');

  // Permission override form
  const [permUserId, setPermUserId] = useState(adminData.staffProfiles[0]?.id ?? '');
  const [permKey, setPermKey] = useState('edit_registered_voters');
  const [permGrant, setPermGrant] = useState(true);
  const [permReason, setPermReason] = useState('');

  // Settings form
  const [inactivityMin, setInactivityMin] = useState(String(snapshot.settings.inactivity_timeout_minutes));
  const [tvIntervalSec, setTvIntervalSec] = useState(String(snapshot.settings.tv_rotation_interval_seconds));
  const [incidentCats, setIncidentCats] = useState(snapshot.settings.incident_categories.join('\n'));
  const [disclaimerText, setDisclaimerText] = useState(snapshot.settings.public_disclaimer);

  // Audit pagination
  const [auditPage, setAuditPage] = useState(0);
  const auditPageSize = 25;

  // Confirmation dialogs for critical destructive actions
  const [deactivateTarget, setDeactivateTarget] = useState<{
    id: string;
    fullName: string;
    email: string;
    roleCode: UserRoleCode;
    approvalStatus: 'pending' | 'approved' | 'rejected';
  } | null>(null);
  const [confirmResetDemo, setConfirmResetDemo] = useState(false);

  const runAction = async (fn: () => Promise<void>, okMsg: string) => {
    setBusy(true);
    try {
      await fn();
      await onRefresh();
      onNotice('success', okMsg);
    } catch (err) {
      onNotice('error', formatUserFriendlyError(err, 'Unable to complete this action. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  if (moduleId === 'staff') {
    return (
      <>
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">Staff Accounts</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Approve new staff registrations, change roles, or deactivate accounts. Deactivating a staff member blocks access immediately.
          </p>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2.5 pr-3">Name</th>
                  <th className="py-2.5 pr-3">Email</th>
                  <th className="py-2.5 pr-3">Role</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {adminData.staffProfiles.map((u) => {
                  const blockedForAdmin = !isSuperAdmin && u.role_code === 'super_admin';
                  return (
                    <tr key={u.id}>
                      <td className="py-3 pr-3 font-medium text-[var(--text-primary)]">{u.full_name}</td>
                      <td className="font-data py-3 pr-3 text-xs text-[var(--text-muted)]">{u.email}</td>
                      <td className="py-3 pr-3 text-xs text-[var(--text-secondary)]">
                        {ROLE_LABELS[u.role_code] ?? u.role_code}
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        {u.approval_status === 'pending' ? (
                          <span className="font-semibold text-amber-700 dark:text-amber-400">Pending Approval</span>
                        ) : u.is_active ? (
                          <span className="font-semibold text-[#008753] dark:text-[#34D399]">Active</span>
                        ) : (
                          <span className="font-semibold text-[var(--text-muted)]">Inactive</span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        {blockedForAdmin ? (
                          <span className="text-xs text-[var(--text-muted)]">Protected</span>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            {u.approval_status === 'pending' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      manageStaffAccountRpc({
                                        targetUserId: u.id,
                                        roleCode: (u.requested_role_code as UserRoleCode) ?? 'data_entry_officer',
                                        approvalStatus: 'approved',
                                        isActive: true,
                                      }),
                                    `Approved ${u.full_name}.`
                                  )
                                }
                                className="min-h-[38px] rounded-lg bg-[#008753] px-3 text-xs font-semibold text-white hover:bg-[#064E3B]"
                              >
                                Approve
                              </button>
                            )}
                            <select
                              aria-label={`Change role for ${u.email}`}
                              value={u.role_code}
                              disabled={busy}
                              onChange={(e) =>
                                void runAction(
                                  () =>
                                    manageStaffAccountRpc({
                                      targetUserId: u.id,
                                      roleCode: e.target.value as UserRoleCode,
                                      approvalStatus: u.approval_status,
                                      isActive: u.is_active,
                                    }),
                                  `Updated role for ${u.full_name}.`
                                )
                              }
                              className="min-h-[38px] rounded-lg border border-[var(--border-strong)] bg-[var(--surface-card)] px-2.5 text-xs text-[var(--text-primary)]"
                            >
                              <option value="public_viewer">Public Viewer</option>
                              <option value="data_entry_officer">Data Entry Officer</option>
                              <option value="admin">Administrator</option>
                              {isSuperAdmin && <option value="super_admin">Super Administrator</option>}
                            </select>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                if (u.is_active) {
                                  setDeactivateTarget({
                                    id: u.id,
                                    fullName: u.full_name,
                                    email: u.email,
                                    roleCode: u.role_code,
                                    approvalStatus: u.approval_status,
                                  });
                                } else {
                                  void runAction(
                                    () =>
                                      manageStaffAccountRpc({
                                        targetUserId: u.id,
                                        roleCode: u.role_code,
                                        approvalStatus: u.approval_status,
                                        isActive: true,
                                      }),
                                    `Activated ${u.full_name}.`
                                  );
                                }
                              }}
                              className={`min-h-[38px] rounded-lg border px-3 text-xs font-semibold ${
                                u.is_active
                                  ? 'border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40'
                                  : 'border-[#008753] text-[#008753] hover:bg-[#008753]/10 dark:text-[#34D399]'
                              }`}
                            >
                              {u.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <ConfirmDialog
          isOpen={Boolean(deactivateTarget)}
          title="Deactivate staff account?"
          description={
            deactivateTarget
              ? `${deactivateTarget.fullName} (${deactivateTarget.email}) will immediately lose access to submit results or view staff tools. You can reactivate their account at any time.`
              : ''
          }
          confirmLabel="Yes, Deactivate Account"
          tone="danger"
          busy={busy}
          onCancel={() => setDeactivateTarget(null)}
          onConfirm={() => {
            if (!deactivateTarget) return;
            const target = deactivateTarget;
            setDeactivateTarget(null);
            void runAction(
              () =>
                manageStaffAccountRpc({
                  targetUserId: target.id,
                  roleCode: target.roleCode,
                  approvalStatus: target.approvalStatus,
                  isActive: false,
                }),
              `Deactivated ${target.fullName}.`
            );
          }}
        />
      </>
    );
  }

  if (moduleId === 'assignments') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Officer Assignments</h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Assign each Data Entry Officer to their Area Council. Officers only see and submit results for their assigned council.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <select
            value={assignUserId || adminData.staffProfiles[0]?.id || ''}
            onChange={(e) => setAssignUserId(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            {adminData.staffProfiles.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name} ({ROLE_LABELS[u.role_code] ?? u.role_code})
              </option>
            ))}
          </select>
          <select
            value={assignCouncilId}
            onChange={(e) => setAssignCouncilId(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            {snapshot.areaCouncils.map((ac) => (
              <option key={ac.id} value={ac.id}>
                {ac.name}
              </option>
            ))}
          </select>
          <select
            value={assignType}
            onChange={(e) => setAssignType(e.target.value as 'primary' | 'backup')}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            <option value="primary">Primary Officer</option>
            <option value="backup">Backup Officer</option>
          </select>
          <button
            type="button"
            disabled={busy || !adminData.staffProfiles.length}
            onClick={() =>
              void runAction(async () => {
                const sb = getSupabaseClient();
                const { error } = await sb.from('officer_assignments').upsert(
                  {
                    environment: env,
                    user_id: assignUserId || adminData.staffProfiles[0].id,
                    area_council_id: assignCouncilId,
                    assignment_type: assignType,
                    is_active: true,
                    updated_at: new Date().toISOString(),
                  },
                  { onConflict: 'environment,user_id,area_council_id' }
                );
                if (error) throw new Error(error.message);
              }, 'Officer assignment saved.')
            }
            className="min-h-[44px] rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            Assign Officer
          </button>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <th className="py-2 pr-3">Officer</th>
                <th className="py-2 pr-3">Area Council</th>
                <th className="py-2 pr-3">Role Type</th>
                <th className="py-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {adminData.officerAssignments.map((a) => {
                const user = adminData.staffProfiles.find((u) => u.id === a.user_id);
                const council = snapshot.areaCouncils.find((c) => c.id === a.area_council_id);
                return (
                  <tr key={a.id}>
                    <td className="py-3 pr-3 font-medium text-[var(--text-primary)]">
                      {user?.full_name ?? a.user_id}
                    </td>
                    <td className="py-3 pr-3 text-[var(--text-secondary)]">{council?.name ?? a.area_council_id}</td>
                    <td className="py-3 pr-3 text-xs font-semibold capitalize text-[var(--text-secondary)]">
                      {a.assignment_type}
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            const sb = getSupabaseClient();
                            const { error } = await sb
                              .from('officer_assignments')
                              .update({ is_active: !a.is_active })
                              .eq('id', a.id);
                            if (error) throw new Error(error.message);
                          }, 'Officer assignment updated.')
                        }
                        className="min-h-[38px] rounded-lg border border-[var(--border-strong)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-muted)]"
                      >
                        {a.is_active ? 'Active' : 'Inactive'}
                      </button>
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

  if (moduleId === 'backups') {
    const backupAssignments = adminData.officerAssignments.filter((a) => a.assignment_type === 'backup' && a.is_active);
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Backup Officers</h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Activate a backup officer if the primary officer for an Area Council is unavailable.
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-4">
          <select
            value={backupUserId}
            onChange={(e) => setBackupUserId(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            <option value="">Select backup officer</option>
            {backupAssignments.map((a) => {
              const u = adminData.staffProfiles.find((s) => s.id === a.user_id);
              const ac = snapshot.areaCouncils.find((c) => c.id === a.area_council_id);
              return (
                <option key={a.id} value={a.user_id}>
                  {u?.full_name ?? a.user_id} ({ac?.short_name})
                </option>
              );
            })}
          </select>
          <select
            value={backupCouncilId}
            onChange={(e) => setBackupCouncilId(e.target.value)}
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
            value={backupReason}
            onChange={(e) => setBackupReason(e.target.value)}
            placeholder="Reason for activation"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          />
          <button
            type="button"
            disabled={busy || !backupUserId}
            onClick={() =>
              void runAction(
                () =>
                  activateBackupOfficerRpc({
                    environment: env,
                    backupOfficerId: backupUserId,
                    areaCouncilId: backupCouncilId,
                    reason: backupReason || 'Administrator backup activation',
                  }),
                'Backup officer activated.'
              )
            }
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
          >
            <UserCheck className="h-4 w-4" />
            Activate Backup
          </button>
        </div>

        <div className="mt-6 space-y-2.5 text-sm">
          {adminData.backupActivations.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">No backup activations recorded.</p>
          ) : (
            adminData.backupActivations.map((b) => {
              const u = adminData.staffProfiles.find((s) => s.id === b.backup_officer_id);
              const ac = snapshot.areaCouncils.find((c) => c.id === b.area_council_id);
              return (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] p-4"
                >
                  <div>
                    <strong className="text-[var(--text-primary)]">{u?.full_name ?? b.backup_officer_id}</strong> ·{' '}
                    <span className="text-[var(--text-secondary)]">{ac?.name}</span>
                    <div className="mt-0.5 text-xs text-[var(--text-muted)]">{b.reason}</div>
                  </div>
                  <button
                    type="button"
                    disabled={busy || !b.is_active}
                    onClick={() =>
                      void runAction(async () => {
                        const sb = getSupabaseClient();
                        const { error } = await sb
                          .from('backup_officer_activations')
                          .update({ is_active: false, deactivated_at: new Date().toISOString() })
                          .eq('id', b.id);
                        if (error) throw new Error(error.message);
                      }, 'Backup activation ended.')
                    }
                    className="min-h-[40px] rounded-lg border border-[var(--border-strong)] px-3.5 text-xs font-semibold disabled:opacity-40"
                  >
                    {b.is_active ? 'End Activation' : 'Ended'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>
    );
  }

  if (moduleId === 'permissions') {
    const delegatablePerms = adminData.permissionDefs.filter((p) => !p.super_admin_only);
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">Custom Permissions</h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Grant or remove specific permissions for individual staff members (such as updating registered voter counts).
        </p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={permUserId || adminData.staffProfiles[0]?.id || ''}
            onChange={(e) => setPermUserId(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            {adminData.staffProfiles.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name}
              </option>
            ))}
          </select>
          <select
            value={permKey}
            onChange={(e) => setPermKey(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            {delegatablePerms.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <select
            value={permGrant ? 'grant' : 'revoke'}
            onChange={(e) => setPermGrant(e.target.value === 'grant')}
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          >
            <option value="grant">Allow Permission</option>
            <option value="revoke">Remove Permission</option>
          </select>
          <input
            type="text"
            value={permReason}
            onChange={(e) => setPermReason(e.target.value)}
            placeholder="Reason (optional)"
            className="min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)]"
          />
          <button
            type="button"
            disabled={busy || !adminData.staffProfiles.length}
            onClick={() =>
              void runAction(
                () =>
                  setUserPermissionOverrideRpc({
                    targetUserId: permUserId || adminData.staffProfiles[0].id,
                    permissionKey: permKey,
                    isGranted: permGrant,
                    reason: permReason || 'Administrator permission update',
                  }),
                'Custom permission saved.'
              )
            }
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#008753] px-4 text-sm font-semibold text-white hover:bg-[#064E3B]"
          >
            <Shield className="h-4 w-4" />
            Save
          </button>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <th className="py-2 pr-3">Staff Member</th>
                <th className="py-2 pr-3">Permission</th>
                <th className="py-2 pr-3">Setting</th>
                <th className="py-2">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {adminData.permissionOverrides.map((o) => {
                const u = adminData.staffProfiles.find((s) => s.id === o.user_id);
                const def = adminData.permissionDefs.find((d) => d.key === o.permission_key);
                return (
                  <tr key={o.id}>
                    <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">{u?.full_name ?? o.user_id}</td>
                    <td className="py-2.5 pr-3 text-xs text-[var(--text-secondary)]">
                      {def?.label ?? o.permission_key}
                    </td>
                    <td className="py-2.5 pr-3 text-xs font-semibold">
                      {o.is_granted ? 'Allowed' : 'Removed'}
                    </td>
                    <td className="py-2.5 text-xs text-[var(--text-muted)]">{o.reason ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    );
  }

  if (moduleId === 'incidents_admin') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          Incident Reports ({snapshot.incidents.length})
        </h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Confirm verified field reports or hide dismissed reports from public view.
        </p>
        {snapshot.incidents.length === 0 ? (
          <p className="mt-5 text-sm text-[var(--text-muted)]">No incident reports recorded yet.</p>
        ) : (
          <div className="mt-5 space-y-3 text-sm">
            {snapshot.incidents.map((inc) => {
              const ac = snapshot.areaCouncils.find((c) => c.id === inc.area_council_id);
              return (
                <div key={inc.id} className="rounded-xl border border-[var(--border-subtle)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[var(--text-primary)]">
                      {ac?.name} · {inc.category}
                    </span>
                    <span className="font-data text-xs text-[var(--text-muted)]">
                      {new Date(inc.reported_at).toLocaleString('en-NG')}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-[var(--text-primary)]">{inc.sanitised_public_description}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    {inc.confirmation_status !== 'confirmed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(async () => {
                            const sb = getSupabaseClient();
                            const { error } = await sb
                              .from('incident_reports')
                              .update({ confirmation_status: 'confirmed', confirmed_at: new Date().toISOString() })
                              .eq('id', inc.id);
                            if (error) throw new Error(error.message);
                          }, 'Incident marked as Confirmed.')
                        }
                        className="min-h-[40px] rounded-lg bg-[#008753] px-3.5 text-xs font-semibold text-white hover:bg-[#064E3B]"
                      >
                        Mark Confirmed
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void runAction(async () => {
                          const sb = getSupabaseClient();
                          const { error } = await sb
                            .from('incident_reports')
                            .update({ confirmation_status: 'dismissed', is_published: false })
                            .eq('id', inc.id);
                          if (error) throw new Error(error.message);
                        }, 'Incident removed from public updates.')
                      }
                      className="min-h-[40px] rounded-lg border border-red-300 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-300 dark:hover:bg-red-950/40"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  if (moduleId === 'audit') {
    const slice = adminData.auditLogs.slice(auditPage * auditPageSize, (auditPage + 1) * auditPageSize);
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          Activity &amp; Audit Log ({adminData.auditLogs.length})
        </h2>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Permanent record of submissions, approvals, declarations, and configuration changes.
        </p>
        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <th className="py-2 pr-3">Date &amp; Time</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {slice.map((a) => (
                <tr key={a.id}>
                  <td className="font-data py-2.5 pr-3 text-xs whitespace-nowrap text-[var(--text-muted)]">
                    {new Date(a.created_at).toLocaleString('en-NG')}
                  </td>
                  <td className="py-2.5 pr-3 text-xs font-semibold capitalize text-[var(--text-secondary)]">
                    {a.action.replace(/_/g, ' ')}
                  </td>
                  <td className="py-2.5 text-sm text-[var(--text-primary)]">{a.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {adminData.auditLogs.length > auditPageSize && (
          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={auditPage === 0}
              onClick={() => setAuditPage((p) => Math.max(0, p - 1))}
              className="min-h-[40px] rounded-lg border border-[var(--border-strong)] px-3.5 text-xs font-semibold disabled:opacity-50"
            >
              Previous
            </button>
            <span className="font-data px-2 text-xs text-[var(--text-muted)]">Page {auditPage + 1}</span>
            <button
              type="button"
              disabled={(auditPage + 1) * auditPageSize >= adminData.auditLogs.length}
              onClick={() => setAuditPage((p) => p + 1)}
              className="min-h-[40px] rounded-lg border border-[var(--border-strong)] px-3.5 text-xs font-semibold disabled:opacity-50"
            >
              Next
            </button>
          </div>
        )}
      </section>
    );
  }

  if (moduleId === 'database_backups') {
    return (
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
        <div className="flex items-center gap-2.5">
          <Database className="h-5 w-5 text-[#008753] dark:text-[#34D399]" />
          <h2 className="text-lg font-bold text-[var(--text-primary)]">Database Backups</h2>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
          Download a complete JSON snapshot of all live 2027 election data (results, parties, candidates, incidents, and audit history). Passwords and private tokens are never included.
        </p>
        {isSuperAdmin ? (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction(async () => {
                const payload = await exportApplicationBackupRpc();
                const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `fct-ecc-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
                a.click();
                URL.revokeObjectURL(url);
              }, 'Backup file downloaded successfully.')
            }
            className="mt-5 inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#064E3B] px-5 text-sm font-semibold text-white hover:bg-[#008753] disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Download Election Backup (.json)
          </button>
        ) : (
          <p className="mt-4 text-sm font-semibold text-red-700 dark:text-red-400">
            Only Super Administrators can export database backups.
          </p>
        )}
      </section>
    );
  }

  if (moduleId === 'demo_mode') {
    return (
      <>
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">Practice Mode (Demo)</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-muted)]">
            Use Practice Mode to train officers safely before election day. Practice data is completely separate from the live 2027 election and never appears on the public dashboard.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onSwitchEnvironment(env === 'demo' ? 'production' : 'demo')}
              className="min-h-[48px] rounded-xl bg-[#007A4D] px-5 text-sm font-semibold text-white hover:bg-[#064E3B]"
            >
              {env === 'demo' ? 'Return to Live Election' : 'Switch to Practice Mode'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction(async () => {
                  await seedDemoPracticeResultsRpc();
                  if (env !== 'demo') onSwitchEnvironment('demo');
                }, 'Fictional practice results loaded into Practice Mode. Live election data is untouched.')
              }
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[#007A4D] bg-[#F4FAF6] px-5 text-sm font-semibold text-[#064E3B] hover:bg-[#E7F4EC] disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              Load Fictional Practice Results
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmResetDemo(true)}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-amber-400 bg-amber-50 px-5 text-sm font-semibold text-amber-950 hover:bg-amber-100"
            >
              <RotateCcw className="h-4 w-4" />
              Reset Practice Data
            </button>
          </div>
        </section>

        <ConfirmDialog
          isOpen={confirmResetDemo}
          title="Reset all practice data?"
          description="This will clear all practice submissions, declarations, and incidents in Practice Mode. Your live 2027 election data will not be touched."
          confirmLabel="Yes, Reset Practice Data"
          tone="danger"
          busy={busy}
          onCancel={() => setConfirmResetDemo(false)}
          onConfirm={() => {
            setConfirmResetDemo(false);
            void runAction(
              () => resetDemoEnvironmentRpc(),
              'Practice Mode data has been reset. Live election data is untouched.'
            );
          }}
        />
      </>
    );
  }

  // Application Settings
  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-card)] p-6">
      <h2 className="text-lg font-bold text-[var(--text-primary)]">App Settings</h2>
      <p className="mt-1 text-sm text-[var(--text-muted)]">
        Adjust session timeouts, TV display timing, incident categories, and the public disclaimer text.
      </p>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-[var(--text-primary)]">
            Automatic Sign-Out After Inactivity (minutes)
          </label>
          <input
            type="number"
            min={5}
            max={480}
            value={inactivityMin}
            onChange={(e) => setInactivityMin(e.target.value)}
            className="font-data mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-base text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[var(--text-primary)]">
            TV View Slide Rotation (seconds)
          </label>
          <input
            type="number"
            min={5}
            max={120}
            value={tvIntervalSec}
            onChange={(e) => setTvIntervalSec(e.target.value)}
            className="font-data mt-1.5 min-h-[46px] w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 text-base text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[var(--text-primary)]">
            Incident Categories (one per line)
          </label>
          <textarea
            rows={6}
            value={incidentCats}
            onChange={(e) => setIncidentCats(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[var(--text-primary)]">
            Public Disclaimer Notice
          </label>
          <textarea
            rows={6}
            value={disclaimerText}
            onChange={(e) => setDisclaimerText(e.target.value)}
            className="mt-1.5 w-full rounded-xl border border-[var(--border-strong)] bg-[var(--surface-card)] px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
          />
        </div>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void runAction(async () => {
            const sb = getSupabaseClient();
            const parsedCats = incidentCats
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean);
            const { error } = await sb
              .from('application_settings')
              .update({
                inactivity_timeout_minutes: Math.min(480, Math.max(5, parseInt(inactivityMin, 10) || 30)),
                tv_rotation_interval_seconds: Math.min(120, Math.max(5, parseInt(tvIntervalSec, 10) || 15)),
                incident_categories: parsedCats,
                public_disclaimer: disclaimerText.trim(),
                updated_at: new Date().toISOString(),
              })
              .eq('id', 1);
            if (error) throw new Error(error.message);
          }, 'Settings saved.')
        }
        className="mt-5 inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#008753] px-5 text-sm font-semibold text-white hover:bg-[#064E3B] disabled:opacity-50"
      >
        <Save className="h-4 w-4" />
        Save Settings
      </button>
    </section>
  );
};
