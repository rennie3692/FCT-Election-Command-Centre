import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  KeyRound,
  Lock,
  UserCheck,
  UserCog,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  createStaffAccountApi,
  fetchBootstrapStatus,
  manageStaffAccountRpc,
  resetStaffPasswordApi,
  type AdminWorkspaceData,
} from '../../lib/api';
import { formatUserFriendlyError } from '../../lib/feedback';
import type { AppEnvironment, DashboardSnapshot, UserRoleCode } from '../../types/election';
import { ConfirmDialog } from '../CivicPrimitives';
import { AdminGovernanceModules } from '../admin/AdminGovernanceModules';

interface ManageStaffViewProps {
  snapshot: DashboardSnapshot;
  adminData: AdminWorkspaceData;
  onRefresh: () => Promise<void>;
  onSwitchEnvironment: (env: AppEnvironment) => void;
}

type StaffTab = 'accounts' | 'assignments' | 'backups' | 'permissions';

const ROLE_LABELS: Record<string, string> = {
  public_viewer: 'Public Viewer',
  data_entry_officer: 'Data Entry Officer',
  admin: 'Administrator',
  super_admin: 'Super Administrator',
};

export const ManageStaffView: React.FC<ManageStaffViewProps> = ({
  snapshot,
  adminData,
  onRefresh,
  onSwitchEnvironment,
}) => {
  const { isSuperAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState<StaffTab>('accounts');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [serviceRoleReady, setServiceRoleReady] = useState<boolean | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add Staff form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleCode, setRoleCode] = useState<'data_entry_officer' | 'admin' | 'super_admin'>('data_entry_officer');
  const [areaCouncilId, setAreaCouncilId] = useState('');

  // Reset Password inline dialog
  const [resetTarget, setResetTarget] = useState<{ id: string; fullName: string; email: string } | null>(null);
  const [newPassword, setNewPassword] = useState('');

  // Deactivate confirm dialog
  const [deactivateTarget, setDeactivateTarget] = useState<{
    id: string;
    fullName: string;
    email: string;
    roleCode: UserRoleCode;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetchBootstrapStatus()
      .then((res) => {
        if (active) setServiceRoleReady(res.serviceRoleReady);
      })
      .catch(() => {
        if (active) setServiceRoleReady(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (password.length < 8) {
      setNotice({ type: 'error', text: 'Temporary password must be at least 8 characters long.' });
      return;
    }

    setBusy(true);
    try {
      await createStaffAccountApi({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        roleCode,
        areaCouncilId: roleCode === 'data_entry_officer' && areaCouncilId ? areaCouncilId : null,
        environment: snapshot.environment,
      });
      const createdName = fullName.trim();
      setFullName('');
      setEmail('');
      setPassword('');
      setAreaCouncilId('');
      setShowAddForm(false);
      await onRefresh();
      setNotice({
        type: 'success',
        text: `Staff account created for ${createdName}.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not create staff account. Please check the details and try again.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    if (newPassword.length < 8) {
      setNotice({ type: 'error', text: 'New password must be at least 8 characters long.' });
      return;
    }

    setBusy(true);
    setNotice(null);
    try {
      await resetStaffPasswordApi({
        targetUserId: resetTarget.id,
        newPassword,
      });
      setNotice({ type: 'success', text: `Password updated for ${resetTarget.fullName}.` });
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not reset password.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const runAccountAction = async (fn: () => Promise<unknown>, okMsg: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
      await onRefresh();
      setNotice({ type: 'success', text: okMsg });
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Unable to update staff account.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const getAssignedCouncilNames = (userId: string): string[] => {
    const activeAssignments = adminData.officerAssignments.filter(
      (a) => a.user_id === userId && a.environment === snapshot.environment && a.is_active
    );
    return activeAssignments.map(
      (a) => snapshot.areaCouncils.find((c) => c.id === a.area_council_id)?.short_name ?? a.area_council_id
    );
  };

  const unassignedOfficerCount = adminData.staffProfiles.filter(
    (u) =>
      u.is_active &&
      u.role_code === 'data_entry_officer' &&
      getAssignedCouncilNames(u.id).length === 0
  ).length;

  const tabs: Array<{
    id: StaffTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'accounts', label: 'Staff accounts', icon: UserCog },
    {
      id: 'assignments',
      label: 'Area Council assignments',
      icon: CheckSquare,
      badge: unassignedOfficerCount > 0 ? unassignedOfficerCount : undefined,
    },
    { id: 'backups', label: 'Backup officers', icon: UserCheck },
    { id: 'permissions', label: 'Permissions', icon: KeyRound },
  ];

  return (
    <div className="space-y-4">
      {/* Compact 4-tab switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DEE7E2] pb-3">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setNotice(null);
                  setActiveTab(tab.id);
                }}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#075B43] bg-[#075B43] text-white'
                    : 'border-[#DEE7E2] bg-white text-[#14251F] hover:border-[#075B43]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
                {tab.badge ? (
                  <span
                    className={`font-data rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                      active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {activeTab === 'accounts' && serviceRoleReady !== false && (
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#075B43] px-3.5 text-[13px] font-medium text-white hover:bg-[#054533] whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{showAddForm ? 'Close form' : 'Add staff'}</span>
          </button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-[13px] font-medium ${
            notice.type === 'error'
              ? 'border-[#DC2626]/30 bg-red-50 text-[#DC2626]'
              : 'border-[#16845B]/30 bg-white text-[#075B43]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="shrink-0 rounded p-0.5 opacity-75 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {activeTab === 'accounts' ? (
        <div className="space-y-4">
          {/* Optional direct Add Staff form */}
          {showAddForm && (
            <section className="rounded-[10px] border border-[#DEE7E2] bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-semibold text-[#14251F]">Add staff account</h2>
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  aria-label="Close form"
                  className="rounded p-1 text-[#64766D] hover:bg-[#F6F8F7]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleCreateStaff} className="mt-3.5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="new-staff-name" className="block text-[12px] font-medium text-[#14251F]">
                    Full name
                  </label>
                  <input
                    id="new-staff-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Chinedu Okafor"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-3 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="new-staff-email" className="block text-[12px] font-medium text-[#14251F]">
                    Email address
                  </label>
                  <input
                    id="new-staff-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="officer@example.org"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-3 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="new-staff-password" className="block text-[12px] font-medium text-[#14251F]">
                    Temporary password
                  </label>
                  <input
                    id="new-staff-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min. 8 characters"
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-3 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="new-staff-role" className="block text-[12px] font-medium text-[#14251F]">
                    Role
                  </label>
                  <select
                    id="new-staff-role"
                    value={roleCode}
                    onChange={(e) =>
                      setRoleCode(e.target.value as 'data_entry_officer' | 'admin' | 'super_admin')
                    }
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-3 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
                  >
                    <option value="data_entry_officer">Data Entry Officer</option>
                    <option value="admin">Administrator</option>
                    {isSuperAdmin && <option value="super_admin">Super Administrator</option>}
                  </select>
                </div>

                {roleCode === 'data_entry_officer' && (
                  <div>
                    <label htmlFor="new-staff-council" className="block text-[12px] font-medium text-[#14251F]">
                      Area Council (optional)
                    </label>
                    <select
                      id="new-staff-council"
                      value={areaCouncilId}
                      onChange={(e) => setAreaCouncilId(e.target.value)}
                      className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-3 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
                    >
                      <option value="">Assign later</option>
                      {snapshot.areaCouncils.map((ac) => (
                        <option key={ac.id} value={ac.id}>
                          {ac.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#075B43] px-4 text-[13px] font-medium text-white hover:bg-[#054533] disabled:opacity-50"
                  >
                    <span>{busy ? 'Creating...' : 'Create account'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Staff Directory */}
          <section className="rounded-[10px] border border-[#DEE7E2] bg-white p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-[#14251F]">
                Staff directory ({adminData.staffProfiles.length})
              </h2>
              {unassignedOfficerCount > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('assignments')}
                  className="text-[12px] font-medium text-[#D97706] hover:underline"
                >
                  {unassignedOfficerCount} {unassignedOfficerCount === 1 ? 'officer' : 'officers'} awaiting Area Council assignment →
                </button>
              )}
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[#DEE7E2] text-[11px] font-semibold uppercase tracking-wide text-[#64766D]">
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Email</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Area Council</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DEE7E2]">
                  {adminData.staffProfiles.map((u) => {
                    const blockedForAdmin = !isSuperAdmin && u.role_code === 'super_admin';
                    const assignedCouncils = getAssignedCouncilNames(u.id);
                    const isOfficer = u.role_code === 'data_entry_officer';

                    return (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-3 font-medium text-[#14251F] whitespace-nowrap">
                          {u.full_name}
                        </td>
                        <td className="font-data py-2.5 pr-3 text-[12px] text-[#64766D] whitespace-nowrap">
                          {u.email}
                        </td>
                        <td className="py-2.5 pr-3 text-[12px] text-[#14251F] whitespace-nowrap">
                          {ROLE_LABELS[u.role_code] ?? u.role_code}
                        </td>
                        <td className="py-2.5 pr-3 text-[12px] whitespace-nowrap">
                          {u.role_code === 'admin' || u.role_code === 'super_admin' ? (
                            <span className="text-[#64766D]">All councils</span>
                          ) : isOfficer && assignedCouncils.length > 0 ? (
                            <span className="font-medium text-[#14251F]">
                              {assignedCouncils.join(', ')}
                            </span>
                          ) : isOfficer ? (
                            <button
                              type="button"
                              onClick={() => setActiveTab('assignments')}
                              className="font-medium text-[#D97706] hover:underline"
                            >
                              Unassigned
                            </button>
                          ) : (
                            <span className="text-[#64766D]">—</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-[12px] whitespace-nowrap">
                          {u.is_active ? (
                            <span className="font-medium text-[#16845B]">Active</span>
                          ) : (
                            <span className="font-medium text-[#64766D]">Inactive</span>
                          )}
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {blockedForAdmin ? (
                            <span className="text-[12px] text-[#64766D]">Protected</span>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <select
                                aria-label={`Change role for ${u.email}`}
                                value={u.role_code}
                                disabled={busy}
                                onChange={(e) =>
                                  void runAccountAction(
                                    () =>
                                      manageStaffAccountRpc({
                                        targetUserId: u.id,
                                        roleCode: e.target.value as UserRoleCode,
                                        approvalStatus: 'approved',
                                        isActive: u.is_active,
                                      }),
                                    `Updated role for ${u.full_name}.`
                                  )
                                }
                                className="min-h-[34px] rounded-lg border border-[#DEE7E2] bg-white px-2 text-[12px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
                              >
                                <option value="data_entry_officer">Data Entry Officer</option>
                                <option value="admin">Administrator</option>
                                {isSuperAdmin && <option value="super_admin">Super Administrator</option>}
                              </select>

                              {serviceRoleReady !== false && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setResetTarget({ id: u.id, fullName: u.full_name, email: u.email });
                                    setNewPassword('');
                                  }}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DEE7E2] px-2 text-[12px] font-medium text-[#14251F] hover:border-[#075B43] hover:text-[#075B43]"
                                >
                                  <Lock className="h-3 w-3" aria-hidden="true" />
                                  <span>Password</span>
                                </button>
                              )}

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
                                    });
                                  } else {
                                    void runAccountAction(
                                      () =>
                                        manageStaffAccountRpc({
                                          targetUserId: u.id,
                                          roleCode: u.role_code,
                                          approvalStatus: 'approved',
                                          isActive: true,
                                        }),
                                      `Activated ${u.full_name}.`
                                    );
                                  }
                                }}
                                className={`min-h-[34px] rounded-lg border px-2.5 text-[12px] font-medium ${
                                  u.is_active
                                    ? 'border-[#DC2626]/35 text-[#DC2626] hover:bg-red-50'
                                    : 'border-[#075B43] text-[#075B43] hover:bg-[#F6F8F7]'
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

          {/* Reset Password Modal */}
          {resetTarget && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="reset-pwd-title"
            >
              <form
                onSubmit={handleResetPassword}
                className="w-full max-w-md space-y-4 rounded-[12px] border border-[#DEE7E2] bg-white p-5 shadow-xl"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 id="reset-pwd-title" className="text-[16px] font-semibold text-[#14251F]">
                      Reset password
                    </h3>
                    <p className="mt-0.5 text-[13px] text-[#64766D]">
                      Set a new password for {resetTarget.fullName} ({resetTarget.email}).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="rounded p-1 text-[#64766D] hover:bg-[#F6F8F7]"
                    aria-label="Close dialog"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div>
                  <label htmlFor="reset-new-pwd" className="block text-[13px] font-medium text-[#14251F]">
                    New password (min. 8 characters)
                  </label>
                  <input
                    id="reset-new-pwd"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-[#DEE7E2] px-3 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="min-h-[38px] rounded-lg border border-[#DEE7E2] px-3.5 text-[13px] font-medium text-[#14251F]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[38px] rounded-lg bg-[#075B43] px-4 text-[13px] font-medium text-white hover:bg-[#054533] disabled:opacity-50"
                  >
                    {busy ? 'Saving...' : 'Save password'}
                  </button>
                </div>
              </form>
            </div>
          )}

          <ConfirmDialog
            isOpen={Boolean(deactivateTarget)}
            title="Deactivate staff account?"
            description={
              deactivateTarget
                ? `${deactivateTarget.fullName} (${deactivateTarget.email}) will immediately lose access. You can reactivate their account anytime.`
                : ''
            }
            confirmLabel="Deactivate"
            tone="danger"
            busy={busy}
            onCancel={() => setDeactivateTarget(null)}
            onConfirm={() => {
              if (!deactivateTarget) return;
              const target = deactivateTarget;
              setDeactivateTarget(null);
              void runAccountAction(
                () =>
                  manageStaffAccountRpc({
                    targetUserId: target.id,
                    roleCode: target.roleCode,
                    approvalStatus: 'approved',
                    isActive: false,
                  }),
                `Deactivated ${target.fullName}.`
              );
            }}
          />
        </div>
      ) : (
        <AdminGovernanceModules
          moduleId={activeTab}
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
