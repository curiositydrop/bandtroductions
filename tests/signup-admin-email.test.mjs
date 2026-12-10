import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SIGNUP_FORM_ENDPOINT, buildSignupEmailBody, postSignupEmail, readFormSubmitReply, startSignupEmail } from '../signup-admin-email.js';

const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

test('only HTTP 2xx with success true counts as delivered', () => {
  assert.equal(readFormSubmitReply(200, '{"success":"true","message":"The form was submitted successfully."}').ok, true);
  assert.equal(readFormSubmitReply(200, '{"success":true}').ok, true);
  const refused = readFormSubmitReply(200, '{"success":"false","message":"This form needs Activation."}');
  assert.equal(refused.ok, false);
  assert.match(refused.detail, /Activation/);
  assert.equal(readFormSubmitReply(200, '<html>blocked</html>').ok, false);
  assert.equal(readFormSubmitReply(200, '').ok, false);
  const timeout = readFormSubmitReply(522, '');
  assert.equal(timeout.ok, false);
  assert.equal(timeout.httpStatus, 522);
});

test('email body keeps the existing subject and fields', () => {
  const body = buildSignupEmailBody({ name: 'Noise Traya', accountType: 'musician', submittedBy: 'a@b.co', details: 'New musician account.', heardAbout: 'Other', heardAboutOther: 'a friend' });
  assert.equal(body._subject, 'BANDtroductions new account: Noise Traya');
  assert.equal(body._template, 'table');
  assert.equal(body._captcha, 'false');
  assert.equal(body.name, 'Noise Traya');
  assert.equal(body.heardAbout, 'Other');
  assert.match(body.message, /A new BANDtroductions account was created\./);
  assert.match(body.message, /More detail: a friend/);
  assert.match(body.message, /Review BANDtroductions admin: https:\/\/bandtroductions\.com\/admin\.html/);
});

test('postSignupEmail uses keepalive, reads the body, and never throws', async () => {
  const calls = [];
  const ok = await postSignupEmail({ name: 'X' }, async (url, options) => { calls.push({ url, options }); return reply(200, { success: 'true', message: 'ok' }); });
  assert.equal(ok.ok, true);
  assert.equal(calls[0].url, SIGNUP_FORM_ENDPOINT);
  assert.equal(calls[0].options.keepalive, true);
  assert.equal(calls[0].options.method, 'POST');
  const down = await postSignupEmail({ name: 'X' }, async () => { throw new TypeError('Failed to fetch'); });
  assert.equal(down.ok, false);
  assert.match(down.detail, /Failed to fetch/);
});

function harness(responses, options = {}) {
  const records = [];
  let calls = 0;
  const fetchImpl = async () => {
    const next = responses[Math.min(calls, responses.length - 1)];
    calls += 1;
    if (typeof next === 'function') return next();
    return next;
  };
  const run = startSignupEmail({ name: 'Noise Traya', accountType: 'musician' }, { fetchImpl, record: entry => { records.push(entry); }, slowAfterMs: 60, retryDelayMs: 5, ...options });
  return { run, records, calls: () => calls };
}

test('delivered on the first try is recorded as sent', async () => {
  const h = harness([reply(200, { success: 'true', message: 'ok' })]);
  const result = await h.run.promise;
  assert.equal(result.status, 'sent');
  assert.equal(result.attempts, 1);
  assert.equal(h.calls(), 1);
  assert.deepEqual(h.records.map(r => r.status), ['sending', 'sent']);
});

test('HTTP 200 with success false is treated as a failure and retried once', async () => {
  const h = harness([reply(200, { success: 'false', message: 'Please try again' }), reply(200, { success: 'true', message: 'ok' })]);
  const result = await h.run.promise;
  assert.equal(result.status, 'sent');
  assert.equal(result.attempts, 2);
  assert.equal(h.calls(), 2);
});

test('two clear failures end as failed with FormSubmit\'s reason saved', async () => {
  const h = harness([reply(200, { success: 'false', message: 'This form needs Activation.' })]);
  const result = await h.run.promise;
  assert.equal(result.status, 'failed');
  assert.equal(result.attempts, 2);
  assert.match(result.detail, /Activation/);
  assert.equal(h.records.at(-1).status, 'failed');
});

test('a slow FormSubmit is left running and is not repeated (no duplicate emails)', async () => {
  let finish;
  const late = new Promise(resolve => { finish = resolve; });
  const h = harness([() => late]);
  const result = await h.run.promise;
  assert.equal(result.status, 'unconfirmed');
  assert.equal(h.calls(), 1);
  finish(reply(200, { success: 'true', message: 'ok' }));
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(h.records.at(-1).status, 'sent');
  assert.match(h.records.at(-1).detail, /late answer/);
  assert.equal(h.calls(), 1);
});

test('a failing status record never breaks the signup email', async () => {
  const run = startSignupEmail({ name: 'X' }, { fetchImpl: async () => reply(200, { success: 'true' }), record: () => { throw new Error('permission-denied'); } });
  const result = await run.promise;
  assert.equal(result.status, 'sent');
});

test('signup page starts the email before the slow steps and waits for the result', () => {
  const signup = fs.readFileSync(new URL('../signup.html', import.meta.url), 'utf8');
  assert.match(signup, /import \{ startSignupEmail \} from '\.\/signup-admin-email\.js/);
  assert.doesNotMatch(signup, /sendAdminApprovalEmail/);
  const regular = signup.slice(signup.indexOf("profileForm.addEventListener('submit'"));
  const started = regular.indexOf('signupEmail = notifyAdminOfSignup(');
  assert.ok(started > 0);
  assert.ok(started < regular.indexOf('await sendEmailVerification'));
  assert.ok(started < regular.indexOf('await notifySiteAdmins'));
  assert.ok(started < regular.indexOf('await createWelcomePost'));
  assert.ok(regular.indexOf('await waitForAdminSignupEmail(signupEmail)') > regular.indexOf('await createWelcomePost'));
  assert.ok(regular.indexOf('await waitForAdminSignupEmail(signupEmail)') < regular.indexOf('window.location.href = destination'));
  const claim = signup.slice(signup.indexOf('async function createClaimAccount'), signup.indexOf("credentialsForm.addEventListener('submit'"));
  assert.ok(claim.indexOf('notifyAdminOfSignup(') < claim.indexOf('await notifySiteAdmins'));
  assert.ok(claim.indexOf('await waitForAdminSignupEmail(adminEmail)') < claim.indexOf('window.location.href = safeReturn'));
  assert.match(signup, /adminSignupEmail:/);
});
