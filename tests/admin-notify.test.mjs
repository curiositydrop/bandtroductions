import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import {
  resolveAdminRecipients,
  adminNoticeId,
  adminNoticeLink,
  signupNoticeMessage,
  songNoticeMessage,
  btvNoticeMessage,
  collageNoticeMessage,
  deliverAdminNotices
} from '../admin-notify-core.mjs';
import { sendAdminApprovalEmail } from '../admin-approval-email.js';

const require = createRequire(import.meta.url);
const {
  adminNotifyRecipients,
  buildAdminEmail,
  buildBrevoEmailPayload,
  deliverAdminNotification,
  sendBrevoTransactionalEmail
} = require('../functions/admin-notify-email-core.js');

const admins = [
  { id: 'profile-mike', ownerId: 'uid-mike' },
  { id: 'profile-other', ownerId: 'uid-other', userId: 'ignored' },
  { id: 'profile-mike-again', ownerId: 'uid-mike' },
  { id: 'legacy-admin' }
];

const recipients = resolveAdminRecipients(admins);
assert.deepEqual(recipients.map(item => item.recipientId), ['uid-mike', 'uid-other', 'legacy-admin']);
assert.equal(resolveAdminRecipients([]).length, 0);
assert.equal(resolveAdminRecipients([{ id: '' }]).length, 0);

for (const role of ['band', 'musician', 'venue', 'fan']) {
  const message = signupNoticeMessage({ accountType: role, displayName: 'Test Act', location: 'Portland, Maine' });
  assert.match(message, new RegExp(`New ${role} account: Test Act`));
  assert.match(message, /Portland, Maine/);
}
assert.match(signupNoticeMessage({ accountType: 'band', displayName: 'Claimed', claim: true }), /claiming an existing profile/);

assert.equal(adminNoticeLink('new_account', { profileId: 'uid-new' }), 'profile.html?id=uid-new');
assert.equal(adminNoticeLink('radio-submission', {}), 'admin.html');
assert.equal(adminNoticeLink('btv-submission', {}), 'btv.html#btv-admin');
assert.equal(adminNoticeLink('collage-upload', {}), 'collage.html');
assert.match(songNoticeMessage({ artist: 'Band', title: 'Song', source: 'website' }), /from their website/);
assert.match(songNoticeMessage({ artist: 'Band', title: 'Song', source: 'radio' }), /from the radio form/);
assert.match(btvNoticeMessage({ band: 'Band', title: 'Clip', kind: 'interview' }), /not on air until approved/);
assert.match(collageNoticeMessage({ name: 'Fan' }), /public collage wall/);

function memoryIo(profiles, { deny = false, failRecipient = '' } = {}) {
  const store = new Map();
  return {
    store,
    listAdmins: async () => profiles,
    writeNotice: async (id, data) => {
      if (deny) {
        const error = new Error('Missing or insufficient permissions.');
        error.code = 'permission-denied';
        throw error;
      }
      if (failRecipient && data.recipientId === failRecipient) throw new Error('write failed');
      if (store.has(id)) return { created: false };
      store.set(id, data);
      return { created: true };
    }
  };
}

const io = memoryIo(admins);
const first = await deliverAdminNotices(io, {
  type: 'new_account',
  subjectId: 'uid-new',
  profileId: 'uid-new',
  actorId: 'uid-new',
  actorName: 'Test Act',
  message: signupNoticeMessage({ accountType: 'band', displayName: 'Test Act' })
});
assert.equal(first.ok, true);
assert.equal(first.created, 3);
assert.equal(io.store.size, 3);
for (const record of io.store.values()) {
  assert.equal(record.type, 'new_account');
  assert.equal(record.linkUrl, 'profile.html?id=uid-new');
  assert.equal(record.recipientId === 'uid-mike' || record.recipientId === 'uid-other' || record.recipientId === 'legacy-admin', true);
}
const again = await deliverAdminNotices(io, {
  type: 'new_account',
  subjectId: 'uid-new',
  profileId: 'uid-new',
  actorId: 'uid-new',
  actorName: 'Test Act',
  message: signupNoticeMessage({ accountType: 'band', displayName: 'Test Act' })
});
assert.equal(again.ok, true);
assert.equal(again.created, 0);
assert.equal(io.store.size, 3);
assert.equal(adminNoticeId('new_account', 'uid-new', 'uid-mike'), adminNoticeId('new_account', 'uid-new', 'uid-mike'));

const none = await deliverAdminNotices(memoryIo([]), { type: 'collage-upload', subjectId: 'photo-1', actorName: 'Fan', message: collageNoticeMessage({ name: 'Fan' }) });
assert.equal(none.ok, false);
assert.equal(none.code, 'no-admin');

const denied = await deliverAdminNotices(memoryIo(admins, { deny: true }), { type: 'btv-submission', subjectId: 'vid-1', message: btvNoticeMessage({ kind: 'video' }) });
assert.equal(denied.ok, false);
assert.equal(denied.code, 'permission-denied');
assert.equal(denied.written.length, 0);

const partial = await deliverAdminNotices(memoryIo(admins, { failRecipient: 'uid-other' }), { type: 'radio-submission', subjectId: 'song-1', message: songNoticeMessage({ artist: 'Band', title: 'Song' }) });
assert.equal(partial.ok, false);
assert.equal(partial.code, 'partial');
assert.equal(partial.written.length, 2);
assert.equal(partial.failed.length, 1);

const lookup = await deliverAdminNotices({
  listAdmins: async () => { const error = new Error('denied'); error.code = 'permission-denied'; throw error; },
  writeNotice: async () => { throw new Error('should not write'); }
}, { type: 'new_account', subjectId: 'x', message: 'x' });
assert.equal(lookup.code, 'permission-denied');

for (const [type, subjectId, link] of [
  ['radio-submission', 'song-9', 'admin.html'],
  ['btv-submission', 'vid-9', 'btv.html#btv-admin'],
  ['collage-upload', 'photo-9', 'collage.html']
]) {
  const bucket = memoryIo([{ id: 'admin-profile', ownerId: 'uid-mike' }]);
  const result = await deliverAdminNotices(bucket, { type, subjectId, actorId: 'member', actorName: 'Member', message: `${type} notice` });
  assert.equal(result.ok, true);
  const saved = [...bucket.store.values()][0];
  assert.equal(saved.linkUrl, link);
  assert.equal(saved.recipientId, 'uid-mike');
  assert.equal(saved.type, type);
}

const btv = fs.readFileSync(new URL('../btv.js', import.meta.url), 'utf8');
const btvSubmit = btv.slice(btv.indexOf("addEventListener('submit'"));
assert.ok(btvSubmit.indexOf("btvStatus: 'pending'") < btvSubmit.indexOf('notifySiteAdmins'));
assert.match(btvSubmit, /if \(!canUploadBtv\(\)\)/);
assert.match(btv, /x\.status === 'approved'/);
assert.match(btv, /UPLOAD_TYPES = new Set\(\['band', 'musician', 'artist', 'venue'\]\)/);
assert.doesNotMatch(btv, /UPLOAD_TYPES = new Set\(\[[^\]]*fan/);

const collage = fs.readFileSync(new URL('../collage.js', import.meta.url), 'utf8');
const collageUpload = collage.slice(collage.indexOf('async function handleUpload'));
assert.ok(collageUpload.indexOf('published: true') < collageUpload.indexOf('notifySiteAdmins'));
assert.match(collage, /collage-own/);
assert.match(collage, /collage-safe/);
assert.match(collage, /collage-promo/);
assert.match(collage, /collage-public/);

const adminNotify = fs.readFileSync(new URL('../admin-notify.js', import.meta.url), 'utf8');
assert.match(adminNotify, /ADMIN_UID/);
assert.doesNotMatch(adminNotify, /where\(['"]isAdmin['"]/);
assert.doesNotMatch(adminNotify, /getDocs\(query\(collection\(db,\s*['"]profiles['"]/);
assert.ok(adminNotify.indexOf("getDoc(doc(db, 'profiles', ADMIN_UID))") >= 0);
assert.ok(adminNotify.indexOf("const existing = await getDoc(ref)") < 0);

const radio = fs.readFileSync(new URL('../radio-submit.js', import.meta.url), 'utf8');
assert.ok(radio.indexOf('addDoc(collection(db,"radioSubmissions")') < radio.indexOf('await notifyAdminsOfRadioSubmission'));
assert.match(radio, /reviewStatus:'pending'/);
assert.doesNotMatch(radio, /addDoc\(collection\(db,"notifications"\)/);

const website = fs.readFileSync(new URL('../website-features.js', import.meta.url), 'utf8');
assert.match(website, /songNoticeMessage\(\{artist,title,source:'website'\}\)/);
assert.doesNotMatch(website, /recipientId:d\.id/);

const signup = fs.readFileSync(new URL('../signup.html', import.meta.url), 'utf8');
assert.match(signup, /notifySiteAdmins\(/);
assert.doesNotMatch(signup, /await sendAdminApprovalEmail/);
assert.match(signup, /needsApproval = false/);

function assertApprovalEmailNotAwaited(source, kind) {
  const call = new RegExp(`sendAdminApprovalEmail\\(\\{[\\s\\S]*?kind:\\s*['"]${kind}['"][\\s\\S]*?\\}\\)\\.catch\\(`);
  assert.match(source, call, `${kind} approval email is attempted and errors are caught`);
  assert.doesNotMatch(source, /await\s+sendAdminApprovalEmail/, `${kind} approval email is not awaited`);
}

assertApprovalEmailNotAwaited(btv, 'btv');
assert.ok(btvSubmit.indexOf("gallery: 'btv'") < btvSubmit.indexOf("kind: 'btv'"));
assert.ok(btvSubmit.indexOf("kind: 'btv'") < btvSubmit.indexOf('notifySiteAdmins'));
assert.match(btv, /notifySiteAdmins/);

assertApprovalEmailNotAwaited(radio, 'radio-song');
assert.ok(radio.indexOf('addDoc(collection(db,"radioSubmissions")') < radio.indexOf("kind:'radio-song'"));
assert.ok(radio.indexOf("kind:'radio-song'") < radio.indexOf('await notifyAdminsOfRadioSubmission'));

assertApprovalEmailNotAwaited(website, 'radio-song');
assert.ok(website.indexOf("collection(db,'radioSubmissions')") < website.indexOf("kind:'radio-song'"));
assert.ok(website.indexOf("kind:'radio-song'") < website.indexOf('await notifyAdmins('));
assert.match(website, /songNoticeMessage\(\{artist,title,source:'website'\}\)/);

const stationId = fs.readFileSync(new URL('../radio-station-id-submit.js', import.meta.url), 'utf8');
assertApprovalEmailNotAwaited(stationId, 'station-id');
assert.ok(stationId.indexOf("collection(db,'radioStationIdSubmissions')") < stationId.indexOf("kind:'station-id'"));
assert.match(stationId, /status:'pending'/);

async function captureEmail(payload, response = { ok: true }) {
  const calls = [];
  const previous = globalThis.__deliverAdminEmail;
  globalThis.__deliverAdminEmail = async data => {
    calls.push({ body: data });
    if (response instanceof Error) throw response;
    return response;
  };
  try {
    const started = sendAdminApprovalEmail(payload);
    assert.equal(typeof started.then, 'function');
    const result = await started;
    return { result, call: calls[0], calls };
  } finally {
    globalThis.__deliverAdminEmail = previous;
  }
}

const signupMail = await captureEmail({ kind: 'signup', name: 'Test Act', accountType: 'band', submittedBy: 'fan@example.com', details: 'New profile saved and is now live (auto-approved).' });
assert.equal(signupMail.result, true);
assert.equal(signupMail.call.body.kind, 'signup');
assert.equal(signupMail.call.body.name, 'Test Act');
assert.equal(signupMail.call.body.accountType, 'band');
assert.equal(signupMail.call.body.submittedBy, 'fan@example.com');
assert.equal(signupMail.call.body.details, 'New profile saved and is now live (auto-approved).');
assert.equal(signupMail.call.body.Band, undefined);

const auditionMail = await captureEmail({ kind: 'audition', name: 'Night Shift', accountType: 'band', submittedBy: 'band@example.com', details: 'Looking for guitar.' });
assert.equal(auditionMail.call.body.kind, 'audition');
assert.equal(auditionMail.call.body.name, 'Night Shift');

for (const [btvType, label] of [['video', 'Music Video'], ['interview', 'Band Interview'], ['live', 'Live Set']]) {
  const mailed = await captureEmail({
    kind: 'btv',
    band: 'Night Shift',
    title: 'Alley Light',
    btvType,
    videoUrl: 'https://youtu.be/abcdefghijk',
    submitterEmail: 'band@example.com'
  });
  assert.equal(mailed.result, true);
  assert.equal(mailed.calls.length, 1);
  assert.equal(mailed.call.body.kind, 'btv');
  assert.equal(mailed.call.body.band, 'Night Shift');
  assert.equal(mailed.call.body.title, 'Alley Light');
  assert.equal(mailed.call.body.btvType, btvType);
  assert.equal(mailed.call.body.videoUrl, 'https://youtu.be/abcdefghijk');
  assert.equal(mailed.call.body.submitterEmail, 'band@example.com');
}

const partialBtv = await captureEmail({ kind: 'btv', band: 'Night Shift', title: '  ', btvType: 'video', videoUrl: '', submitterEmail: '' });
assert.equal(partialBtv.call.body.band, 'Night Shift');
assert.equal(partialBtv.call.body.btvType, 'video');

const songMail = await captureEmail({ kind: 'radio-song', band: 'Night Shift', title: 'Alley Light', genre: 'Metal', submitter: 'band@example.com' });
assert.equal(songMail.result, true);
assert.equal(songMail.call.body.kind, 'radio-song');
assert.equal(songMail.call.body.band, 'Night Shift');
assert.equal(songMail.call.body.title, 'Alley Light');
assert.equal(songMail.call.body.genre, 'Metal');
assert.equal(songMail.call.body.submitter, 'band@example.com');

const sparseSong = await captureEmail({ kind: 'radio-song', band: 'Night Shift', title: 'Alley Light', genre: '', submitter: '   ' });
assert.equal(sparseSong.call.body.genre, '');
assert.equal(sparseSong.call.body.submitter, '   ');

const failed = await captureEmail({ kind: 'btv', band: 'Night Shift', title: 'Alley Light', btvType: 'video' }, new Error('network down'));
assert.equal(failed.result, false);
assert.equal(failed.calls.length, 1);

const rejected = await captureEmail({ kind: 'radio-song', band: 'Night Shift', title: 'Alley Light' }, { ok: false });
assert.equal(rejected.result, false);

const stationMail = await captureEmail({ kind: 'station-id', band: 'Night Shift', title: 'Station ID - Mike - Night Shift', type: 'Station ID', submitterEmail: 'band@example.com' });
assert.equal(stationMail.result, true);
assert.equal(stationMail.call.body.kind, 'station-id');
assert.equal(stationMail.call.body.band, 'Night Shift');
assert.equal(stationMail.call.body.title, 'Station ID - Mike - Night Shift');
assert.equal(stationMail.call.body.submitterEmail, 'band@example.com');

const sparseStation = await captureEmail({ kind: 'station-id', band: 'Night Shift', title: '  ', type: 'Station ID', submitterEmail: '' });
assert.equal(sparseStation.call.body.band, 'Night Shift');
assert.equal(sparseStation.call.body.type, 'Station ID');

assert.deepEqual(adminNotifyRecipients(), ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
const builtMail = buildAdminEmail({ kind: 'signup', name: 'Test Act', submittedBy: 'fan@example.com' });
assert.deepEqual(builtMail.to, ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
const brevoPayload = buildBrevoEmailPayload({
  to: builtMail.to,
  replyTo: 'fan@example.com',
  subject: builtMail.subject,
  text: builtMail.text
});
assert.equal(brevoPayload.sender.email, 'bandtroductions@gmail.com');
assert.equal(brevoPayload.sender.name, 'BANDtroductions');
assert.deepEqual(brevoPayload.to.map(item => item.email), ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
assert.equal(brevoPayload.replyTo.email, 'fan@example.com');
assert.equal(brevoPayload.subject, builtMail.subject);
assert.equal(brevoPayload.textContent, builtMail.text);

const brevoCalls = [];
const brevoResult = await sendBrevoTransactionalEmail({
  apiKey: 'brevo-test-key',
  payload: brevoPayload,
  fetchImpl: async (url, init) => {
    brevoCalls.push({ url, init });
    return { ok: true, status: 201, text: async () => '{"messageId":"brevo-1"}' };
  }
});
assert.equal(brevoResult.messageId, 'brevo-1');
assert.equal(brevoCalls[0].url, 'https://api.brevo.com/v3/smtp/email');
assert.equal(brevoCalls[0].init.headers['api-key'], 'brevo-test-key');

await assert.rejects(
  () => sendBrevoTransactionalEmail({
    apiKey: 'brevo-test-key',
    payload: brevoPayload,
    fetchImpl: async () => ({ ok: false, status: 503, text: async () => 'unavailable' })
  }),
  /Brevo send failed \(503\)/
);

const deliverySlots = new Map();
const deliverySends = [];
const deliveryOptions = {
  claimSendSlot: async (key, meta) => {
    if (deliverySlots.has(key)) return false;
    deliverySlots.set(key, meta);
    return true;
  },
  markSendResult: async (key, patch) => {
    deliverySlots.set(key, { ...(deliverySlots.get(key) || {}), ...patch });
  },
  deleteSendSlot: async key => { deliverySlots.delete(key); },
  sendMail: async payload => {
    deliverySends.push(payload);
    return { ok: true, messageId: 'sent-1' };
  }
};
const delivered = await deliverAdminNotification({ kind: 'signup', name: 'Test Act', idempotencyKey: 'signup-uid-new' }, deliveryOptions);
assert.equal(delivered.duplicate, false);
assert.deepEqual(delivered.to, ['bandtroductions@gmail.com', 'mbergeron79@gmail.com']);
assert.equal(deliverySends.length, 1);
const deliveredAgain = await deliverAdminNotification({ kind: 'signup', name: 'Test Act', idempotencyKey: 'signup-uid-new' }, deliveryOptions);
assert.equal(deliveredAgain.duplicate, true);
assert.equal(deliverySends.length, 1);

const functionSource = fs.readFileSync(new URL('../functions/admin-notify-email.js', import.meta.url), 'utf8');
assert.match(functionSource, /defineSecret\('BREVO_API_KEY'\)/);
assert.doesNotMatch(functionSource, /defineSecret\('ADMIN_NOTIFY_GMAIL_APP_PASSWORD'\)/);
assert.equal((functionSource.match(/secrets:\s*\[BREVO_API_KEY\]/g) || []).length, 3);

console.log('PASS admin notice recipients, idempotency, links, permission failures, upload gates, and approval emails');
