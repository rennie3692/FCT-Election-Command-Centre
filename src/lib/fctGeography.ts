import type { Election } from '../types/election';
import {
  DEFAULT_ELECTION_DATE,
  DEFAULT_ELECTION_START_ISO,
  DEFAULT_ELECTION_TIME_WAT,
} from './appConfig';

/**
 * Official electoral wards across the six FCT Area Councils (62 wards total).
 * Used to guide result submission by Area Council and Ward without altering the core database schema.
 */
export const FCT_WARDS_BY_COUNCIL_CODE: Record<string, string[]> = {
  ABAJI: [
    'Abaji Central',
    'Abaji North East',
    'Abaji South East',
    'Agyana / Pandagi',
    'Alu Mamagi',
    'Gawu',
    'Gurdi',
    'Nuku',
    'Rimba Ebagi',
    'Yaba',
  ],
  AMAC: [
    'City Centre',
    'Garki',
    'Gui',
    'Gwagwa',
    'Gwarinpa',
    'Jiwa',
    'Kabusa',
    'Karshi',
    'Karu',
    'Nyanya',
    'Orozo',
    'Wuse',
  ],
  BWARI: [
    'Bwari Central',
    'Byazhin',
    'Dutse',
    'Igu',
    'Kawu',
    'Kubwa',
    'Kuduru',
    'Shere',
    'Ushafa',
    'Usuma',
  ],
  GWAGWALADA: [
    'Dobi',
    'Gwako',
    'Gwagwalada Centre',
    'Ibwa',
    'Ikwa',
    'Kutunku',
    'Paiko',
    'Staff Quarters',
    'Tungan Maje',
    'Zuba',
  ],
  KUJE: [
    'Chibiri',
    'Gaube',
    'Gudun Karya',
    'Gwargwada',
    'Kabi',
    'Kuje Central',
    'Kujekwa',
    'Kwaku',
    'Rubochi',
    'Yenche',
  ],
  KWALI: [
    'Ashara',
    'Dafa',
    'Gumbo',
    'Kilankwa',
    'Kundu',
    'Kwali Central',
    'Pai',
    'Wako',
    'Yangoji',
    'Yebu',
  ],
};

export function getWardsForCouncil(councilCode: string | undefined): string[] {
  if (!councilCode) return [];
  const key = councilCode.toUpperCase().trim();
  return FCT_WARDS_BY_COUNCIL_CODE[key] ?? [];
}

/**
 * Resolves the target election start timestamp in Nigerian Time (WAT, UTC+1).
 * Uses the administrator-configured date in Supabase if present, otherwise defaults to
 * 16 January 2027 at 08:00 WAT (UTC+1).
 */
export function getElectionTargetDateWat(election: Election | null): Date | null {
  if (election?.live_start_at) {
    const parsed = new Date(election.live_start_at);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (election?.election_date) {
    // Standard Nigerian polls opening time (08:00 WAT, UTC+1) when only date is configured
    const parsed = new Date(`${election.election_date}T08:00:00+01:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const fallback = new Date(DEFAULT_ELECTION_START_ISO);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

/**
 * Formats a Date in Nigerian Time (Africa/Lagos, WAT UTC+1) for clear public display.
 */
export function formatWatDateTime(date: Date): string {
  try {
    const formatted = new Intl.DateTimeFormat('en-NG', {
      timeZone: 'Africa/Lagos',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return `${formatted} (WAT, UTC+1)`;
  } catch {
    return `${date.toLocaleString('en-NG')} (WAT, UTC+1)`;
  }
}

/**
 * Extracts YYYY-MM-DD and HH:MM in WAT (UTC+1) from a stored Date or ISO string for admin inputs.
 */
export function extractWatDateAndTime(election: Election | null): { date: string; time: string } {
  if (!election) return { date: DEFAULT_ELECTION_DATE, time: DEFAULT_ELECTION_TIME_WAT };
  if (election.live_start_at) {
    const dt = new Date(election.live_start_at);
    if (!Number.isNaN(dt.getTime())) {
      // Convert UTC ms to WAT (UTC+1) by adding 60 minutes, then reading UTC components
      const wat = new Date(dt.getTime() + 60 * 60 * 1000);
      const yyyy = wat.getUTCFullYear();
      const mm = String(wat.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(wat.getUTCDate()).padStart(2, '0');
      const hh = String(wat.getUTCHours()).padStart(2, '0');
      const min = String(wat.getUTCMinutes()).padStart(2, '0');
      return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:${min}` };
    }
  }
  return {
    date: election.election_date ?? DEFAULT_ELECTION_DATE,
    time: DEFAULT_ELECTION_TIME_WAT,
  };
}

/**
 * Builds an ISO-8601 timestamp anchored to Nigerian Time (WAT, +01:00).
 */
export function buildWatIsoTimestamp(dateStr: string, timeStr: string): string | null {
  if (!dateStr.trim()) return null;
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr.trim()) ? timeStr.trim() : '08:00';
  return `${dateStr.trim()}T${safeTime}:00+01:00`;
}
