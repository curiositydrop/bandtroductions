'use strict';

const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { defineSecret } = require('firebase-functions/params');
function firestore() {
  return require('firebase-admin/firestore');
}

const TURNSTILE_SECRET_KEY = defineSecret('TURNSTILE_SECRET_KEY');
const REGION = 'us-central1';
const MIN_FORM_MS = 3000;
const MAX_FORM_MS = 2 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX = 8;
const TEST_SECRET_KEY = '1x0000000000000000000000000000000AA';
const PREVIEW_HOST = /(^|\.)pages\.dev$|(^|\.)web\.app$|^localhost$|^127\.0\.0\.1$/i;

function readSecret(secret) {
  try {
    return String(secret.value() || '').trim();
  } catch (_) {
    return '';
  }
}

function requestHost(request) {
  const origin = String(request.rawRequest?.headers?.origin || '');
  try {
    return origin ? new URL(origin).hostname : '';
  } catch (_) {
    return '';
  }
}

function clientIp(request) {
  const forwarded = String(request.rawRequest?.headers?.['x-forwarded-for'] || '');
  return forwarded.split(',')[0].trim()
    || String(request.rawRequest?.ip || request.rawRequest?.headers?.['fastly-client-ip'] || 'unknown');
}

function secretForRequest(request) {
  const configured = readSecret(TURNSTILE_SECRET_KEY);
  if (configured) return configured;
  if (PREVIEW_HOST.test(requestHost(request))) return TEST_SECRET_KEY;
  throw new HttpsError('failed-precondition', 'Signup protection is not configured yet.');
}

async function enforceRateLimit(ip) {
  const { getFirestore, FieldValue } = firestore();
  const db = getFirestore();
  const id = Buffer.from(String(ip || 'unknown')).toString('base64url').slice(0, 80) || 'unknown';
  const ref = db.collection('signupHumanChecks').doc(id);
  const now = Date.now();
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() || {} : {};
    const windowStart = Number(data.windowStartMs) || 0;
    const count = Number(data.count) || 0;
    if (now - windowStart < RATE_WINDOW_MS && count >= RATE_MAX) {
      throw new HttpsError('resource-exhausted', 'Too many signup checks. Please wait a few minutes and try again.');
    }
    tx.set(ref, {
      windowStartMs: now - windowStart < RATE_WINDOW_MS ? windowStart : now,
      count: now - windowStart < RATE_WINDOW_MS ? count + 1 : 1,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
  });
}

async function verifyTurnstileToken(token, secret, ip) {
  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', token);
  if (ip && ip !== 'unknown') body.set('remoteip', ip);
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body
  });
  const data = await response.json().catch(() => ({}));
  return data?.success === true;
}

const verifySignupHuman = onCall({
  region: REGION,
  secrets: [TURNSTILE_SECRET_KEY],
  cors: true
}, async request => {
  const token = String(request.data?.token || '').trim();
  const honeypot = String(request.data?.honeypot || '').trim();
  const startedAt = Number(request.data?.startedAt) || 0;
  const elapsedMs = Number(request.data?.elapsedMs) || (startedAt ? Date.now() - startedAt : 0);

  if (honeypot) {
    throw new HttpsError('permission-denied', 'Could not confirm this signup.');
  }
  if (!token) {
    throw new HttpsError('invalid-argument', 'Please complete the human check and try again.');
  }
  if (elapsedMs < MIN_FORM_MS || elapsedMs > MAX_FORM_MS) {
    throw new HttpsError('failed-precondition', 'Please take a moment to review the form, then try again.');
  }

  const ip = clientIp(request);
  await enforceRateLimit(ip);
  const ok = await verifyTurnstileToken(token, secretForRequest(request), ip);
  if (!ok) {
    throw new HttpsError('permission-denied', 'The human check did not pass. Please try again.');
  }
  return { ok: true };
});

module.exports = {
  verifySignupHuman,
  MIN_FORM_MS,
  TEST_SECRET_KEY
};
