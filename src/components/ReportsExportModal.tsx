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
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl border border-[#DEE7E2] bg-white p-4 sm:rounded-xl sm:p-5">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DEE7E2] sm:hidden" aria-hidden="true" />

        <div className="flex items-center justify-between gap-3 border-b border-[#DEE7E2] pb-3 no-print">
          <h2 id="reports-modal-title" className="text-[17px] font-semibold text-[#14251F]">
            Reports &amp; exports
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#64766D] hover:bg-[#F6F8F7]"
            aria-label="Close reports modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Clean 3-Filter Layout: Election, Area Council, Report Type */}
        <div className="mt-3.5 grid gap-3 sm:grid-cols-3 no-print">
          <div>
            <label htmlFor="rep-contest" className="block text-[12px] font-medium text-[#64766D]">
              Election
            </label>
            <select
              id="rep-contest"
              value={filters.contestId}
              onChange={(e) => setFilters((f) => ({ ...f, contestId: e.target.value }))}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-2.5 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
            >
              <option value="">All elections</option>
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
            <label htmlFor="rep-council" className="block text-[12px] font-medium text-[#64766D]">
              Area council
            </label>
            <select
              id="rep-council"
              value={filters.areaCouncilId}
              onChange={(e) => setFilters((f) => ({ ...f, areaCouncilId: e.target.value }))}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-2.5 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
            >
              <option value="">All six area councils</option>
              {snapshot.areaCouncils.map((ac) => (
                <option key={ac.id} value={ac.id}>
                  {ac.short_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-type" className="block text-[12px] font-medium text-[#64766D]">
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
              className="mt-1 min-h-[40px] w-full rounded-lg border border-[#DEE7E2] bg-white px-2.5 text-[13px] text-[#14251F] focus:border-[#075B43] focus:outline-none"
            >
              <option value="public_summary">Summary report</option>
              {isAdmin && <option value="restricted_detailed">Detailed report (Admin)</option>}
            </select>
          </div>
        </div>

        {/* Export Actions: PDF, Excel, CSV, Print */}
        <div className="mt-4 flex flex-wrap gap-2 border-y border-[#DEE7E2] py-3.5 no-print">
          <button
            type="button"
            onClick={() => void exportReportToPdf(compiled)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#075B43] px-3.5 text-[13px] font-medium text-white hover:bg-[#054533]"
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            onClick={() => void exportReportToExcel(compiled)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#075B43] bg-white px-3.5 text-[13px] font-medium text-[#075B43] hover:bg-[#F6F8F7]"
          >
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => void exportReportToCsv(compiled)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DEE7E2] bg-white px-3.5 text-[13px] font-medium text-[#14251F] hover:border-[#075B43]"
          >
            <FileText className="h-4 w-4 text-[#075B43]" aria-hidden="true" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DEE7E2] bg-white px-3.5 text-[13px] font-medium text-[#14251F] hover:border-[#075B43]"
          >
            <Printer className="h-4 w-4 text-[#075B43]" aria-hidden="true" />
            <span>Print</span>
          </button>
        </div>

        {/* Timestamped Compact Preview */}
        <div className="mt-3.5 space-y-2.5 text-[12px]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <strong className="text-[13px] text-[#14251F]">{compiled.reportTitle}</strong>
            <span className="font-data text-[#64766D]">
              Generated {compiled.generatedAt} · {compiled.summaryRows.length} rows
            </span>
          </div>
          <p className="text-[#64766D]">Provisional results are subject to official declaration by INEC.</p>

          <div className="overflow-x-auto rounded-lg border border-[#DEE7E2]">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#DEE7E2] bg-[#F6F8F7] text-[#64766D]">
                  <th className="px-3 py-2 font-medium">Election</th>
                  <th className="px-3 py-2 font-medium">Area council</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 text-right font-medium">Valid votes</th>
                  <th className="px-3 py-2 text-right font-medium">Turnout</th>
                  <th className="px-3 py-2 font-medium">Leading</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DEE7E2]">
                {compiled.summaryRows.slice(0, 30).map((row, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 font-medium text-[#14251F]">{row.contest}</td>
                    <td className="px-3 py-2 text-[#14251F]">{row.areaCouncil}</td>
                    <td className="px-3 py-2 text-[#64766D]">{row.status}</td>
                    <td className="font-data px-3 py-2 text-right text-[#14251F]">
                      {row.validVotes !== null ? row.validVotes.toLocaleString('en-NG') : '—'}
                    </td>
                    <td className="font-data px-3 py-2 text-right text-[#14251F]">{row.turnout}</td>
                    <td className="px-3 py-2 text-[#14251F]">{row.leadingCandidate}</td>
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
