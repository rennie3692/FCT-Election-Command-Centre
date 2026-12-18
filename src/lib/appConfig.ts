import type { AppEnvironment } from '../types/election';

declare const __PUBLISHED_APP_URL__: string | undefined;

/**
 * Built-in sensible defaults for non-sensitive application settings.
 * No manual environment variables are required for these values.
 */
export const DEFAULT_STAFF_ENVIRONMENT: AppEnvironment = 'demo'; // Practice Mode for safe initial testing
export const DEFAULT_INACTIVITY_TIMEOUT_MINUTES = 30;

let cachedServerPublishedOrigin: string | null = null;

export function isLocalhostOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function sanitizeHttpOrigin(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.origin.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function getBuildTimePublishedOrigin(): string {
  const vitePublic = sanitizeHttpOrigin(
    (import.meta.env?.VITE_PUBLIC_APP_URL as string | undefined) ?? ''
  );
  if (vitePublic && !isLocalhostOrigin(vitePublic)) {
    return vitePublic;
  }
  const defined =
    typeof __PUBLISHED_APP_URL__ === 'string' ? sanitizeHttpOrigin(__PUBLISHED_APP_URL__) : '';
  if (defined && !isLocalhostOrigin(defined)) {
    return defined;
  }
  return '';
}

/**
 * Resolves the canonical published application origin for Supabase auth redirects
 * (email confirmation & password reset), avoiding localhost whenever a published
 * hosting URL is available.
 */
export function getApplicationUrl(): string {
  // 1. Explicit non-localhost public URL override (if set)
  const explicitVite = sanitizeHttpOrigin(
    (import.meta.env?.VITE_PUBLIC_APP_URL as string | undefined) ?? ''
  );
  if (explicitVite && !isLocalhostOrigin(explicitVite)) {
    return explicitVite;
  }

  // 2. Current browser origin whenever accessed on a deployed/published domain
  const browserOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? sanitizeHttpOrigin(window.location.origin)
      : '';
  if (browserOrigin && !isLocalhostOrigin(browserOrigin)) {
    return browserOrigin;
  }

  // 3. Server-detected or build-time published URL (prevents localhost redirect links)
  if (cachedServerPublishedOrigin && !isLocalhostOrigin(cachedServerPublishedOrigin)) {
    return cachedServerPublishedOrigin;
  }
  const buildFallback = getBuildTimePublishedOrigin();
  if (buildFallback) {
    return buildFallback;
  }

  // 4. Final fallback for pure local development when no published URL is configured
  return browserOrigin;
}

export function getManagePortalUrl(): string {
  const origin = getApplicationUrl();
  return origin ? `${origin}/manage` : '/manage';
}

/**
 * Async resolver used before sending Supabase confirmation / password-reset emails.
 * If the browser is currently on localhost, queries the backend once to discover
 * the published APP_URL so email links redirect to the published app instead of localhost.
 */
export async function resolveManagePortalUrl(): Promise<string> {
  const immediate = getApplicationUrl();
  if (immediate && !isLocalhostOrigin(immediate)) {
    return `${immediate}/manage`;
  }

  if (typeof window !== 'undefined' && cachedServerPublishedOrigin === null) {
    try {
      const res = await fetch('/api/admin/bootstrap-status', { method: 'GET' });
      if (res.ok) {
        const data = (await res.json()) as { appUrl?: string };
        const detected = sanitizeHttpOrigin(data.appUrl);
        if (detected && !isLocalhostOrigin(detected)) {
          cachedServerPublishedOrigin = detected;
          return `${detected}/manage`;
        }
      }
    } catch {
      // Non-fatal fallback
    }
    cachedServerPublishedOrigin = '';
  }

  return getManagePortalUrl();
}
