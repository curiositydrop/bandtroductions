export const SETUP_ACCOUNT_TYPES = ['band', 'musician', 'venue', 'fan'];

export function normalizeAccountType(value) {
  const type = String(value || '').trim().toLowerCase();
  return SETUP_ACCOUNT_TYPES.includes(type) ? type : '';
}

export function resolveSetupAccountType(profileType, userType) {
  const profile = normalizeAccountType(profileType);
  const user = normalizeAccountType(userType);
  if (profile && user && profile !== user) {
    return {
      ok: false,
      accountType: '',
      reason: 'mismatch',
      message: "Your account type and profile type don't match, so this wasn't saved. Please reload the page or contact BANDtroductions if it happens again."
    };
  }
  const accountType = profile || user;
  if (!accountType) {
    return {
      ok: false,
      accountType: '',
      reason: 'unknown',
      message: "We couldn't confirm your profile type yet. Please wait a moment and try again, or reload the page."
    };
  }
  return { ok: true, accountType, reason: '', message: '' };
}
