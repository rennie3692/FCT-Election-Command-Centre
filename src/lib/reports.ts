import { getApplicationUrl } from './appConfig';
import { calculateContestAggregate, formatPercent, formatVoteNumber } from './calculations';
import type { DashboardSnapshot, ReportingStatus } from '../types/election';

export interface ReportFilterOptions {
  contestId: string; // '' = all enabled contests
  constituencyId: string; // '' = all constituencies
  areaCouncilId: string; // '' = all 6 area councils
  partyId: string; // '' = all parties
  reportingStatus: '' | ReportingStatus;
  reportScope: 'public_summary' | 'restricted_detailed';
}

export interface CompiledReportData {
  generatedAt: string;
  applicationUrl: string;
  environmentLabel: string;
  reportTitle: string;
  disclaimer: string;
  provisionalNotice: string;
  summaryRows: Array<{
    contest: string;
    areaCouncil: string;
    status: string;
    verification: string;
    registeredVoters: number | null;
    accreditedVoters: number | null;
    validVotes: number | null;
    rejectedBallots: number | null;
    totalVotesCast: number | null;
    turnout: string;
    leadingCandidate: string;
    margin: number | null;
    lastUpdated: string;
  }>;
  partyRows: Array<{
    contest: string;
    areaCouncil: string;
    ballotOrder: number;
    partyAbbr: string;
    partyName: string;
    candidateName: string;
    runningMate: string;
    votes: number;
    voteShare: string;
  }>;
  incidentRows: Array<{
    reportedAt: string;
    areaCouncil: string;
    category: string;
    status: string;
    description: string;
  }>;
}

export function compileReportData(
  snapshot: DashboardSnapshot,
  filters: ReportFilterOptions
): CompiledReportData {
  const generatedAt = new Date().toLocaleString('en-NG');
  const enabledContests = snapshot.contests
    .filter((c) => c.is_enabled)
    .filter((c) => !filters.contestId || c.id === filters.contestId)
    .filter((c) => !filters.constituencyId || c.constituency_id === filters.constituencyId)
    .sort((a, b) => a.display_order - b.display_order);

  const summaryRows: CompiledReportData['summaryRows'] = [];
  const partyRows: CompiledReportData['partyRows'] = [];

  for (const contest of enabledContests) {
    const agg = calculateContestAggregate({
      contest,
      areaCouncils: snapshot.areaCouncils,
      contestGeoAssignments: snapshot.contestGeoAssignments,
      parties: snapshot.parties,
      candidates: snapshot.candidates,
      registeredVoters: snapshot.registeredVoters,
      currentResults: snapshot.currentResults,
      declarations: snapshot.declarations,
      selectedPartyId: filters.partyId || null,
    });

    for (const cs of agg.councilSummaries) {
      if (!cs.isApplicable) continue;
      if (filters.areaCouncilId && cs.areaCouncil.id !== filters.areaCouncilId) continue;
      if (filters.reportingStatus && cs.reportingStatus !== filters.reportingStatus) continue;

      const leaderText =
        !cs.hasAcceptedResult
          ? 'Awaiting Results'
          : cs.leadingCandidates.length > 1
            ? `Tied (${cs.leadingCandidates.map((l) => l.partyAbbreviation).join('/')})`
            : cs.leadingCandidates[0]
              ? `${cs.leadingCandidates[0].partyAbbreviation} — ${cs.leadingCandidates[0].candidateName}`
              : '—';

      summaryRows.push({
        contest: contest.title,
        areaCouncil: cs.areaCouncil.name,
        status: cs.reportingStatus.replace(/_/g, ' '),
        verification: cs.verificationLabel ?? 'Unreported',
        registeredVoters: cs.registeredVoters,
        accreditedVoters: cs.accreditedVoters,
        validVotes: cs.validVotes,
        rejectedBallots: cs.rejectedBallots,
        totalVotesCast: cs.totalVotesCast,
        turnout: formatPercent(cs.turnoutPercent),
        leadingCandidate: leaderText,
        margin: cs.voteMargin,
        lastUpdated: cs.lastUpdatedAt ? new Date(cs.lastUpdatedAt).toLocaleString('en-NG') : '—',
      });

      const filteredStandings = cs.standings.filter((st) => !filters.partyId || st.partyId === filters.partyId);
      for (const st of filteredStandings) {
        partyRows.push({
          contest: contest.title,
          areaCouncil: cs.areaCouncil.name,
          ballotOrder: st.ballotOrder,
          partyAbbr: st.partyAbbreviation,
          partyName: st.partyName,
          candidateName: st.candidateName,
          runningMate: st.runningMateName ?? '',
          votes: cs.hasAcceptedResult ? st.votes : 0,
          voteShare: cs.hasAcceptedResult ? formatPercent(st.voteSharePercent) : 'Awaiting',
        });
      }
    }
  }

  const incidentRows = snapshot.incidents
    .filter((inc) => inc.is_published && inc.confirmation_status !== 'dismissed')
    .filter((inc) => !filters.areaCouncilId || inc.area_council_id === filters.areaCouncilId)
    .filter((inc) => !filters.contestId || !inc.contest_id || inc.contest_id === filters.contestId)
    .map((inc) => ({
      reportedAt: new Date(inc.reported_at).toLocaleString('en-NG'),
      areaCouncil: snapshot.areaCouncils.find((ac) => ac.id === inc.area_council_id)?.name ?? 'Area Council',
      category: inc.category,
      status: inc.confirmation_status === 'confirmed' ? 'Confirmed Finding' : 'Reported Incident',
      description: inc.sanitised_public_description,
    }));

  const isDemo = snapshot.environment === 'demo';
  const baseTitle =
    filters.reportScope === 'restricted_detailed'
      ? 'FCT-ECC Restricted Detailed Electoral Monitoring Report'
      : 'FCT-ECC Public Election Summary Report';

  return {
    generatedAt,
    applicationUrl: getApplicationUrl(),
    environmentLabel: isDemo ? 'PRACTICE MODE — FICTIONAL TRAINING DATA (NOT LIVE)' : 'LIVE 2027 MONITORING',
    reportTitle: isDemo ? `[PRACTICE MODE] ${baseTitle}` : baseTitle,
    disclaimer: isDemo
      ? 'PRACTICE MODE REPORT: Contains fictional training data only. Not live election results and not an official INEC platform.'
      : snapshot.settings.public_disclaimer,
    provisionalNotice:
      'Provisional & verified monitoring figures represent independently collated area-council submissions. Only officially declared INEC returns determine official winners.',
    summaryRows,
    partyRows,
    incidentRows,
  };
}

export async function exportReportToExcel(data: CompiledReportData): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const metaSheet = XLSX.utils.aoa_to_sheet([
    ['FCT Election Command Centre (FCT-ECC)'],
    ['Report Title', data.reportTitle],
    ['Environment', data.environmentLabel],
    ['Generated At', data.generatedAt],
    ...(data.applicationUrl ? [['Platform URL', data.applicationUrl]] : []),
    ['Disclaimer', data.disclaimer],
    ['Provisional Notice', data.provisionalNotice],
  ]);
  XLSX.utils.book_append_sheet(wb, metaSheet, 'Report Info');

  const summarySheet = XLSX.utils.json_to_sheet(data.summaryRows);
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Area Council Results');

  const partySheet = XLSX.utils.json_to_sheet(data.partyRows);
  XLSX.utils.book_append_sheet(wb, partySheet, 'Party Breakdown');

  const incidentSheet = XLSX.utils.json_to_sheet(data.incidentRows);
  XLSX.utils.book_append_sheet(wb, incidentSheet, 'Published Incidents');

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const prefix = data.environmentLabel.startsWith('PRACTICE') ? 'fct-ecc-practice-report' : 'fct-ecc-report';
  XLSX.writeFile(wb, `${prefix}-${stamp}.xlsx`);
}

export async function exportReportToCsv(data: CompiledReportData): Promise<void> {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.json_to_sheet(data.summaryRows);
  const csv = XLSX.utils.sheet_to_csv(sheet);
  const headerComment = [
    `# ${data.reportTitle}`,
    `# Environment: ${data.environmentLabel} | Generated: ${data.generatedAt}${data.applicationUrl ? ` | URL: ${data.applicationUrl}` : ''}`,
    `# Notice: ${data.disclaimer}`,
    '',
  ].join('\n');
  const blob = new Blob([headerComment + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const prefix = data.environmentLabel.startsWith('PRACTICE') ? 'fct-ecc-practice-summary' : 'fct-ecc-summary';
  a.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportReportToPdf(data: CompiledReportData): Promise<void> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = autoTableMod.default;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const isPractice = data.environmentLabel.startsWith('PRACTICE');

  doc.setFillColor(isPractice ? 180 : 6, isPractice ? 83 : 78, isPractice ? 9 : 59);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 56, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(
    isPractice
      ? 'FCT Election Command Centre (FCT-ECC) — PRACTICE MODE (FICTIONAL DATA)'
      : 'FCT Election Command Centre (FCT-ECC)',
    36,
    26
  );
  doc.setFontSize(9.5);
  doc.text(
    `${data.reportTitle} · ${data.environmentLabel} · Generated ${data.generatedAt}${data.applicationUrl ? ` · ${data.applicationUrl}` : ''}`,
    36,
    43
  );

  doc.setTextColor(40, 56, 50);
  doc.setFontSize(8.5);
  doc.text(data.disclaimer, 36, 74, { maxWidth: doc.internal.pageSize.getWidth() - 72 });
  doc.text(data.provisionalNotice, 36, 92, { maxWidth: doc.internal.pageSize.getWidth() - 72 });

  autoTable(doc, {
    startY: 112,
    head: [
      [
        'Contest',
        'Area Council',
        'Status',
        'Verification',
        'Reg. Voters',
        'Valid Votes',
        'Rejected',
        'Turnout',
        'Leading Candidate',
        'Margin',
      ],
    ],
    body: data.summaryRows.map((r) => [
      r.contest,
      r.areaCouncil,
      r.status,
      r.verification,
      formatVoteNumber(r.registeredVoters),
      formatVoteNumber(r.validVotes),
      formatVoteNumber(r.rejectedBallots),
      r.turnout,
      r.leadingCandidate,
      formatVoteNumber(r.margin),
    ]),
    styles: { fontSize: 7.5, cellPadding: 4 },
    headStyles: { fillColor: [0, 135, 83], textColor: 255 },
  });

  if (data.partyRows.length > 0) {
    doc.addPage();
    doc.setFontSize(12);
    doc.setTextColor(24, 44, 38);
    doc.text('Political Party Breakdown (Official Ballot Order)', 36, 36);
    autoTable(doc, {
      startY: 48,
      head: [['Contest', 'Area Council', '#', 'Party', 'Candidate', 'Votes', 'Share']],
      body: data.partyRows.map((r) => [
        r.contest,
        r.areaCouncil,
        String(r.ballotOrder),
        `${r.partyAbbr} (${r.partyName})`,
        r.runningMate ? `${r.candidateName} / ${r.runningMate}` : r.candidateName,
        formatVoteNumber(r.votes),
        r.voteShare,
      ]),
      styles: { fontSize: 7.5, cellPadding: 4 },
      headStyles: { fillColor: [6, 78, 59], textColor: 255 },
    });
  }

  if (data.incidentRows.length > 0) {
    doc.addPage();
    doc.setFontSize(12);
    doc.setTextColor(24, 44, 38);
    doc.text('Published Election Incident Reports', 36, 36);
    autoTable(doc, {
      startY: 48,
      head: [['Reported At', 'Area Council', 'Category', 'Status', 'Description']],
      body: data.incidentRows.map((r) => [r.reportedAt, r.areaCouncil, r.category, r.status, r.description]),
      styles: { fontSize: 7.5, cellPadding: 4 },
      headStyles: { fillColor: [6, 78, 59], textColor: 255 },
    });
  }

  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const prefix = isPractice ? 'fct-ecc-practice-report' : 'fct-ecc-report';
  doc.save(`${prefix}-${stamp}.pdf`);
}
