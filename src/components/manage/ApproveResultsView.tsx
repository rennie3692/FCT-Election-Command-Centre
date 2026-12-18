import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  FileWarning,
  GitCompareArrows,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AdminWorkspaceData } from '../../lib/api';
import type { DashboardSnapshot } from '../../types/election';
import { AdminIntegrityModules } from '../admin/AdminIntegrityModules';

interface ApproveResultsViewProps {
  snapshot: DashboardSnapshot;
  adminData: AdminWorkspaceData;
  onRefresh: () => Promise<void>;
}

type ApprovalTab =
  | 'pending_approval'
  | 'corrections'
  | 'conflicts'
  | 'inconsistent'
  | 'submissions'
  | 'declarations';

export const ApproveResultsView: React.FC<ApproveResultsViewProps> = ({
  snapshot,
  adminData,
  onRefresh,
}) => {
  const pendingApprovalCount = adminData.submissions.filter((s) => s.status === 'pending_approval').length;
  const pendingCorrections = adminData.corrections.filter((c) => c.status === 'pending').length;
  const openConflicts = adminData.conflicts.filter((c) => c.status === 'open').length;
  const flaggedCount = adminData.submissions.filter((s) => s.status === 'flagged_inconsistent').length;

  const defaultTab: ApprovalTab =
    pendingApprovalCount > 0
      ? 'pending_approval'
      : pendingCorrections > 0
        ? 'corrections'
        : openConflicts > 0
          ? 'conflicts'
          : flaggedCount > 0
            ? 'inconsistent'
            : 'submissions';

  const [activeTab, setActiveTab] = useState<ApprovalTab>(defaultTab);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const tabs: Array<{
    id: ApprovalTab;
    label: string;
    count?: number;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'pending_approval', label: 'Pending approval', count: pendingApprovalCount, icon: ClipboardCheck },
    { id: 'submissions', label: 'Approved and verified', icon: ShieldCheck },
    { id: 'corrections', label: 'Corrections', count: pendingCorrections, icon: AlertTriangle },
    { id: 'conflicts', label: 'Conflicts', count: openConflicts, icon: GitCompareArrows },
    { id: 'inconsistent', label: 'Flagged', count: flaggedCount, icon: FileWarning },
    { id: 'declarations', label: 'Official declarations', icon: Award },
  ];

  const totalPending = pendingApprovalCount + pendingCorrections + openConflicts + flaggedCount;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-[#202B26]">Approve results</h1>
          <p className="mt-0.5 text-[13px] text-[#66736D]">
            Review officer submissions, verify monitoring figures, and record official INEC declarations.
          </p>
        </div>
        {totalPending === 0 && (
          <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#247A52]">
            <CheckCircle2 className="h-4 w-4" />
            <span>No items waiting for approval</span>
          </span>
        )}
      </div>

      {/* Category Selector */}
      <div className="flex flex-wrap gap-2 border-b border-[#E2E8E4] pb-3.5" role="tablist">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setNotice(null);
                setActiveTab(tab.id);
              }}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-md border px-3.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'border-[#123C2D] bg-[#123C2D] text-white'
                  : 'border-[#E2E8E4] bg-white text-[#202B26] hover:border-[#123C2D]/50 hover:bg-[#F5F7F6]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
              {tab.count && tab.count > 0 ? (
                <span
                  className={`font-data rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                    active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {tab.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-[13px] font-medium ${
            notice.type === 'error'
              ? 'border-[#DC2626]/30 bg-red-50 text-[#DC2626]'
              : 'border-[#247A52]/30 bg-[#F5F7F6] text-[#123C2D]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="shrink-0 rounded p-1 opacity-75 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <AdminIntegrityModules
        moduleId={activeTab}
        snapshot={snapshot}
        adminData={adminData}
        onRefresh={onRefresh}
        onNotice={(type, text) => setNotice({ type, text })}
        onNavigateModule={(id) => {
          if (
            id === 'pending_approval' ||
            id === 'corrections' ||
            id === 'conflicts' ||
            id === 'inconsistent' ||
            id === 'submissions' ||
            id === 'declarations'
          ) {
            setActiveTab(id);
          }
        }}
      />
    </div>
  );
};
