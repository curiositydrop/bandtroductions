import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { ADMIN_EMAIL, buildSignupEmailBody, postSignupEmail, startSignupEmail } from '../signup-admin-email.js';

const require = createRequire(import.meta.url);
const {
  adminNotifyRecipients,
  buildAdminEmail,
  buildBrevoEmailPayload,
  deliverAdminNotification,
  sendBrevoTransactionalEmail
} = require('../functions/admin-notify-email-core.js');

test('signup emails go to both BANDtroductions admin inboxes', () => {
  assert.equal(ADMIN_EMAIL, 'bandtroductions@gmail.com');
  assert.deepEqual(adminNotifyRecipients(), ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
  const body = buildSignupEmailBody({ name: 'Noise Traya', accountType: 'musician', submittedBy: 'a@b.co', details: 'New musician account.', heardAbout: 'Other', heardAboutOther: 'a friend' });
  assert.equal(body.kind, 'signup');
  assert.equal(body.name, 'Noise Traya');
  assert.equal(body.heardAbout, 'Other');
  assert.equal(body.heardAboutOther, 'a friend');
  const mail = buildAdminEmail({ ...body, kind: 'signup' });
  assert.deepEqual(mail.to, ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
});

test('signup Brevo payload includes both recipients and reports send errors', async () => {
  const mail = buildAdminEmail({ kind: 'signup', name: 'Noise Traya', submittedBy: 'a@b.co' });
  const payload = buildBrevoEmailPayload({
    to: mail.to,
    replyTo: 'a@b.co',
    subject: mail.subject,
    text: mail.text
  });
  assert.deepEqual(payload.sender, { name: 'BANDtroductions', email: 'bandtroductions@gmail.com' });
  assert.deepEqual(payload.to, [
    { email: 'bandtroductions@gmail.com' },
    { email: 'mbergeron79@gmail.com' }
  ]);
  assert.equal(payload.replyTo.email, 'a@b.co');
  assert.equal(payload.textContent, mail.text);

  const sent = await sendBrevoTransactionalEmail({
    apiKey: 'signup-key',
    payload,
    fetchImpl: async (url, init) => {
      assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
      assert.equal(init.headers['api-key'], 'signup-key');
      assert.equal(JSON.parse(init.body).to.length, 2);
      return { ok: true, status: 201, text: async () => '{"messageId":"signup-1"}' };
    }
  });
  assert.equal(sent.messageId, 'signup-1');

  await assert.rejects(
    () => sendBrevoTransactionalEmail({
      apiKey: 'signup-key',
      payload,
      fetchImpl: async () => ({ ok: false, status: 400, text: async () => 'invalid sender' })
    }),
    /Brevo send failed \(400\)/
  );
});

test('signup server delivery sends once per account', async () => {
  const slots = new Map();
  const sends = [];
  const options = {
    claimSendSlot: async key => {
      if (slots.has(key)) return false;
      slots.set(key, true);
      return true;
    },
    markSendResult: async () => {},
    deleteSendSlot: async key => { slots.delete(key); },
    sendMail: async payload => {
      sends.push(payload);
      return { ok: true };
    }
  };
  const first = await deliverAdminNotification({ kind: 'signup', name: 'Noise Traya', idempotencyKey: 'signup-uid-noise' }, options);
  const second = await deliverAdminNotification({ kind: 'signup', name: 'Noise Traya', idempotencyKey: 'signup-uid-noise' }, options);
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].recipients, ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
});

test('postSignupEmail uses the server deliverer and never throws', async () => {
  const calls = [];
  const ok = await postSignupEmail({ name: 'X' }, async payload => { calls.push(payload); return { ok: true }; });
  assert.equal(ok.ok, true);
  assert.equal(calls[0].kind, 'signup');
  assert.equal(calls[0].name, 'X');
  const down = await postSignupEmail({ name: 'X' }, async () => { throw new TypeError('Load failed'); });
  assert.equal(down.ok, false);
  assert.match(down.detail, /Load failed/);
});

function harness(responses, options = {}) {
  const records = [];
  let calls = 0;
  const deliverImpl = async () => {
    const next = responses[Math.min(calls, responses.length - 1)];
    calls += 1;
    if (typeof next === 'function') return next();
    if (next instanceof Error) throw next;
    return next;
  };
  const run = startSignupEmail({ name: 'Noise Traya', accountType: 'musician' }, { deliverImpl, record: entry => { records.push(entry); }, slowAfterMs: 60, retryDelayMs: 5, ...options });
  return { run, records, calls: () => calls };
}

test('delivered on the first try is recorded as sent', async () => {
  const h = harness([{ ok: true }]);
  const result = await h.run.promise;
  assert.equal(result.status, 'sent');
  assert.equal(result.attempts, 1);
  assert.equal(h.calls(), 1);
  assert.deepEqual(h.records.map(r => r.status), ['sending', 'sent']);
});

test('a clear failure is retried once', async () => {
  const h = harness([new Error('unavailable'), { ok: true }]);
  const result = await h.run.promise;
  assert.equal(result.status, 'sent');
  assert.equal(result.attempts, 2);
  assert.equal(h.calls(), 2);
});

test('two clear failures end as failed with the reason saved', async () => {
  const h = harness([new Error('The admin notification email could not be sent.')]);
  const result = await h.run.promise;
  assert.equal(result.status, 'failed');
  assert.equal(result.attempts, 2);
  assert.match(result.detail, /could not be sent/);
  assert.equal(h.records.at(-1).status, 'failed');
});

test('a slow server send is left running and is not repeated', async () => {
  let finish;
  const late = new Promise(resolve => { finish = resolve; });
  const h = harness([() => late]);
  const result = await h.run.promise;
  assert.equal(result.status, 'unconfirmed');
  assert.equal(h.calls(), 1);
  finish({ ok: true });
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(h.records.at(-1).status, 'sent');
  assert.match(h.records.at(-1).detail, /late answer/);
  assert.equal(h.calls(), 1);
});

test('a failing status record never breaks the signup email', async () => {
  const run = startSignupEmail({ name: 'X' }, { deliverImpl: async () => ({ ok: true }), record: () => { throw new Error('permission-denied'); } });
  const result = await run.promise;
  assert.equal(result.status, 'sent');
});

test('signup page starts the email before the slow steps and waits for the result', () => {
  const signup = fs.readFileSync(new URL('../signup.html', import.meta.url), 'utf8');
  assert.match(signup, /import \{ startSignupEmail \} from '\.\/signup-admin-email\.js/);
  assert.doesNotMatch(signup, /sendAdminApprovalEmail/);
  assert.doesNotMatch(signup, /formsubmit\.co/);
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

test('client mail modules no longer call FormSubmit', () => {
  for (const file of ['../signup-admin-email.js', '../admin-approval-email.js', '../admin-notify-email-client.js']) {
    const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /https:\/\/formsubmit\.co/);
    assert.doesNotMatch(source, /mbergeron79@gmail\.com/);
    assert.doesNotMatch(source, /info@bandtroductions\.com/);
  }
  const client = fs.readFileSync(new URL('../admin-notify-email-client.js', import.meta.url), 'utf8');
  assert.match(client, /sendAdminNotificationEmail/);
  assert.match(client, /bandtroductions@gmail\.com/);
  const functionsSource = fs.readFileSync(new URL('../functions/admin-notify-email.js', import.meta.url), 'utf8');
  assert.match(functionsSource, /defineSecret\('BREVO_API_KEY'\)/);
  assert.doesNotMatch(functionsSource, /defineSecret\('ADMIN_NOTIFY_GMAIL_APP_PASSWORD'\)/);
  assert.equal((functionsSource.match(/secrets:\s*\[BREVO_API_KEY\]/g) || []).length, 3);
});
