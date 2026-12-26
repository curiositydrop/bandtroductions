'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  ADMIN_EMAIL,
  ADMIN_NOTIFY_EMAILS,
  BREVO_SMTP_EMAIL_URL,
  adminNotifyRecipients,
  adminNotifySenderEmail,
  buildAdminEmail,
  buildBrevoEmailPayload,
  deliverAdminNotification,
  profileSignupPayload,
  sendAdminNotificationWithRetry,
  sendBrevoTransactionalEmail,
  uniqueEmails,
  userSignupPayload
} = require('./admin-notify-email-core');

function memoryDelivery({ sendImpl } = {}) {
  const slots = new Map();
  const sends = [];
  return {
    slots,
    sends,
    options: {
      claimSendSlot: async (key, meta) => {
        if (!key) return true;
        if (slots.has(key)) return false;
        slots.set(key, { ...meta, status: 'sending' });
        return true;
      },
      markSendResult: async (key, patch) => {
        if (!key || !slots.has(key)) return;
        slots.set(key, { ...slots.get(key), ...patch });
      },
      deleteSendSlot: async key => {
        if (key) slots.delete(key);
      },
      sendMail: async payload => {
        sends.push(payload);
        if (sendImpl) return sendImpl(payload, sends.length);
        return { ok: true, messageId: 'msg-1' };
      }
    }
  };
}

test('admin mail goes to both BANDtroductions inboxes', () => {
  assert.equal(ADMIN_EMAIL, 'bandtroductions@gmail.com');
  assert.deepEqual([...ADMIN_NOTIFY_EMAILS], ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
  assert.deepEqual(adminNotifyRecipients(), ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
  assert.deepEqual(
    uniqueEmails(['bandtroductions@gmail.com', 'BANDTRODUCTIONS@gmail.com', 'mbergeron79@gmail.com', 'mbergeron79@gmail.com']),
    ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']
  );
  const mail = buildAdminEmail({ kind: 'signup', name: 'COUNTERWEIGHTS', accountType: 'band', submittedBy: 'band@example.com' });
  assert.deepEqual(mail.to, ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
  assert.equal(mail.subject, 'BANDtroductions new account: COUNTERWEIGHTS');
  assert.match(mail.text, /Account type: band/);
  assert.equal(mail.to.includes('info@bandtroductions.com'), false);
});

test('queue emails keep their review links', () => {
  const btv = buildAdminEmail({ kind: 'btv', band: 'Night Shift', title: 'Alley Light', btvType: 'video', videoUrl: 'https://youtu.be/abcdefghijk' });
  assert.match(btv.subject, /BTV approval needed: Night Shift/);
  assert.match(btv.text, /btv\.html#btv-admin/);
  assert.deepEqual(btv.to, ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
  const song = buildAdminEmail({ kind: 'radio-song', band: 'Night Shift', title: 'Alley Light', genre: 'Metal' });
  assert.match(song.subject, /radio song approval needed/);
});

test('signup payloads use one idempotency key per account', () => {
  const user = userSignupPayload('uid-1', { displayName: 'Fan One', accountType: 'fan', email: 'fan@example.com' });
  const profile = profileSignupPayload('uid-1', { displayName: 'Fan One', accountType: 'fan', ownerId: 'uid-1' }, { email: 'fan@example.com' });
  assert.equal(user.idempotencyKey, 'signup-uid-1');
  assert.equal(profile.idempotencyKey, 'signup-uid-1');
  assert.equal(user.kind, 'signup');
  assert.equal(profile.accountType, 'fan');
});

test('Brevo payload uses sender, both recipients, replyTo, subject, and textContent', () => {
  assert.equal(adminNotifySenderEmail({}), 'bandtroductions@gmail.com');
  assert.equal(adminNotifySenderEmail({ ADMIN_NOTIFY_SENDER_EMAIL: 'alerts@example.com' }), 'alerts@example.com');
  const mail = buildAdminEmail({ kind: 'signup', name: 'Night Shift', submittedBy: 'band@example.com' });
  const payload = buildBrevoEmailPayload({
    senderEmail: adminNotifySenderEmail({}),
    to: mail.to,
    replyTo: 'band@example.com',
    subject: mail.subject,
    text: mail.text
  });
  assert.deepEqual(payload.sender, { name: 'BANDtroductions', email: 'bandtroductions@gmail.com' });
  assert.deepEqual(payload.to, [
    { email: 'bandtroductions@gmail.com' },
    { email: 'mbergeron79@gmail.com' }
  ]);
  assert.deepEqual(payload.replyTo, { email: 'band@example.com' });
  assert.equal(payload.subject, mail.subject);
  assert.equal(payload.textContent, mail.text);
  assert.equal(payload.htmlContent, undefined);
});

test('Brevo send posts the transactional email API and surfaces HTTP errors', async () => {
  const calls = [];
  const payload = buildBrevoEmailPayload({
    to: adminNotifyRecipients(),
    subject: 'Test',
    text: 'Hello'
  });
  const ok = await sendBrevoTransactionalEmail({
    apiKey: 'test-key',
    payload,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true,
        status: 201,
        text: async () => JSON.stringify({ messageId: '<abc@brevo>' })
      };
    }
  });
  assert.equal(ok.messageId, '<abc@brevo>');
  assert.equal(calls[0].url, BREVO_SMTP_EMAIL_URL);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['api-key'], 'test-key');
  assert.equal(calls[0].init.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body).to.map(item => item.email), [
    'bandtroductions@gmail.com',
    'mbergeron79@gmail.com'
  ]);

  await assert.rejects(
    () => sendBrevoTransactionalEmail({ apiKey: '', payload, fetchImpl: async () => ({}) }),
    /not configured/
  );
  await assert.rejects(
    () => sendBrevoTransactionalEmail({
      apiKey: 'test-key',
      payload,
      fetchImpl: async () => ({
        ok: false,
        status: 401,
        text: async () => '{"message":"Key not found"}'
      })
    }),
    /Brevo send failed \(401\)/
  );
});

test('delivery is idempotent and retries after a failed send', async () => {
  const first = memoryDelivery();
  const input = { kind: 'signup', name: 'Night Shift', idempotencyKey: 'signup-uid-9', submittedBy: 'band@example.com' };
  const sent = await deliverAdminNotification(input, first.options);
  assert.equal(sent.ok, true);
  assert.equal(sent.duplicate, false);
  assert.deepEqual(sent.to, ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
  assert.equal(first.sends.length, 1);
  assert.deepEqual(first.sends[0].recipients, ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
  assert.equal(first.slots.get('signup-uid-9').status, 'sent');

  const duplicate = await deliverAdminNotification(input, first.options);
  assert.equal(duplicate.duplicate, true);
  assert.equal(first.sends.length, 1);

  const failing = memoryDelivery({
    sendImpl: async () => {
      throw new Error('Brevo send failed (500): down');
    }
  });
  await assert.rejects(() => deliverAdminNotification(input, failing.options), /Brevo send failed \(500\)/);
  assert.equal(failing.slots.has('signup-uid-9'), false);

  let attempts = 0;
  const retrying = memoryDelivery({
    sendImpl: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('temporary');
      return { ok: true, messageId: 'msg-retry' };
    }
  });
  const retried = await sendAdminNotificationWithRetry(input, retrying.options, { retryDelayMs: 1 });
  assert.equal(retried.ok, true);
  assert.equal(retried.messageId, 'msg-retry');
  assert.equal(attempts, 2);
});

test('Firebase functions declare only the Brevo secret', () => {
  const source = fs.readFileSync(path.join(__dirname, 'admin-notify-email.js'), 'utf8');
  assert.match(source, /defineSecret\('BREVO_API_KEY'\)/);
  assert.doesNotMatch(source, /defineSecret\('ADMIN_NOTIFY_GMAIL_APP_PASSWORD'\)/);
  assert.match(source, /secrets:\s*\[BREVO_API_KEY\]/);
  assert.equal((source.match(/secrets:\s*\[BREVO_API_KEY\]/g) || []).length, 3);
  assert.match(source, /https:\/\/api\.brevo\.com\/v3\/smtp\/email|BREVO_SMTP_EMAIL_URL|sendBrevoTransactionalEmail/);
  assert.match(source, /ADMIN_NOTIFY_SENDER_EMAIL|adminNotifySenderEmail/);
});
