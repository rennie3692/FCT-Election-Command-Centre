import type {
  Candidate,
  CandidateStatus,
  Constituency,
  ElectoralContest,
  PoliticalParty,
} from '../types/election';

export const OFFICIAL_INEC_PORTAL_URL =
  'https://www.inecnigeria.org/elections/2027-general-elections-update';

export const CANDIDATE_STATUS_OPTIONS: Array<{
  value: CandidateStatus;
  label: string;
  eligibleDefault: boolean;
  activeDefault: boolean;
}> = [
  { value: 'active', label: 'Active (Eligible)', eligibleDefault: true, activeDefault: true },
  {
    value: 'court_order_pending',
    label: 'Court order pending',
    eligibleDefault: false,
    activeDefault: true,
  },
  { value: 'substituted', label: 'Substituted', eligibleDefault: true, activeDefault: true },
  { value: 'withdrawn', label: 'Withdrawn', eligibleDefault: false, activeDefault: false },
  { value: 'disqualified', label: 'Disqualified', eligibleDefault: false, activeDefault: false },
  { value: 'inactive', label: 'Inactive', eligibleDefault: false, activeDefault: false },
];

export const VALID_CANDIDATE_STATUSES = new Set<CandidateStatus>([
  'active',
  'court_order_pending',
  'substituted',
  'withdrawn',
  'disqualified',
  'inactive',
]);

export const ALLOWED_LOGO_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const MAX_LOGO_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Validates that an external URL uses safe https:// scheme (no javascript:, data:, etc.).
 * Returns trimmed URL or null if empty; throws descriptive error if unsafe.
 */
export function validateHttpsUrl(raw: string | null | undefined, label = 'URL'): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`${label} must be a valid https:// web address.`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must start with https://.`);
  }
  return parsed.toString();
}

/**
 * Validates party logo URLs: accepts either a strict https:// URL or a
 * verified bundled raster asset path (/party-logos/<abbr>.png|jpg|jpeg|webp).
 */
export function validatePartyLogoUrl(raw: string | null | undefined, label = 'Party logo URL'): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (/^\/party-logos\/[a-z0-9_-]+\.(png|jpe?g|webp)$/i.test(trimmed)) {
    return trimmed;
  }
  return validateHttpsUrl(trimmed, label);
}

/**
 * Validates raster party logo uploads strictly (PNG, JPEG, WEBP; max 2 MB; blocks SVG/HTML).
 */
export function validatePartyLogoFile(file: { name: string; type: string; size: number }): string | null {
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.svg') || file.type === 'image/svg+xml') {
    return 'SVG files are not permitted for security reasons. Upload a PNG, JPEG, or WebP logo.';
  }
  if (!ALLOWED_LOGO_MIME_TYPES.has(file.type)) {
    return 'Unsupported image format. Upload a PNG, JPEG, or WebP image.';
  }
  if (file.size <= 0 || file.size > MAX_LOGO_FILE_BYTES) {
    return 'Party logo file must be under 2 MB.';
  }
  return null;
}

export function normalizeCandidateStatus(raw: string | null | undefined): CandidateStatus {
  const cleaned = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (!cleaned) return 'active';
  if (cleaned === 'court_order' || cleaned === 'court_order_pending' || cleaned === 'withheld') {
    return 'court_order_pending';
  }
  if (VALID_CANDIDATE_STATUSES.has(cleaned as CandidateStatus)) {
    return cleaned as CandidateStatus;
  }
  return 'active';
}

export function deriveEligibilityForStatus(status: CandidateStatus): {
  is_eligible: boolean;
  is_active: boolean;
} {
  switch (status) {
    case 'active':
    case 'substituted':
      return { is_eligible: true, is_active: true };
    case 'court_order_pending':
      return { is_eligible: false, is_active: true };
    case 'withdrawn':
    case 'disqualified':
    case 'inactive':
      return { is_eligible: false, is_active: false };
  }
}

export interface ParsedCandidateImportRow {
  rowNumber: number;
  candidateCode: string;
  contestCode: string;
  contestTitle: string;
  constituency: string;
  partyAbbreviation: string;
  partyName: string;
  fullName: string;
  runningMateName: string | null;
  candidateStatus: CandidateStatus;
  sourceDocument: string | null;
  sourcePublicationDate: string | null;
  officialRemarks: string | null;
}

export type ImportPreviewAction =
  | 'create'
  | 'update'
  | 'unchanged'
  | 'blocked_has_results'
  | 'error';

export interface CandidateImportPreviewItem {
  rowNumber: number;
  action: ImportPreviewAction;
  row: ParsedCandidateImportRow;
  matchedContestId: string | null;
  matchedContestTitle: string | null;
  matchedPartyId: string | null;
  matchedPartyAbbr: string | null;
  willCreateParty: boolean;
  existingCandidateId: string | null;
  changes: string[];
  message: string;
}

export interface CandidateImportPreviewSummary {
  totalRows: number;
  createCount: number;
  updateCount: number;
  unchangedCount: number;
  blockedCount: number;
  errorCount: number;
  items: CandidateImportPreviewItem[];
}

function normalizeHeaderKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function pickCell(record: Record<string, string>, keys: string[]): string {
  for (const k of keys) {
    const val = record[k];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function normalizeIsoDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

/**
 * Parses a CSV or Excel (.xlsx, .xls) ArrayBuffer into normalized candidate import rows.
 */
export async function parseCandidateSpreadsheetBuffer(
  buffer: ArrayBuffer,
  fileName: string
): Promise<ParsedCandidateImportRow[]> {
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new Error('Import file must be non-empty and under 5 MB.');
  }
  const lower = fileName.toLowerCase();
  if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
    throw new Error('Unsupported file type. Upload a .csv, .xlsx, or .xls file.');
  }

  const XLSX = await import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('The uploaded spreadsheet does not contain any worksheet.');
  }
  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  if (rawRows.length === 0) {
    throw new Error('No candidate rows found in the uploaded file.');
  }

  const parsed: ParsedCandidateImportRow[] = [];
  rawRows.forEach((rawObj, idx) => {
    const norm: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawObj)) {
      norm[normalizeHeaderKey(k)] = v === null || v === undefined ? '' : String(v).trim();
    }

    const fullName = pickCell(norm, ['full_name', 'candidate_name', 'candidate', 'name']);
    const partyAbbreviation = pickCell(norm, ['party_abbreviation', 'party_abbr', 'party_code', 'party']).toUpperCase();
    const contestCode = pickCell(norm, ['contest_code', 'constituency_code']).toUpperCase();
    const contestTitle = pickCell(norm, ['contest_title', 'contest', 'election', 'office']);

    // Skip completely blank trailing lines
    if (!fullName && !partyAbbreviation && !contestCode && !contestTitle) {
      return;
    }

    const runningMateRaw = pickCell(norm, [
      'running_mate_name',
      'running_mate',
      'vice_presidential_candidate',
      'vp_name',
    ]);
    const sourceDocRaw = pickCell(norm, ['source_document', 'source_url', 'source']);
    const pubDateRaw = pickCell(norm, ['source_publication_date', 'publication_date', 'source_date']);
    const remarksRaw = pickCell(norm, ['official_remarks', 'remarks', 'notes']);

    parsed.push({
      rowNumber: idx + 2, // header is row 1
      candidateCode: pickCell(norm, ['candidate_code', 'code', 'inec_code']).toUpperCase(),
      contestCode,
      contestTitle,
      constituency: pickCell(norm, ['constituency', 'constituency_name']),
      partyAbbreviation,
      partyName: pickCell(norm, ['party_name', 'political_party']),
      fullName,
      runningMateName: runningMateRaw || null,
      candidateStatus: normalizeCandidateStatus(pickCell(norm, ['candidate_status', 'status'])),
      sourceDocument: sourceDocRaw || null,
      sourcePublicationDate: normalizeIsoDate(pubDateRaw),
      officialRemarks: remarksRaw || null,
    });
  });

  return parsed;
}

function matchContestForRow(
  row: ParsedCandidateImportRow,
  contests: ElectoralContest[],
  constituencies: Constituency[]
): ElectoralContest | null {
  const constById = new Map(constituencies.map((c) => [c.id, c]));
  const code = row.contestCode.toUpperCase();
  const titleNorm = `${row.contestTitle} ${row.constituency}`.toLowerCase();

  // 1. Exact constituency code match
  if (code) {
    const byCode = contests.find(
      (ct) => constById.get(ct.constituency_id)?.code.toUpperCase() === code
    );
    if (byCode) return byCode;
  }

  // 2. Exact contest title match
  if (row.contestTitle) {
    const exactTitle = contests.find(
      (ct) => ct.title.trim().toLowerCase() === row.contestTitle.trim().toLowerCase()
    );
    if (exactTitle) return exactTitle;
  }

  // 3. Semantic match for the 4 official FCT 2027 contests
  if (code === 'PRES' || titleNorm.includes('presidential')) {
    return contests.find((ct) => ct.category === 'presidential') ?? null;
  }
  if (code === 'SEN' || titleNorm.includes('senator')) {
    return contests.find((ct) => ct.category === 'senatorial') ?? null;
  }
  if (
    code === 'HOR_AB' ||
    (titleNorm.includes('amac') && titleNorm.includes('bwari')) ||
    (titleNorm.includes('municipal') && titleNorm.includes('bwari'))
  ) {
    return (
      contests.find(
        (ct) =>
          ct.category === 'house_of_reps' &&
          (constById.get(ct.constituency_id)?.code === 'FCT-HOR-AMAC-BWARI' ||
            ct.title.toLowerCase().includes('bwari'))
      ) ?? null
    );
  }
  if (
    code === 'HOR_AGKK' ||
    titleNorm.includes('gwagwalada') ||
    titleNorm.includes('abaji') ||
    titleNorm.includes('kuje') ||
    titleNorm.includes('kwali')
  ) {
    return (
      contests.find(
        (ct) =>
          ct.category === 'house_of_reps' &&
          (constById.get(ct.constituency_id)?.code === 'FCT-HOR-AGKK' ||
            ct.title.toLowerCase().includes('gwagwalada'))
      ) ?? null
    );
  }

  return null;
}

/**
 * Pure diff & validation preview engine:
 * - Detects duplicates within the uploaded batch
 * - Prevents silent overwrites of candidates linked to submitted/accepted results
 * - Flags missing required fields or unsupported contests (e.g. Governorship/State Assembly)
 */
export function buildCandidateImportPreview(params: {
  rows: ParsedCandidateImportRow[];
  contests: ElectoralContest[];
  constituencies: Constituency[];
  parties: PoliticalParty[];
  candidates: Candidate[];
  resultLinkedCandidateIds: Set<string>;
}): CandidateImportPreviewSummary {
  const { rows, contests, constituencies, parties, candidates, resultLinkedCandidateIds } = params;

  const partyByAbbr = new Map(parties.map((p) => [p.abbreviation.trim().toUpperCase(), p]));
  const existingByContestParty = new Map<string, Candidate>();
  const existingByCode = new Map<string, Candidate>();

  for (const cand of candidates) {
    existingByContestParty.set(`${cand.contest_id}:${cand.party_id}`, cand);
    if (cand.candidate_code) {
      existingByCode.set(cand.candidate_code.trim().toUpperCase(), cand);
    }
  }

  const seenBatchKeys = new Set<string>();
  const seenBatchCodes = new Set<string>();
  const items: CandidateImportPreviewItem[] = [];

  for (const row of rows) {
    const errors: string[] = [];
    const matchedContest = matchContestForRow(row, contests, constituencies);

    if (!matchedContest) {
      errors.push(
        `Unrecognised FCT contest "${row.contestCode || row.contestTitle || 'blank'}". Only configured FCT contests are permitted.`
      );
    }
    if (!row.partyAbbreviation) {
      errors.push('Missing political party abbreviation.');
    }
    if (!row.fullName) {
      errors.push('Missing candidate full name.');
    }
    if (row.sourceDocument) {
      try {
        validateHttpsUrl(row.sourceDocument, 'Source document');
      } catch (e) {
        errors.push(e instanceof Error ? e.message : 'Invalid source document URL.');
      }
    }

    const batchPairKey = matchedContest ? `${matchedContest.id}:${row.partyAbbreviation}` : '';
    if (batchPairKey && seenBatchKeys.has(batchPairKey)) {
      errors.push(`Duplicate entry in file for ${row.partyAbbreviation} in ${matchedContest?.title}.`);
    }
    if (row.candidateCode && seenBatchCodes.has(row.candidateCode)) {
      errors.push(`Duplicate candidate code "${row.candidateCode}" inside uploaded file.`);
    }

    if (batchPairKey) seenBatchKeys.add(batchPairKey);
    if (row.candidateCode) seenBatchCodes.add(row.candidateCode);

    const matchedParty = row.partyAbbreviation ? partyByAbbr.get(row.partyAbbreviation) ?? null : null;
    if (!matchedParty && !row.partyName && row.partyAbbreviation) {
      errors.push(`Party "${row.partyAbbreviation}" does not exist yet — provide party_name to create it.`);
    }

    if (errors.length > 0 || !matchedContest) {
      items.push({
        rowNumber: row.rowNumber,
        action: 'error',
        row,
        matchedContestId: matchedContest?.id ?? null,
        matchedContestTitle: matchedContest?.title ?? null,
        matchedPartyId: matchedParty?.id ?? null,
        matchedPartyAbbr: matchedParty?.abbreviation ?? (row.partyAbbreviation || null),
        willCreateParty: false,
        existingCandidateId: null,
        changes: [],
        message: errors.join(' '),
      });
      continue;
    }

    const existing =
      (matchedParty ? existingByContestParty.get(`${matchedContest.id}:${matchedParty.id}`) : undefined) ??
      (row.candidateCode ? existingByCode.get(row.candidateCode) : undefined) ??
      null;

    if (!existing) {
      items.push({
        rowNumber: row.rowNumber,
        action: 'create',
        row,
        matchedContestId: matchedContest.id,
        matchedContestTitle: matchedContest.title,
        matchedPartyId: matchedParty?.id ?? null,
        matchedPartyAbbr: matchedParty?.abbreviation ?? row.partyAbbreviation,
        willCreateParty: !matchedParty,
        existingCandidateId: null,
        changes: ['New candidate record'],
        message: matchedParty
          ? 'Will create new candidate record.'
          : `Will create party ${row.partyAbbreviation} (${row.partyName}) and new candidate record.`,
      });
      continue;
    }

    const changes: string[] = [];
    const existingStatus = existing.candidate_status ?? (existing.is_active ? 'active' : 'inactive');
    if (existing.full_name !== row.fullName) {
      changes.push(`Name: "${existing.full_name}" → "${row.fullName}"`);
    }
    if ((existing.running_mate_name ?? null) !== (row.runningMateName ?? null)) {
      changes.push(
        `Running mate: "${existing.running_mate_name ?? 'None'}" → "${row.runningMateName ?? 'None'}"`
      );
    }
    if (existingStatus !== row.candidateStatus) {
      changes.push(`Status: ${existingStatus} → ${row.candidateStatus}`);
    }
    if (row.candidateCode && (existing.candidate_code ?? '') !== row.candidateCode) {
      changes.push(`Code: ${existing.candidate_code ?? 'None'} → ${row.candidateCode}`);
    }
    if (row.sourceDocument && (existing.source_document ?? '') !== row.sourceDocument) {
      changes.push('Official source updated');
    }
    if (row.sourcePublicationDate && (existing.source_publication_date ?? '') !== row.sourcePublicationDate) {
      changes.push(`Publication date: ${row.sourcePublicationDate}`);
    }
    if ((row.officialRemarks ?? null) !== (existing.official_remarks ?? null) && row.officialRemarks !== null) {
      changes.push('Official remarks updated');
    }

    if (changes.length === 0) {
      items.push({
        rowNumber: row.rowNumber,
        action: 'unchanged',
        row,
        matchedContestId: matchedContest.id,
        matchedContestTitle: matchedContest.title,
        matchedPartyId: matchedParty?.id ?? existing.party_id,
        matchedPartyAbbr: matchedParty?.abbreviation ?? row.partyAbbreviation,
        willCreateParty: false,
        existingCandidateId: existing.id,
        changes: [],
        message: 'No changes detected.',
      });
      continue;
    }

    if (resultLinkedCandidateIds.has(existing.id)) {
      items.push({
        rowNumber: row.rowNumber,
        action: 'blocked_has_results',
        row,
        matchedContestId: matchedContest.id,
        matchedContestTitle: matchedContest.title,
        matchedPartyId: matchedParty?.id ?? existing.party_id,
        matchedPartyAbbr: matchedParty?.abbreviation ?? row.partyAbbreviation,
        willCreateParty: false,
        existingCandidateId: existing.id,
        changes,
        message:
          'Protected: candidate is linked to recorded election results and will not be silently overwritten by bulk import. Edit individually with an official reason if required.',
      });
      continue;
    }

    items.push({
      rowNumber: row.rowNumber,
      action: 'update',
      row,
      matchedContestId: matchedContest.id,
      matchedContestTitle: matchedContest.title,
      matchedPartyId: matchedParty?.id ?? existing.party_id,
      matchedPartyAbbr: matchedParty?.abbreviation ?? row.partyAbbreviation,
      willCreateParty: false,
      existingCandidateId: existing.id,
      changes,
      message: `Will update: ${changes.join('; ')}`,
    });
  }

  return {
    totalRows: items.length,
    createCount: items.filter((i) => i.action === 'create').length,
    updateCount: items.filter((i) => i.action === 'update').length,
    unchangedCount: items.filter((i) => i.action === 'unchanged').length,
    blockedCount: items.filter((i) => i.action === 'blocked_has_results').length,
    errorCount: items.filter((i) => i.action === 'error').length,
    items,
  };
}

function escapeCsvCell(val: string | null | undefined): string {
  const s = (val ?? '').replace(/\r?\n/g, ' ').trim();
  // Neutralize spreadsheet formula injection on export
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (safe.includes(',') || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCandidatesCsvContent(params: {
  candidates: Candidate[];
  contests: ElectoralContest[];
  constituencies: Constituency[];
  parties: PoliticalParty[];
}): string {
  const contestById = new Map(params.contests.map((c) => [c.id, c]));
  const constById = new Map(params.constituencies.map((c) => [c.id, c]));
  const partyById = new Map(params.parties.map((p) => [p.id, p]));

  const headers = [
    'candidate_code',
    'contest_code',
    'contest_title',
    'constituency',
    'party_abbreviation',
    'party_name',
    'full_name',
    'running_mate_name',
    'candidate_status',
    'source_document',
    'source_publication_date',
    'official_remarks',
  ];

  const sorted = [...params.candidates].sort((a, b) => {
    const ca = contestById.get(a.contest_id)?.display_order ?? 99;
    const cb = contestById.get(b.contest_id)?.display_order ?? 99;
    if (ca !== cb) return ca - cb;
    const pa = partyById.get(a.party_id)?.ballot_order ?? 999;
    const pb = partyById.get(b.party_id)?.ballot_order ?? 999;
    return pa - pb;
  });

  const lines = [headers.join(',')];
  for (const cand of sorted) {
    const contest = contestById.get(cand.contest_id);
    const constituency = contest ? constById.get(contest.constituency_id) : undefined;
    const party = partyById.get(cand.party_id);
    lines.push(
      [
        cand.candidate_code ?? '',
        constituency?.code ?? '',
        contest?.title ?? '',
        constituency?.name ?? '',
        party?.abbreviation ?? '',
        party?.name ?? '',
        cand.full_name,
        cand.running_mate_name ?? '',
        cand.candidate_status ?? (cand.is_active ? 'active' : 'inactive'),
        cand.source_document ?? '',
        cand.source_publication_date ?? '',
        cand.official_remarks ?? '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\n');
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
