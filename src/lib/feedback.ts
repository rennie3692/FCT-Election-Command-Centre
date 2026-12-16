/**
 * Translates backend, network, authentication, or database errors into
 * calm, plain-English messages suitable for everyday users and election officers.
 * Never exposes raw SQL codes, schema cache internals, or stack details.
 */
export function formatUserFriendlyError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : '';

  const msg = raw.trim();
  const lower = msg.toLowerCase();

  if (!msg) return fallback;

  // Offline / connectivity
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('err_internet_disconnected')
  ) {
    return 'No internet connection. Please check your connection and try again.';
  }

  // Authentication
  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return 'Incorrect email address or password. Please check and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address using the link sent to your inbox before signing in.';
  }
  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'An account with this email address already exists. Try signing in instead.';
  }
  if (lower.includes('password should be at least')) {
    return 'Please choose a password with at least 8 characters.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }

  // Election result submission & governance rules
  if (lower.includes('officially declared and locked') || lower.includes('locked')) {
    return 'These results have been officially declared and locked. Only a Super Administrator can reopen them.';
  }
  if (lower.includes('downward cumulative correction') || lower.includes('mandatory correction reason')) {
    return 'You entered lower numbers than the previous report. Please provide a clear reason for this correction.';
  }
  if (lower.includes('already') && lower.includes('submit')) {
    return 'These results have already been submitted.';
  }
  if (lower.includes('not an authorised active officer') || lower.includes('not authorised to report')) {
    return 'You do not have permission to submit entries for this area council. Please contact an administrator.';
  }
  if (lower.includes('inactive or awaiting approval') || lower.includes('active approved staff account required')) {
    return 'Your account is waiting for administrator approval before you can submit results.';
  }
  if (lower.includes('only a super administrator')) {
    return 'This action can only be completed by a Super Administrator.';
  }
  if (lower.includes('only administrators') || lower.includes('admin privileges required')) {
    return 'This action requires Administrator access.';
  }
  if (lower.includes('privilege escalation blocked')) {
    return 'You do not have permission to change this level of access.';
  }
  if (lower.includes('does not belong to this electoral contest')) {
    return 'This area council is not part of the selected election.';
  }
  if (lower.includes('production election records') && lower.includes('deleted')) {
    return 'Official election records cannot be deleted.';
  }

  // Database / schema / permission internals (never leak raw PostgreSQL or PostgREST text)
  if (
    lower.includes('schema cache') ||
    lower.includes('relation "') ||
    lower.includes('does not exist') ||
    lower.includes('pgrst')
  ) {
    return 'The election service is still being set up. Please contact your administrator.';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied')) {
    return 'You do not have permission to perform this action.';
  }
  if (lower.includes('duplicate key') || lower.includes('unique constraint') || lower.includes('23505')) {
    return 'This entry already exists. Please check your details and try again.';
  }
  if (lower.includes('foreign key') || lower.includes('23503')) {
    return 'This record is linked to existing election data and cannot be removed.';
  }
  if (lower.includes('check constraint') || lower.includes('23514')) {
    return 'One or more values are outside the allowed range. Please check your entries.';
  }
  if (lower.includes('jwt') || lower.includes('token') || lower.includes('session')) {
    return 'Your session has expired. Please sign in again to continue.';
  }

  // If the message is already clean plain English (no SQL/UUID/stack jargon), show it cleanly
  if (
    !lower.includes('error:') &&
    !lower.includes('sql') &&
    !lower.includes('postgres') &&
    !lower.includes('uuid') &&
    msg.length <= 180
  ) {
    return msg;
  }

  return fallback;
}
