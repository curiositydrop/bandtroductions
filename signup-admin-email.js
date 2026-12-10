// Reliable admin notification email for new sign-ups.
//
// The old sign-up flow fired one FormSubmit request, checked only the HTTP status, and
// forgot about it. FormSubmit can answer HTTP 200 with {"success":"false"}, can be slow
// (or time out with a 522), and a request that is still in flight when the page
// navigates can be dropped, so some sign-ups produced no email and left no trace.
//
// This module sends the same email, but it:
//   * reads FormSubmit's real answer (HTTP status AND the JSON body),
//   * retries once when FormSubmit clearly refused or failed,
//   * never aborts a slow request (keepalive keeps it alive through a page change),
//   * reports every step through "record" so the sign-up page can save the outcome.
// It has no Firebase imports so it can be unit tested in Node.

export const ADMIN_EMAIL = 'mbergeron79@gmail.com';
export const SIGNUP_FORM_ENDPOINT = `https://formsubmit.co/ajax/${encodeURIComponent(ADMIN_EMAIL)}`;
const ADMIN_REVIEW_URL = 'https://bandtroductions.com/admin.html';

export function buildSignupEmailBody({ name = 'New profile', accountType = '', submittedBy = '', details = '', heardAbout = '', heardAboutOther = '' } = {}) {
  const lines = [
    'A new BANDtroductions account was created.',
    '',
    `Name: ${name}`,
    accountType ? `Account type: ${accountType}` : '',
    submittedBy ? `Submitted by: ${submittedBy}` : '',
    details ? `Details: ${details}` : '',
    heardAbout ? `How they heard about us: ${heardAbout}` : '',
    heardAbout === 'Other' && heardAboutOther ? `More detail: ${heardAboutOther}` : '',
    '',
    `Review BANDtroductions admin: ${ADMIN_REVIEW_URL}`
  ].filter(Boolean);
  return {
    _subject: `BANDtroductions new account: ${name}`,
    _template: 'table',
    _captcha: 'false',
    name,
    accountType,
    submittedBy,
    ...(heardAbout ? { heardAbout } : {}),
    ...(heardAboutOther ? { heardAboutOther } : {}),
    message: lines.join('\n')
  };
}

// Turns one FormSubmit reply into { ok, httpStatus, detail }.
// Only an HTTP 2xx whose JSON body says success counts as delivered.
export function readFormSubmitReply(httpStatus, bodyText) {
  const status = Number(httpStatus) || 0;
  let parsed = null;
  try { parsed = bodyText ? JSON.parse(bodyText) : null; } catch { parsed = null; }
  const message = String(parsed?.message || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  const success = parsed && (parsed.success === true || String(parsed.success).toLowerCase() === 'true');
  if (status >= 200 && status < 300 && success) {
    return { ok: true, httpStatus: status, detail: message || 'ok' };
  }
  if (status >= 200 && status < 300 && parsed) {
    return { ok: false, httpStatus: status, detail: `FormSubmit refused: ${message || 'success was not true'}` };
  }
  if (status >= 200 && status < 300) {
    return { ok: false, httpStatus: status, detail: 'FormSubmit answered with something that was not its normal JSON reply' };
  }
  return { ok: false, httpStatus: status, detail: `FormSubmit returned HTTP ${status}${message ? `: ${message}` : ''}` };
}

// One POST. Never throws; resolves to { ok, httpStatus, detail }.
export async function postSignupEmail(payload, fetchImpl = globalThis.fetch) {
  try {
    const response = await fetchImpl(SIGNUP_FORM_ENDPOINT, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(buildSignupEmailBody(payload))
    });
    let text = '';
    try { text = await response.text(); } catch { text = ''; }
    return readFormSubmitReply(response.status, text);
  } catch (error) {
    return { ok: false, httpStatus: 0, detail: `Network error: ${String(error?.message || error).slice(0, 200)}` };
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Sends the sign-up email and reports progress through record(entry).
//   record({ status: 'sending', attempts: 1 })            as soon as the first request starts
//   record({ status: 'sent' | 'failed' | 'unconfirmed', attempts, httpStatus, detail })
// "unconfirmed" means FormSubmit had not answered within slowAfterMs. The request is left
// running (it is NOT aborted and NOT repeated, so there are no duplicate emails).
// Returns { promise, started }; promise never rejects and resolves to the final entry.
export function startSignupEmail(payload, { record = () => {}, fetchImpl = globalThis.fetch, slowAfterMs = 6000, retryDelayMs = 800, maxAttempts = 2, now = () => Date.now() } = {}) {
  const started = now();
  const safeRecord = async entry => { try { await record({ ...entry, at: now() }); } catch (error) { console.warn('Could not record sign-up email status:', error); } };

  const run = async () => {
    let last = { ok: false, httpStatus: 0, detail: 'not attempted' };
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      void safeRecord({ status: 'sending', attempts: attempt });
      const request = postSignupEmail(payload, fetchImpl);
      const slow = Symbol('slow');
      let timer;
      const outcome = await Promise.race([request, new Promise(resolve => { timer = setTimeout(() => resolve(slow), slowAfterMs); })]);
      clearTimeout(timer);
      if (outcome === slow) {
        const entry = { status: 'unconfirmed', attempts: attempt, httpStatus: 0, detail: `FormSubmit had not answered after ${Math.round(slowAfterMs / 1000)}s; request left running` };
        // If the late answer arrives while the page is still open, keep the record honest.
        request.then(late => safeRecord({ status: late.ok ? 'sent' : 'failed', attempts: attempt, httpStatus: late.httpStatus, detail: `late answer: ${late.detail}` }));
        await safeRecord(entry);
        return entry;
      }
      last = outcome;
      if (outcome.ok) {
        const entry = { status: 'sent', attempts: attempt, httpStatus: outcome.httpStatus, detail: outcome.detail };
        await safeRecord(entry);
        return entry;
      }
      if (attempt < maxAttempts) await sleep(retryDelayMs);
    }
    const entry = { status: 'failed', attempts: maxAttempts, httpStatus: last.httpStatus, detail: last.detail };
    await safeRecord(entry);
    return entry;
  };

  const promise = run().catch(error => ({ status: 'failed', attempts: 0, httpStatus: 0, detail: String(error?.message || error).slice(0, 200) }));
  return { promise, started };
}
