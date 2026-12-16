import type { AppEnvironment } from '../types/election';

/**
 * Built-in sensible defaults for non-sensitive application settings.
 * No manual environment variables are required for these values.
 */
export const DEFAULT_STAFF_ENVIRONMENT: AppEnvironment = 'demo'; // Practice Mode for safe initial testing
export const DEFAULT_INACTIVITY_TIMEOUT_MINUTES = 30;

/**
 * Confirmed 2027 FCT General Election date (Saturday, 16 January 2027 at 08:00 WAT, UTC+1).
 * Administrators can still adjust the date/time anytime inside Settings -> Election date and phase.
 */
export const DEFAULT_ELECTION_DATE = '2027-01-16';
export const DEFAULT_ELECTION_TIME_WAT = '08:00';
export const DEFAULT_ELECTION_START_ISO = `${DEFAULT_ELECTION_DATE}T${DEFAULT_ELECTION_TIME_WAT}:00+01:00`;

/**
 * Automatically detects the application base URL from the current hosting environment
 * (e.g., browser window.location.origin) without requiring a manual VITE_APP_URL variable.
 */
export function getApplicationUrl(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return '';
}

export function getManagePortalUrl(): string {
  const origin = getApplicationUrl();
  return origin ? `${origin}/manage` : '/manage';
}
