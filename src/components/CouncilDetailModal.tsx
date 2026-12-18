import React, { useEffect } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { formatPercent, formatVoteNumber, type CouncilResultSummary } from '../lib/calculations';
import type { IncidentReport } from '../types/election';
import { PartyLogo, StatusLabel } from './CivicPrimitives';

interface CouncilDetailModalProps {
  summary: CouncilResultSummary | null;
  contestTitle: string;
  incidents?: IncidentReport[];
  onClose: () => void;
}

export const CouncilDetailModal: React.FC<CouncilDetailModalProps> = ({
  summary,
  contestTitle,
  incidents = [],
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

  const standings = summary.hasAcceptedResult
    ? [...summary.standings].sort((a, b) => b.votes - a.votes || a.ballotOrder - b.ballotOrder)
    : summary.standings;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="council-detail-title"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-[#DEE7E2] bg-white p-4 sm:rounded-xl sm:p-5">
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#DEE7E2] sm:hidden" aria-hidden="true" />

        <div className="flex items-start justify-between gap-3 border-b border-[#DEE7E2] pb-3.5">
          <div className="min-w-0">
            <p className="truncate text-[12px] text-[#64766D]">{contestTitle}</p>
            <h2 id="council-detail-title" className="mt-0.5 text-[18px] font-semibold text-[#14251F]">
              {summary.areaCouncil.name}
            </h2>
            <div className="mt-1.5">
              <StatusLabel status={summary.reportingStatus} />
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#64766D] hover:bg-[#F6F8F7]"
            aria-label="Close area council details"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 4-column Key Statistics */}
        <dl className="mt-3.5 grid grid-cols-2 gap-3 border-b border-[#DEE7E2] pb-3.5 sm:grid-cols-4">
          <div>
            <dt className="text-[12px] text-[#64766D]">Registered</dt>
            <dd className="font-data mt-0.5 text-[16px] font-semibold text-[#14251F]">
              {summary.registeredVoters !== null && summary.registeredVoters > 0
                ? formatVoteNumber(summary.registeredVoters)
                : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-[#64766D]">Accredited</dt>
            <dd className="font-data mt-0.5 text-[16px] font-semibold text-[#14251F]">
              {summary.hasAcceptedResult ? formatVoteNumber(summary.accreditedVoters) : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-[#64766D]">Valid votes</dt>
            <dd className="font-data mt-0.5 text-[16px] font-semibold text-[#14251F]">
              {summary.hasAcceptedResult ? formatVoteNumber(summary.validVotes) : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-[#64766D]">
              {summary.isPartialTurnout ? 'Partial turnout' : 'Turnout'}
            </dt>
            <dd className="font-data mt-0.5 text-[16px] font-semibold text-[#075B43]">
              {summary.hasAcceptedResult ? formatPercent(summary.turnoutPercent) : '—'}
            </dd>
          </div>
        </dl>

        {/* Secondary stats row */}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#64766D]">
          <span>
            Votes cast:{' '}
            <strong className="font-data font-medium text-[#14251F]">
              {summary.hasAcceptedResult ? formatVoteNumber(summary.totalVotesCast) : '—'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Rejected:{' '}
            <strong className="font-data font-medium text-[#14251F]">
              {summary.hasAcceptedResult ? formatVoteNumber(summary.rejectedBallots) : '—'}
            </strong>
          </span>
          {summary.hasAcceptedResult && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Margin:{' '}
                <strong className="font-data font-medium text-[#14251F]">
                  {formatVoteNumber(summary.voteMargin)}
                </strong>
              </span>
            </>
          )}
          {summary.lastUpdatedAt && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-data">
                Updated {new Date(summary.lastUpdatedAt).toLocaleString('en-NG')}
              </span>
            </>
          )}
        </div>

        {summary.isDisputed && (
          <div className="mt-3 rounded-lg border border-[#DC2626]/30 bg-red-50 px-3 py-2 text-[12px] text-[#DC2626]">
            Marked disputed — excluded from overall totals until resolved.
          </div>
        )}

        {/* Party Breakdown */}
        <div className="mt-4">
          <h3 className="text-[13px] font-semibold text-[#14251F]">Party breakdown</h3>

          {standings.length === 0 ? (
            <p className="mt-2 text-[13px] text-[#64766D]">Candidate list pending.</p>
          ) : (
            <div className="mt-2 divide-y divide-[#DEE7E2]">
              {standings.map((st) => (
                <div key={st.candidateId} className="py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <PartyLogo
                        abbreviation={st.partyAbbreviation}
                        name={st.partyName}
                        logoUrl={st.partyLogoUrl}
                        colorHex={st.partyColor}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-[13px] font-semibold text-[#075B43]">
                            {st.partyAbbreviation}
                          </span>
                          <span className="truncate text-[13px] font-medium text-[#14251F]">
                            {st.candidateName}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="font-data shrink-0 text-right">
                      <div className="text-[14px] font-semibold text-[#14251F]">
                        {summary.hasAcceptedResult ? formatVoteNumber(st.votes) : '—'}
                      </div>
                      <div className="text-[11px] text-[#64766D]">
                        {summary.hasAcceptedResult ? formatPercent(st.voteSharePercent) : 'Awaiting'}
                      </div>
                    </div>
                  </div>
                  {summary.hasAcceptedResult && (
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F6F8F7]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(0, st.voteSharePercent ?? 0))}%`,
                          backgroundColor: st.partyColor || '#075B43',
                        }}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Published Incidents for this Area Council */}
        {incidents.length > 0 && (
          <div className="mt-4 border-t border-[#DEE7E2] pt-3.5">
            <h3 className="text-[13px] font-semibold text-[#14251F]">
              Reported incidents ({incidents.length})
            </h3>
            <ul className="mt-2 divide-y divide-[#DEE7E2]">
              {incidents.map((inc) => {
                const confirmed = inc.confirmation_status === 'confirmed';
                return (
                  <li key={inc.id} className="py-2 text-[12px]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[#64766D]">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium text-[#14251F]">{inc.category}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            confirmed ? 'text-[#16845B]' : 'text-[#D97706]'
                          }`}
                        >
                          {confirmed ? (
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <AlertCircle className="h-3 w-3" aria-hidden="true" />
                          )}
                          {confirmed ? 'Confirmed' : 'Reported'}
                        </span>
                      </div>
                      <time className="font-data text-[11px]">
                        {new Date(inc.reported_at).toLocaleString('en-NG')}
                      </time>
                    </div>
                    <p className="mt-1 text-[13px] text-[#14251F]">{inc.sanitised_public_description}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};
