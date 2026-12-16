import React, { useEffect, useState } from 'react';
import {
  CheckSquare,
  Info,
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
    approvalStatus: 'pending' | 'approved' | 'rejected';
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
      setFullName('');
      setEmail('');
      setPassword('');
      setAreaCouncilId('');
      await onRefresh();
      setNotice({
        type: 'success',
        text: `Staff account created for ${fullName.trim()}. They can sign in right away using /manage.`,
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: formatUserFriendlyError(err, 'Could not create staff account. Please verify the details and try again.'),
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

  const pendingCount = adminData.staffProfiles.filter((u) => u.approval_status === 'pending').length;

  const tabs: Array<{
    id: StaffTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'accounts', label: 'Staff accounts', icon: UserCog, badge: pendingCount },
    { id: 'assignments', label: 'Area Council assignments', icon: CheckSquare },
    { id: 'backups', label: 'Backup officers', icon: UserCheck },
    { id: 'permissions', label: 'Permissions', icon: KeyRound },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#11211C]">Manage Staff</h1>
        <p className="mt-1 text-sm leading-relaxed text-[#4C635B]">
          Create staff accounts, assign Data Entry Officers to Area Councils, reset passwords, and manage permissions without leaving the app.
        </p>
      </div>

      {/* Simple 4-tab switcher */}
      <div className="flex flex-wrap gap-2 border-b border-[#E2EAE5] pb-4">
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
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#007A4D] bg-[#007A4D] text-white'
                  : 'border-[#DCE6E1] bg-white text-[#2B423B] hover:border-[#007A4D]/50 hover:bg-[#F7FAF8]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
              {tab.badge && tab.badge > 0 ? (
                <span
                  className={`font-data rounded-md px-1.5 py-0.5 text-xs font-semibold ${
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

      {activeTab === 'accounts' ? (
        <div className="space-y-6">
          {/* Add New Staff Member Card */}
          <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6">
            <div className="flex items-center gap-2.5">
              <UserPlus className="h-5 w-5 text-[#007A4D]" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-[#11211C]">Add New Staff Member</h2>
            </div>
            <p className="mt-1 text-sm text-[#4C635B]">
              Accounts created here are immediately active and ready to sign in through the Staff Access button.
            </p>

            {serviceRoleReady === false && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  Automatic staff account creation and password resets require the server administration key to be enabled by your system administrator. Approving accounts, changing roles, and deactivating staff already work below.
                </span>
              </div>
            )}

            <form onSubmit={handleCreateStaff} className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="new-staff-name" className="block text-sm font-medium text-[#11211C]">
                  Full name
                </label>
                <input
                  id="new-staff-name"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Chinedu Okafor"
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#C2D4CB] bg-white px-3.5 text-sm text-[#11211C]"
                />
              </div>

              <div>
                <label htmlFor="new-staff-email" className="block text-sm font-medium text-[#11211C]">
                  Email address
                </label>
                <input
                  id="new-staff-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="officer@example.org"
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#C2D4CB] bg-white px-3.5 text-sm text-[#11211C]"
                />
              </div>

              <div>
                <label htmlFor="new-staff-password" className="block text-sm font-medium text-[#11211C]">
                  Temporary password (min 8 chars)
                </label>
                <input
                  id="new-staff-password"
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter temporary password"
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#C2D4CB] bg-white px-3.5 text-sm text-[#11211C]"
                />
              </div>

              <div>
                <label htmlFor="new-staff-role" className="block text-sm font-medium text-[#11211C]">
                  Role
                </label>
                <select
                  id="new-staff-role"
                  value={roleCode}
                  onChange={(e) =>
                    setRoleCode(e.target.value as 'data_entry_officer' | 'admin' | 'super_admin')
                  }
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#C2D4CB] bg-white px-3.5 text-sm text-[#11211C]"
                >
                  <option value="data_entry_officer">Data Entry Officer</option>
                  <option value="admin">Administrator</option>
                  {isSuperAdmin && <option value="super_admin">Super Administrator</option>}
                </select>
              </div>

              {roleCode === 'data_entry_officer' && (
                <div>
                  <label htmlFor="new-staff-council" className="block text-sm font-medium text-[#11211C]">
                    Assign Area Council (optional)
                  </label>
                  <select
                    id="new-staff-council"
                    value={areaCouncilId}
                    onChange={(e) => setAreaCouncilId(e.target.value)}
                    className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#C2D4CB] bg-white px-3.5 text-sm text-[#11211C]"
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
                  disabled={busy || serviceRoleReady === false}
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#007A4D] px-5 text-sm font-medium text-white transition-colors hover:bg-[#064E3B] disabled:opacity-50"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{busy ? 'Creating...' : 'Create Staff Account'}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Existing Staff Directory */}
          <section className="rounded-2xl border border-[#DCE6E1] bg-white p-6">
            <h2 className="text-lg font-semibold text-[#11211C]">
              Staff Directory ({adminData.staffProfiles.length})
            </h2>
            <p className="mt-1 text-sm text-[#4C635B]">
              Change staff roles, reset passwords, or deactivate an account immediately if a device is lost or an officer is reassigned.
            </p>

            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E2EAE5] text-xs font-medium text-[#4C635B]">
                    <th className="py-2.5 pr-3">Name</th>
                    <th className="py-2.5 pr-3">Email</th>
                    <th className="py-2.5 pr-3">Role</th>
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE5]">
                  {adminData.staffProfiles.map((u) => {
                    const blockedForAdmin = !isSuperAdmin && u.role_code === 'super_admin';
                    return (
                      <tr key={u.id}>
                        <td className="py-3 pr-3 font-medium text-[#11211C]">{u.full_name}</td>
                        <td className="font-data py-3 pr-3 text-xs text-[#4C635B]">{u.email}</td>
                        <td className="py-3 pr-3 text-xs text-[#2B423B]">
                          {ROLE_LABELS[u.role_code] ?? u.role_code}
                        </td>
                        <td className="py-3 pr-3 text-xs">
                          {u.approval_status === 'pending' ? (
                            <span className="font-semibold text-amber-700">Pending approval</span>
                          ) : u.is_active ? (
                            <span className="font-semibold text-[#007A4D]">Active</span>
                          ) : (
                            <span className="font-semibold text-[#4C635B]">Inactive</span>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          {blockedForAdmin ? (
                            <span className="text-xs text-[#4C635B]">Protected</span>
                          ) : (
                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
                              {u.approval_status === 'pending' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAccountAction(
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
                                  className="min-h-[38px] rounded-lg bg-[#007A4D] px-3 text-xs font-medium text-white hover:bg-[#064E3B]"
                                >
                                  Approve
                                </button>
                              )}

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
                                        approvalStatus: u.approval_status,
                                        isActive: u.is_active,
                                      }),
                                    `Updated role for ${u.full_name}.`
                                  )
                                }
                                className="min-h-[38px] rounded-lg border border-[#C2D4CB] bg-white px-2.5 text-xs text-[#11211C]"
                              >
                                <option value="public_viewer">Public Viewer</option>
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
                                  className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#DCE6E1] px-2.5 text-xs font-medium text-[#2B423B] hover:border-[#007A4D] hover:text-[#007A4D]"
                                >
                                  <Lock className="h-3.5 w-3.5" />
                                  <span>Reset password</span>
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
                                      approvalStatus: u.approval_status,
                                    });
                                  } else {
                                    void runAccountAction(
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
                                className={`min-h-[38px] rounded-lg border px-3 text-xs font-medium ${
                                  u.is_active
                                    ? 'border-red-300 text-red-700 hover:bg-red-50'
                                    : 'border-[#007A4D] text-[#007A4D] hover:bg-[#F4FAF6]'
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
                className="w-full max-w-md rounded-2xl border border-[#DCE6E1] bg-white p-6 shadow-2xl space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 id="reset-pwd-title" className="text-lg font-semibold text-[#11211C]">
                      Reset Password
                    </h3>
                    <p className="mt-1 text-sm text-[#4C635B]">
                      Set a new password for <strong>{resetTarget.fullName}</strong> ({resetTarget.email}).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="rounded-lg p-1 text-[#4C635B] hover:bg-[#F2F6F4]"
                    aria-label="Close dialog"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div>
                  <label htmlFor="reset-new-pwd" className="block text-sm font-medium text-[#11211C]">
                    New password (at least 8 characters)
                  </label>
                  <input
                    id="reset-new-pwd"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="mt-1.5 min-h-[46px] w-full rounded-xl border border-[#C2D4CB] px-3.5 text-sm text-[#11211C]"
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setResetTarget(null)}
                    className="min-h-[44px] rounded-xl border border-[#DCE6E1] px-4 text-sm font-medium text-[#2B423B]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[44px] rounded-xl bg-[#007A4D] px-5 text-sm font-medium text-white hover:bg-[#064E3B] disabled:opacity-50"
                  >
                    {busy ? 'Saving...' : 'Save New Password'}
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
                ? `${deactivateTarget.fullName} (${deactivateTarget.email}) will immediately lose access to submit results or use management tools. You can reactivate their account anytime.`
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
              void runAccountAction(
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
