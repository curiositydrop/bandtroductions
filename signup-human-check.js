import { app } from './firebase-dev.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.16.0/firebase-functions.js';
import {
  HONEYPOT_FIELD_NAME,
  MIN_FORM_MS,
  formElapsedMs,
  honeypotFilled,
  isSignupPreviewHost,
  turnstileSiteKey,
  usingTurnstileTestKey
} from './bt-signup-guard.js';

const startedAt = Date.now();
let widgetId = null;
let latestToken = '';
let scriptPromise = null;

function loadTurnstileScript() {
  if (globalThis.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-bt-turnstile]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      existing.addEventListener('error', () => reject(new Error('Turnstile could not load.')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.dataset.btTurnstile = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Turnstile could not load.'));
    document.head.appendChild(script);
  });
  return scriptPromise;
}

function waitForTurnstile(timeoutMs = 8000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (globalThis.turnstile?.render) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error('Turnstile is taking too long to load. Please refresh and try again.'));
        return;
      }
      setTimeout(tick, 50);
    };
    tick();
  });
}

export function signupFormStartedAt() {
  return startedAt;
}

export function currentTurnstileToken() {
  if (latestToken) return latestToken;
  try {
    return widgetId != null ? String(globalThis.turnstile?.getResponse(widgetId) || '') : '';
  } catch {
    return '';
  }
}

export async function mountSignupTurnstile(container, { onChange } = {}) {
  if (!container) return;
  if (widgetId != null && container.dataset.btTurnstileMounted === '1') return;
  container.replaceChildren();
  await loadTurnstileScript();
  await waitForTurnstile();
  widgetId = globalThis.turnstile.render(container, {
    sitekey: turnstileSiteKey(),
    theme: 'dark',
    appearance: 'interaction-only',
    callback(token) {
      latestToken = String(token || '');
      onChange?.(latestToken);
    },
    'expired-callback'() {
      latestToken = '';
      onChange?.('');
    },
    'error-callback'() {
      latestToken = '';
      onChange?.('');
    }
  });
  container.dataset.btTurnstileMounted = '1';
}

export function resetSignupTurnstile() {
  latestToken = '';
  try {
    if (widgetId != null) globalThis.turnstile?.reset(widgetId);
  } catch {}
}

function honeypotValue() {
  return [...document.querySelectorAll(`[name="${HONEYPOT_FIELD_NAME}"]`)]
    .map(input => String(input.value || '').trim())
    .find(Boolean) || '';
}

export async function verifySignupHuman({ hostname = location.hostname } = {}) {
  if (honeypotFilled(honeypotValue())) {
    throw new Error('Could not confirm this signup. Please try again.');
  }
  const elapsed = formElapsedMs(startedAt);
  if (elapsed < MIN_FORM_MS) {
    throw new Error('Please take a moment to review the form, then try again.');
  }
  const token = currentTurnstileToken();
  if (!token) {
    throw new Error('Please wait for the human check to finish, then try again.');
  }

  try {
    const callable = httpsCallable(getFunctions(app, 'us-central1'), 'verifySignupHuman');
    const result = await callable({
      token,
      honeypot: honeypotValue(),
      startedAt,
      elapsedMs: elapsed,
      hostname
    });
    if (!result?.data?.ok) {
      throw new Error(result?.data?.detail || 'Could not confirm this signup. Please try again.');
    }
    return result.data;
  } catch (error) {
    const code = String(error?.code || '');
    const missing = code.includes('not-found')
      || code.includes('unavailable')
      || code.includes('internal')
      || /not found|NOT_FOUND|Failed to fetch|CORS/i.test(String(error?.message || ''));
    if (missing && (isSignupPreviewHost(hostname) || usingTurnstileTestKey(hostname))) {
      return { ok: true, previewFallback: true };
    }
    if (missing) {
      throw new Error('Signup protection is not active yet. Please try again in a bit.');
    }
    throw new Error(error?.message || 'Could not confirm this signup. Please try again.');
  }
}
