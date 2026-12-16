import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { formatPercent, formatVoteNumber, type CouncilResultSummary } from '../lib/calculations';
import { PartyLogo, StatusLabel } from './CivicPrimitives';

interface CouncilDetailModalProps {
  summary: CouncilResultSummary | null;
  contestTitle: string;
  onClose: () => void;
}

export const CouncilDetailModal: React.FC<CouncilDetailModalProps> = ({
  summary,
  contestTitle,
  onClose,
}) => {
  useEffect(() => {
    if (!summary) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [summary, onClose]);

  if (!summary) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="council-detail-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-[#DCE6E1] bg-white p-6 shadow-2xl sm:rounded-2xl dark:border-[#21372F] dark:bg-[#12201B]">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DCE6E1] sm:hidden dark:bg-[#21372F]" aria-hidden="true" />

        <div className="flex items-start justify-between gap-4 border-b border-[#E6EFEA] pb-4 dark:border-[#1B3028]">
          <div>
            <p className="text-xs font-medium text-[#4C635B] dark:text-[#9CB2A8]">{contestTitle}</p>
            <h2 id="council-detail-title" className="mt-1 text-xl font-semibold tracking-tight text-[#11211C]">
              {summary.areaCouncil.name}
            </h2>
            <div className="mt-2">
              <StatusLabel
                status={summary.reportingStatus}
                verificationLabel={summary.verificationLabel}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] -mr-2 -mt-2 items-center justify-center rounded-xl text-[#4C635B] hover:bg-[#F2F6F4]"
            aria-label="Close area council details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Clean 4-column unboxed stat strip */}
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-b border-[#E6EFEA] pb-5 sm:grid-cols-4">
          <div>
            <dt className="text-xs text-[#4C635B]">Registered voters</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-[#11211C]">
              {formatVoteNumber(summary.registeredVoters)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#4C635B]">Accredited voters</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-[#11211C]">
              {formatVoteNumber(summary.accreditedVoters)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#4C635B]">Valid votes</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-[#11211C]">
              {formatVoteNumber(summary.validVotes)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#4C635B]">
              {summary.isPartialTurnout ? 'Partial turnout' : 'Turnout'}
            </dt>
            <dd className="mt-1 text-lg font-bold tabular-nums text-[#007A4D]">
              {formatPercent(summary.turnoutPercent)}
            </dd>
          </div>
        </dl>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4C635B]">
          <span>
            Votes cast:{' '}
            <strong className="font-semibold tabular-nums text-[#11211C]">
              {formatVoteNumber(summary.totalVotesCast)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Rejected ballots:{' '}
            <strong className="font-semibold tabular-nums text-[#11211C]">
              {formatVoteNumber(summary.rejectedBallots)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Lead margin:{' '}
            <strong className="font-semibold tabular-nums text-[#11211C]">
              {formatVoteNumber(summary.voteMargin)}
            </strong>
          </span>
          {summary.lastUpdatedAt && (
            <>
              <span aria-hidden="true">·</span>
              <span>Updated {new Date(summary.lastUpdatedAt).toLocaleString('en-NG')}</span>
            </>
          )}
        </div>

        {summary.isDisputed && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
            This area council is marked as <strong className="font-semibold">disputed</strong>. Its figures are shown here for transparency but
            are excluded from the overall totals until resolved.
          </div>
        )}

        <div className="mt-6">
          <h3 className="text-sm font-semibold text-[#11211C]">
            All participating parties (ballot order)
          </h3>

          {summary.standings.length === 0 ? (
            <p className="mt-3 text-sm text-[#4C635B] dark:text-[#9CB2A8]">
              No candidates have been published for this election yet.
            </p>
          ) : (
            <div className="mt-3 divide-y divide-[#E6EFEA] dark:divide-[#1B3028]">
              {summary.standings.map((st) => (
                <div key={st.candidateId} className="py-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <PartyLogo
                        abbreviation={st.partyAbbreviation}
                        name={st.partyName}
                        logoUrl={st.partyLogoUrl}
                        colorHex={st.partyColor}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[#11211C] dark:text-[#F0F5F2]">
                          {st.partyAbbreviation} · {st.candidateName}
                        </div>
                        <div className="truncate text-xs text-[#4C635B] dark:text-[#9CB2A8]">
                          {st.partyName}
                          {st.runningMateName ? ` · Running mate: ${st.runningMateName}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-base font-bold text-[#11211C] dark:text-[#F0F5F2]">
                        {summary.hasAcceptedResult ? formatVoteNumber(st.votes) : '—'}
                      </div>
                      <div className="text-xs text-[#4C635B] dark:text-[#9CB2A8]">
                        {summary.hasAcceptedResult ? formatPercent(st.voteSharePercent) : 'Awaiting'}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E6EFEA] dark:bg-[#1B3028]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(0, st.voteSharePercent ?? 0))}%`,
                        backgroundColor: st.partyColor || '#007A4D',
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
