// Single source for signup human-check settings and the no-promo agreement copy.
// Do not copy the Turnstile keys or the checkbox wording into other files.

export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000BB';
export const TURNSTILE_TEST_SECRET_KEY = '1x0000000000000000000000000000000AA';

// Paste the real Cloudflare Turnstile site key here before this goes live.
// Leave this empty on preview hosts; those hosts keep using the official test key.
export const TURNSTILE_SITE_KEY = '';

export const MIN_FORM_MS = 3000;
export const HONEYPOT_FIELD_NAME = 'company_website';

export const NO_PROMO_CHECKBOX_TEXT = 'I understand BANDtroductions is not a place to promote my business or services to its members. Accounts that do will be removed.';
export const SPONSOR_POINTER_TEXT = 'Want to promote your business or services? Become a BANDtroductions sponsor.';
export const SPONSOR_PAGE_URL = 'https://bandtroductions.com/sponsors.html';
export const COMMUNITY_RULES_PROMO_LINE = 'BANDtroductions is not a place to promote a business or services to members. Accounts that do will be removed. Want to promote your business or services? Become a BANDtroductions sponsor.';

export function isSignupPreviewHost(hostname = '') {
  const host = String(hostname || '').toLowerCase();
  return host === 'localhost'
    || host === '127.0.0.1'
    || host.endsWith('.pages.dev')
    || /--[a-z0-9-]+\.web\.app$/i.test(host);
}

export function turnstileSiteKey(hostname = globalThis.location?.hostname || '') {
  if (isSignupPreviewHost(hostname) || !TURNSTILE_SITE_KEY) return TURNSTILE_TEST_SITE_KEY;
  return TURNSTILE_SITE_KEY;
}

export function usingTurnstileTestKey(hostname = globalThis.location?.hostname || '') {
  return turnstileSiteKey(hostname) === TURNSTILE_TEST_SITE_KEY;
}

export function formElapsedMs(startedAt, now = Date.now()) {
  const started = Number(startedAt) || 0;
  if (!started) return 0;
  return Math.max(0, now - started);
}

export function honeypotFilled(value) {
  return String(value || '').trim().length > 0;
}
