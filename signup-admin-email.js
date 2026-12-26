// Reliable admin notification email for new sign-ups.
//
// Browser calls to FormSubmit now fail: formsubmit.co answers the CORS
// preflight with a Cloudflare challenge, so fetch throws ("Failed to fetch"
// in Chrome, "Load failed" in Safari) and no email is sent.
//
// This module asks the Firebase callable sendAdminNotificationEmail to send
// the message from the server to bandtroductions@gmail.com. A Firestore
// trigger on new users/profiles is the backup if the browser never finishes
// the call. Signup itself never depends on the email succeeding.

export const ADMIN_EMAIL = 'bandtroductions@gmail.com';

export function buildSignupEmailBody({ name = 'New profile', accountType = '', submittedBy = '', details = '', heardAbout = '', heardAboutOther = '' } = {}) {
  return {
    kind: 'signup',
    name,
    accountType,
    submittedBy,
    details,
    ...(heardAbout ? { heardAbout } : {}),
    ...(heardAboutOther ? { heardAboutOther } : {})
  };
}

export async function postSignupEmail(payload, deliverImpl) {
  try {
    const deliver = deliverImpl || (await import('./admin-notify-email-client.js?v=1')).deliverAdminEmail;
    const result = await deliver(buildSignupEmailBody(payload));
    return { ok: true, httpStatus: 200, detail: result?.duplicate ? 'already sent' : 'ok' };
  } catch (error) {
    return { ok: false, httpStatus: 0, detail: `Network error: ${String(error?.message || error).slice(0, 200)}` };
  }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function startSignupEmail(payload, { record = () => {}, deliverImpl, slowAfterMs = 8000, retryDelayMs = 800, maxAttempts = 2, now = () => Date.now() } = {}) {
  const started = now();
  const safeRecord = async entry => { try { await record({ ...entry, at: now() }); } catch (error) { console.warn('Could not record sign-up email status:', error); } };

  const run = async () => {
    let last = { ok: false, httpStatus: 0, detail: 'not attempted' };
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      void safeRecord({ status: 'sending', attempts: attempt });
      const request = postSignupEmail(payload, deliverImpl);
      const slow = Symbol('slow');
      let timer;
      const outcome = await Promise.race([request, new Promise(resolve => { timer = setTimeout(() => resolve(slow), slowAfterMs); })]);
      clearTimeout(timer);
      if (outcome === slow) {
        const entry = { status: 'unconfirmed', attempts: attempt, httpStatus: 0, detail: `The admin email had not answered after ${Math.round(slowAfterMs / 1000)}s; request left running` };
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
