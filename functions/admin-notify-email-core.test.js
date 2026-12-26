'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ADMIN_EMAIL,
  buildAdminEmail,
  profileSignupPayload,
  userSignupPayload
} = require('./admin-notify-email-core');

test('admin mail always goes to bandtroductions Gmail', () => {
  assert.equal(ADMIN_EMAIL, 'bandtroductions@gmail.com');
  const mail = buildAdminEmail({ kind: 'signup', name: 'COUNTERWEIGHTS', accountType: 'band', submittedBy: 'band@example.com' });
  assert.equal(mail.to, 'bandtroductions@gmail.com');
  assert.equal(mail.subject, 'BANDtroductions new account: COUNTERWEIGHTS');
  assert.match(mail.text, /Account type: band/);
  assert.doesNotMatch(mail.to, /info@bandtroductions\.com/);
  assert.doesNotMatch(mail.to, /mbergeron79@gmail\.com/);
});

test('queue emails keep their review links', () => {
  const btv = buildAdminEmail({ kind: 'btv', band: 'Night Shift', title: 'Alley Light', btvType: 'video', videoUrl: 'https://youtu.be/abcdefghijk' });
  assert.match(btv.subject, /BTV approval needed: Night Shift/);
  assert.match(btv.text, /btv\.html#btv-admin/);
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
