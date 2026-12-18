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
import type { DashboardSnapshot } from '../types/election';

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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reports-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-t-xl border border-[#E2E8E4] bg-white p-4 sm:rounded-lg sm:p-5">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#E2E8E4] sm:hidden" aria-hidden="true" />

        <div className="flex items-center justify-between gap-3 border-b border-[#E2E8E4] pb-3 no-print">
          <h2 id="reports-modal-title" className="text-[16px] font-semibold text-[#202B26]">
            Reports &amp; exports
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md text-[#66736D] hover:bg-[#F5F7F6]"
            aria-label="Close reports modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Clean Filter Layout: Contest, Area Council, Reporting Status, Report Type */}
        <div className="mt-3.5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 no-print">
          <div>
            <label htmlFor="rep-contest" className="block text-[12px] font-medium text-[#66736D]">
              Election contest
            </label>
            <select
              id="rep-contest"
              value={filters.contestId}
              onChange={(e) => setFilters((f) => ({ ...f, contestId: e.target.value }))}
              className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] bg-white px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
            >
              <option value="">All contests</option>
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
            <label htmlFor="rep-council" className="block text-[12px] font-medium text-[#66736D]">
              Area Council
            </label>
            <select
              id="rep-council"
              value={filters.areaCouncilId}
              onChange={(e) => setFilters((f) => ({ ...f, areaCouncilId: e.target.value }))}
              className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] bg-white px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
            >
              <option value="">All six Area Councils</option>
              {snapshot.areaCouncils.map((ac) => (
                <option key={ac.id} value={ac.id}>
                  {ac.short_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-status" className="block text-[12px] font-medium text-[#66736D]">
              Reporting status
            </label>
            <select
              id="rep-status"
              value={filters.reportingStatus}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  reportingStatus: e.target.value as ReportFilterOptions['reportingStatus'],
                }))
              }
              className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] bg-white px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
            >
              <option value="">All statuses</option>
              <option value="not_started">Not started</option>
              <option value="partial">Partial</option>
              <option value="complete">Complete</option>
              <option value="disputed">Disputed</option>
              <option value="officially_declared">Officially declared</option>
            </select>
          </div>

          <div>
            <label htmlFor="rep-type" className="block text-[12px] font-medium text-[#66736D]">
              Report type
            </label>
            <select
              id="rep-type"
              value={filters.reportScope}
              onChange={(e) =>
                setFilters((f) => ({
                  ...f,
                  reportScope: e.target.value as 'public_summary' | 'restricted_detailed',
                }))
              }
              className="mt-1 min-h-[38px] w-full rounded-md border border-[#E2E8E4] bg-white px-2.5 text-[13px] text-[#202B26] focus:border-[#123C2D] focus:outline-none"
            >
              <option value="public_summary">Summary report</option>
              {isAdmin && <option value="restricted_detailed">Detailed report (Admin)</option>}
            </select>
          </div>
        </div>

        {/* Export Actions: PDF, Excel, CSV, Print */}
        <div className="mt-4 flex flex-wrap gap-2 border-y border-[#E2E8E4] py-3 no-print">
          <button
            type="button"
            onClick={() => void exportReportToPdf(compiled)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-[#123C2D] px-3.5 text-[13px] font-medium text-white hover:bg-[#0D2C21]"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void exportReportToExcel(compiled)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#123C2D] bg-white px-3.5 text-[13px] font-medium text-[#123C2D] hover:bg-[#F5F7F6]"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => void exportReportToCsv(compiled)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3.5 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D]"
          >
            <FileText className="h-4 w-4 text-[#123C2D]" aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-[#E2E8E4] bg-white px-3.5 text-[13px] font-medium text-[#202B26] hover:border-[#123C2D]"
          >
            <Printer className="h-4 w-4 text-[#123C2D]" aria-hidden="true" />
            <span>Print</span>
          </button>
        </div>

        {/* Timestamped Compact Preview */}
        <div className="mt-3.5 space-y-2.5 text-[12px]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <strong className="text-[13px] text-[#202B26]">{compiled.reportTitle}</strong>
            <span className="font-data text-[#66736D]">
              Generated {compiled.generatedAt} · {compiled.summaryRows.length} rows
            </span>
          </div>
          <p className="text-[#66736D]">Provisional results are subject to official declaration by INEC.</p>

          <div className="overflow-x-auto rounded-md border border-[#E2E8E4]">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#E2E8E4] bg-[#F5F7F6] text-[#66736D]">
                  <th className="px-3 py-2 font-medium">Election</th>
                  <th className="px-3 py-2 font-medium">Area Council</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 text-right font-medium">Valid votes</th>
                  <th className="px-3 py-2 text-right font-medium">Turnout</th>
                  <th className="px-3 py-2 font-medium">Leading</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E4]">
                {compiled.summaryRows.slice(0, 30).map((row, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 font-medium text-[#202B26]">{row.contest}</td>
                    <td className="px-3 py-2 text-[#202B26]">{row.areaCouncil}</td>
                    <td className="px-3 py-2 text-[#66736D]">{row.status}</td>
                    <td className="font-data px-3 py-2 text-right text-[#202B26]">
                      {row.validVotes !== null ? row.validVotes.toLocaleString('en-NG') : '—'}
                    </td>
                    <td className="font-data px-3 py-2 text-right text-[#202B26]">{row.turnout}</td>
                    <td className="px-3 py-2 text-[#202B26]">{row.leadingCandidate}</td>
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
