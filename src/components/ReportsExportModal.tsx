import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Printer, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  compileReportData,
  exportReportToCsv,
  exportReportToExcel,
  exportReportToPdf,
  type ReportFilterOptions,
} from '../lib/reports';
import type { DashboardSnapshot, ReportingStatus } from '../types/election';

interface ReportsExportModalProps {
  isOpen: boolean;
  snapshot: DashboardSnapshot;
  onClose: () => void;
}

export const ReportsExportModal: React.FC<ReportsExportModalProps> = ({ isOpen, snapshot, onClose }) => {
  const { isAdmin } = useAuth();
  const [filters, setFilters] = useState<ReportFilterOptions>({
    contestId: '',
    constituencyId: '',
    areaCouncilId: '',
    partyId: '',
    reportingStatus: '',
    reportScope: 'public_summary',
  });

  const compiled = useMemo(() => compileReportData(snapshot, filters), [snapshot, filters]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reports-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-[#D5E2DA] bg-white p-6 shadow-xl dark:border-[#233E34] dark:bg-[#13241E]">
        <div className="flex items-start justify-between gap-4 border-b border-[#D5E2DA] pb-4 dark:border-[#233E34] no-print">
          <div>
            <h2 id="reports-modal-title" className="text-lg font-semibold text-[#11211C]">
              Reports and exports
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#4C635B]">
              Export filtered results, statistics, reporting coverage, and published incidents as Excel, CSV, PDF, or
              printable report. Public reports never include confidential staff data.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#4A645B] hover:bg-[#F5F7F5] dark:hover:bg-[#1C332B]"
            aria-label="Close reports modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Filters */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 no-print">
          <div>
            <label className="block text-xs font-medium">Election Contest</label>
            <select
              value={filters.contestId}
              onChange={(e) => setFilters((f) => ({ ...f, contestId: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#D5E2DA] bg-white px-2.5 py-2 text-xs dark:border-[#233E34] dark:bg-[#0D1915]"
            >
              <option value="">All Enabled Contests</option>
              {snapshot.contests
                .filter((c) => c.is_enabled)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium">Constituency</label>
            <select
              value={filters.constituencyId}
              onChange={(e) => setFilters((f) => ({ ...f, constituencyId: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#D5E2DA] bg-white px-2.5 py-2 text-xs dark:border-[#233E34] dark:bg-[#0D1915]"
            >
              <option value="">All Constituencies</option>
              {snapshot.constituencies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium">Area Council</label>
            <select
              value={filters.areaCouncilId}
              onChange={(e) => setFilters((f) => ({ ...f, areaCouncilId: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#D5E2DA] bg-white px-2.5 py-2 text-xs dark:border-[#233E34] dark:bg-[#0D1915]"
            >
              <option value="">All Six Area Councils</option>
              {snapshot.areaCouncils.map((ac) => (
                <option key={ac.id} value={ac.id}>
                  {ac.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium">Political Party</label>
            <select
              value={filters.partyId}
              onChange={(e) => setFilters((f) => ({ ...f, partyId: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-[#D5E2DA] bg-white px-2.5 py-2 text-xs dark:border-[#233E34] dark:bg-[#0D1915]"
            >
              <option value="">All Participating Parties</option>
              {snapshot.parties.map((p) => (
                <option key={p.id} value={p.id}>
                  #{p.ballot_order} {p.abbreviation} — {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium">Reporting Status</label>
            <select
              value={filters.reportingStatus}
              onChange={(e) =>
                setFilters((f) => ({ ...f, reportingStatus: e.target.value as '' | ReportingStatus }))
              }
              className="mt-1 w-full rounded-lg border border-[#D5E2DA] bg-white px-2.5 py-2 text-xs dark:border-[#233E34] dark:bg-[#0D1915]"
            >
              <option value="">All Statuses</option>
              <option value="not_started">Not Started</option>
              <option value="partial">Partial</option>
              <option value="complete">Complete</option>
              <option value="disputed">Disputed</option>
              <option value="officially_declared">Officially Declared</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium">Report Scope</label>
            <select
              value={filters.reportScope}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  reportScope: e.target.value as 'public_summary' | 'restricted_detailed',
                }))
              }
              className="mt-1 w-full rounded-lg border border-[#D5E2DA] bg-white px-2.5 py-2 text-xs dark:border-[#233E34] dark:bg-[#0D1915]"
            >
              <option value="public_summary">Public Summary Report</option>
              {isAdmin && <option value="restricted_detailed">Restricted Detailed Report (Admin)</option>}
            </select>
          </div>
        </div>

        {/* Export Action Buttons */}
        <div className="mt-5 flex flex-wrap gap-2.5 border-y border-[#D5E2DA] py-4 dark:border-[#233E34] no-print">
          <button
            type="button"
            onClick={() => void exportReportToExcel(compiled)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#007A4D] px-4 py-2 text-xs font-medium text-white hover:bg-[#064E3B]"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Download Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => void exportReportToCsv(compiled)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE6E1] px-4 py-2 text-xs font-medium text-[#11211C] hover:bg-[#F7FAF8]"
          >
            <FileText className="h-4 w-4" />
            Download CSV
          </button>
          <button
            type="button"
            onClick={() => void exportReportToPdf(compiled)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#064E3B] px-4 py-2 text-xs font-medium text-white hover:bg-[#007A4D]"
          >
            <FileText className="h-4 w-4" />
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE6E1] px-4 py-2 text-xs font-medium text-[#11211C] hover:bg-[#F7FAF8]"
          >
            <Printer className="h-4 w-4" />
            Print report
          </button>
        </div>

        {/* Live Printable Preview */}
        <div className="mt-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-sm">{compiled.reportTitle}</strong>
            <span className="tabular-nums text-[#4A645B] dark:text-[#9BB5AA]">
              Generated: {compiled.generatedAt} · {compiled.summaryRows.length} council rows ·{' '}
              {compiled.incidentRows.length} published incidents
            </span>
          </div>
          <p className="text-[11px] text-[#4A645B] dark:text-[#9BB5AA]">{compiled.provisionalNotice}</p>

          <div className="overflow-x-auto rounded-lg border border-[#E5EFE9] dark:border-[#1F372E]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#D5E2DA] bg-[#F5F7F5] text-[#4A645B] dark:border-[#233E34] dark:bg-[#0D1915]">
                  <th className="px-3 py-2">Contest</th>
                  <th className="px-3 py-2">Area Council</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Valid Votes</th>
                  <th className="px-3 py-2 text-right">Turnout</th>
                  <th className="px-3 py-2">Leader</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5EFE9] dark:divide-[#1F372E]">
                {compiled.summaryRows.slice(0, 30).map((row, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 font-medium">{row.contest}</td>
                    <td className="px-3 py-2">{row.areaCouncil}</td>
                    <td className="px-3 py-2">
                      {row.status} ({row.verification})
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {row.validVotes !== null ? row.validVotes.toLocaleString('en-NG') : '—'}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{row.turnout}</td>
                    <td className="px-3 py-2">{row.leadingCandidate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
